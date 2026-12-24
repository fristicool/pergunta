import type { Block } from '@/lib/types';
import {
  FORBIDDEN_CLIENT_GLOBALS,
  formatError,
  isDangerousKey,
  safeClone,
} from './sandbox';

export interface ExpressionResult {
  ok: boolean;
  value: unknown;
  error?: string;
}

export interface VisibilityResult {
  visible: boolean;
  error?: string;
}

export interface InterpolateResult {
  text: string;
  errors: string[];
}

export interface DerivedValuesResult {
  values: Record<string, unknown>;
  errors: Record<string, string>;
}

const MAX_EXPRESSION_LENGTH = 4096;
const MAX_AST_DEPTH = 48;
const MAX_EVAL_STEPS = 5000;

const FORBIDDEN_GLOBAL_SET = new Set<string>(FORBIDDEN_CLIENT_GLOBALS);

const FORBIDDEN_PROP_KEYS = new Set<string>([
  '__proto__',
  'prototype',
  'constructor',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);

const RESERVED_DISALLOWED_KEYWORDS = new Set<string>([
  'function',
  'new',
  'class',
  'import',
  'export',
  'delete',
  'void',
  'yield',
  'await',
  'async',
  'var',
  'let',
  'const',
  'return',
  'throw',
  'try',
  'catch',
  'finally',
  'while',
  'for',
  'do',
  'switch',
  'with',
  'debugger',
  'this',
  'super',
]);

function assertSafeKey(key: PropertyKey): string | number {
  if (typeof key === 'symbol') {
    throw new Error('Blocked unsafe symbol property access in expression');
  }
  const str = String(key);
  if (FORBIDDEN_PROP_KEYS.has(str) || isDangerousKey(str)) {
    throw new Error(`Blocked unsafe property access "${str}" in expression`);
  }
  return typeof key === 'number' ? key : str;
}

// ---------------------------------------------------------------------------
// Safe standard library bindings (never exposes host globals or Function)
// ---------------------------------------------------------------------------

const SAFE_MATH = Object.freeze({
  abs: Math.abs,
  ceil: Math.ceil,
  floor: Math.floor,
  round: Math.round,
  trunc: Math.trunc,
  max: Math.max,
  min: Math.min,
  pow: Math.pow,
  sqrt: Math.sqrt,
  sign: Math.sign,
  log: Math.log,
  log10: Math.log10,
  exp: Math.exp,
  PI: Math.PI,
  E: Math.E,
});

const SAFE_ARRAY_NS = Object.freeze({
  isArray: Array.isArray,
});

const SAFE_OBJECT_NS = Object.freeze({
  keys: (obj: unknown) =>
    obj !== null && typeof obj === 'object' ? Object.keys(obj) : [],
  values: (obj: unknown) =>
    obj !== null && typeof obj === 'object' ? Object.values(obj) : [],
  entries: (obj: unknown) =>
    obj !== null && typeof obj === 'object' ? Object.entries(obj) : [],
});

const SAFE_JSON_NS = Object.freeze({
  stringify: JSON.stringify,
  parse: (input: unknown) => {
    const parsed: unknown = JSON.parse(String(input));
    return safeClone(parsed);
  },
});

const SAFE_TOP_LEVEL_CALLABLES = new Map<string, (...args: unknown[]) => unknown>([
  ['Number', (v?: unknown) => Number(v)],
  ['String', (v?: unknown) => String(v)],
  ['Boolean', (v?: unknown) => Boolean(v)],
  [
    'parseInt',
    (v?: unknown, radix?: unknown) =>
      parseInt(String(v), radix === undefined ? undefined : Number(radix)),
  ],
  ['parseFloat', (v?: unknown) => parseFloat(String(v))],
  ['isNaN', (v?: unknown) => Number.isNaN(Number(v)) || isNaN(v as number)],
  ['isFinite', (v?: unknown) => isFinite(v as number)],
  ['encodeURIComponent', (v?: unknown) => encodeURIComponent(String(v ?? ''))],
  ['decodeURIComponent', (v?: unknown) => decodeURIComponent(String(v ?? ''))],
]);

const SAFE_TOP_LEVEL_NAMESPACES = new Map<string, Record<string, unknown>>([
  ['Math', SAFE_MATH as unknown as Record<string, unknown>],
  ['Array', SAFE_ARRAY_NS as unknown as Record<string, unknown>],
  ['Object', SAFE_OBJECT_NS as unknown as Record<string, unknown>],
  ['JSON', SAFE_JSON_NS as unknown as Record<string, unknown>],
]);

const SAFE_ARRAY_METHODS = new Set([
  'includes',
  'indexOf',
  'lastIndexOf',
  'slice',
  'join',
  'concat',
  'push',
  'pop',
  'shift',
  'unshift',
  'flat',
  'reverse',
  'at',
]);

const SAFE_STRING_METHODS = new Set([
  'trim',
  'trimStart',
  'trimEnd',
  'toLowerCase',
  'toUpperCase',
  'slice',
  'substring',
  'includes',
  'indexOf',
  'lastIndexOf',
  'startsWith',
  'endsWith',
  'split',
  'replace',
  'replaceAll',
  'padStart',
  'padEnd',
  'charAt',
  'charCodeAt',
  'repeat',
  'at',
]);

const SAFE_NUMBER_METHODS = new Set(['toFixed', 'toPrecision', 'toString']);
const SAFE_BOOLEAN_METHODS = new Set(['toString']);

// ---------------------------------------------------------------------------
// Lexer
// ---------------------------------------------------------------------------

type TokenType =
  | 'number'
  | 'string'
  | 'template_head'
  | 'template_middle'
  | 'template_tail'
  | 'template_nosub'
  | 'ident'
  | 'punct'
  | 'eof';

interface Token {
  type: TokenType;
  value: string;
  numValue?: number;
}

function readEscapeSequence(src: string, idx: number): { char: string; nextIdx: number } {
  const ch = src[idx];
  switch (ch) {
    case 'n':
      return { char: '\n', nextIdx: idx + 1 };
    case 'r':
      return { char: '\r', nextIdx: idx + 1 };
    case 't':
      return { char: '\t', nextIdx: idx + 1 };
    case 'b':
      return { char: '\b', nextIdx: idx + 1 };
    case 'f':
      return { char: '\f', nextIdx: idx + 1 };
    case 'v':
      return { char: '\v', nextIdx: idx + 1 };
    case '0':
      return { char: '\0', nextIdx: idx + 1 };
    case '\\':
      return { char: '\\', nextIdx: idx + 1 };
    case "'":
      return { char: "'", nextIdx: idx + 1 };
    case '"':
      return { char: '"', nextIdx: idx + 1 };
    case '`':
      return { char: '`', nextIdx: idx + 1 };
    case '$':
      return { char: '$', nextIdx: idx + 1 };
    case 'x': {
      const hex = src.slice(idx + 1, idx + 3);
      if (/^[0-9a-fA-F]{2}$/.test(hex)) {
        return { char: String.fromCharCode(parseInt(hex, 16)), nextIdx: idx + 3 };
      }
      throw new Error('Invalid hex escape sequence in expression');
    }
    case 'u': {
      if (src[idx + 1] === '{') {
        const end = src.indexOf('}', idx + 2);
        if (end === -1) throw new Error('Unterminated unicode escape sequence');
        const hex = src.slice(idx + 2, end);
        const code = parseInt(hex, 16);
        if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) {
          throw new Error('Invalid unicode escape sequence in expression');
        }
        return { char: String.fromCodePoint(code), nextIdx: end + 1 };
      }
      const hex = src.slice(idx + 1, idx + 5);
      if (/^[0-9a-fA-F]{4}$/.test(hex)) {
        return { char: String.fromCharCode(parseInt(hex, 16)), nextIdx: idx + 5 };
      }
      throw new Error('Invalid unicode escape sequence in expression');
    }
    default:
      return { char: ch ?? '', nextIdx: idx + 1 };
  }
}

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = src.length;
  // Track brace depth inside template literal interpolations `${ ... }`
  const templateBraceStack: number[] = [];

  const readTemplateSegment = (startIdx: number, isHead: boolean): void => {
    let cur = startIdx;
    let out = '';
    while (cur < len) {
      const ch = src[cur]!;
      if (ch === '`') {
        tokens.push({
          type: isHead ? 'template_nosub' : 'template_tail',
          value: out,
        });
        i = cur + 1;
        return;
      }
      if (ch === '$' && src[cur + 1] === '{') {
        tokens.push({
          type: isHead ? 'template_head' : 'template_middle',
          value: out,
        });
        templateBraceStack.push(0);
        i = cur + 2;
        return;
      }
      if (ch === '\\') {
        const esc = readEscapeSequence(src, cur + 1);
        out += esc.char;
        cur = esc.nextIdx;
        continue;
      }
      out += ch;
      cur += 1;
    }
    throw new Error('Unterminated template literal in expression');
  };

  while (i < len) {
    const ch = src[i]!;

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v') {
      i += 1;
      continue;
    }

    // Comments (disallow silently skipping malicious tricks? Safe to skip standard comments)
    if (ch === '/' && src[i + 1] === '/') {
      while (i < len && src[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end === -1) throw new Error('Unterminated block comment in expression');
      i = end + 2;
      continue;
    }

    // String literals
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let cur = i + 1;
      let out = '';
      while (cur < len && src[cur] !== quote) {
        if (src[cur] === '\\') {
          const esc = readEscapeSequence(src, cur + 1);
          out += esc.char;
          cur = esc.nextIdx;
        } else {
          out += src[cur]!;
          cur += 1;
        }
      }
      if (cur >= len) {
        throw new Error('Unterminated string literal in expression');
      }
      tokens.push({ type: 'string', value: out });
      i = cur + 1;
      continue;
    }

    // Template literals
    if (ch === '`') {
      readTemplateSegment(i + 1, true);
      continue;
    }

    // Template continuation on matching `}`
    if (ch === '}' && templateBraceStack.length > 0) {
      const top = templateBraceStack[templateBraceStack.length - 1]!;
      if (top === 0) {
        templateBraceStack.pop();
        readTemplateSegment(i + 1, false);
        continue;
      }
      templateBraceStack[templateBraceStack.length - 1] = top - 1;
      tokens.push({ type: 'punct', value: '}' });
      i += 1;
      continue;
    }

    if (ch === '{' && templateBraceStack.length > 0) {
      templateBraceStack[templateBraceStack.length - 1] =
        templateBraceStack[templateBraceStack.length - 1]! + 1;
      tokens.push({ type: 'punct', value: '{' });
      i += 1;
      continue;
    }

    // Numbers
    if (
      (ch >= '0' && ch <= '9') ||
      (ch === '.' && src[i + 1] && src[i + 1]! >= '0' && src[i + 1]! <= '9')
    ) {
      let cur = i;
      while (cur < len && /[0-9]/.test(src[cur]!)) cur += 1;
      if (src[cur] === '.' && /[0-9]/.test(src[cur + 1] ?? '')) {
        cur += 1;
        while (cur < len && /[0-9]/.test(src[cur]!)) cur += 1;
      } else if (src[cur] === '.') {
        cur += 1;
      }
      if (src[cur] === 'e' || src[cur] === 'E') {
        cur += 1;
        if (src[cur] === '+' || src[cur] === '-') cur += 1;
        if (!/[0-9]/.test(src[cur] ?? '')) {
          throw new Error('Invalid numeric exponent in expression');
        }
        while (cur < len && /[0-9]/.test(src[cur]!)) cur += 1;
      }
      const raw = src.slice(i, cur);
      tokens.push({ type: 'number', value: raw, numValue: Number(raw) });
      i = cur;
      continue;
    }

    // Identifiers
    if (/[a-zA-Z_$]/.test(ch)) {
      let cur = i + 1;
      while (cur < len && /[a-zA-Z0-9_$]/.test(src[cur]!)) cur += 1;
      const ident = src.slice(i, cur);
      if (RESERVED_DISALLOWED_KEYWORDS.has(ident)) {
        throw new Error(`Disallowed keyword "${ident}" in expression`);
      }
      tokens.push({ type: 'ident', value: ident });
      i = cur;
      continue;
    }

    // Multi-char punctuators
    const three = src.slice(i, i + 3);
    if (three === '===' || three === '!==' || three === '...') {
      if (three === '...') {
        throw new Error('Spread syntax is not supported in expression');
      }
      tokens.push({ type: 'punct', value: three });
      i += 3;
      continue;
    }

    const two = src.slice(i, i + 2);
    if (
      two === '==' ||
      two === '!=' ||
      two === '<=' ||
      two === '>=' ||
      two === '&&' ||
      two === '||' ||
      two === '??' ||
      two === '?.'
    ) {
      // Distinguish `?.` followed by a digit (ternary `a ? .5 : 1`) from optional chaining
      if (two === '?.' && src[i + 2] && src[i + 2]! >= '0' && src[i + 2]! <= '9') {
        tokens.push({ type: 'punct', value: '?' });
        i += 1;
        continue;
      }
      tokens.push({ type: 'punct', value: two });
      i += 2;
      continue;
    }

    if (two === '=>') {
      throw new Error('Arrow functions are not allowed in expressions');
    }

    if (two === '++' || two === '--') {
      throw new Error('Increment/decrement operators are not allowed in expressions');
    }

    if ('()[]{},.:?;+-*/%<>!='.includes(ch)) {
      if (ch === '=') {
        throw new Error('Assignment is not allowed in expressions');
      }
      tokens.push({ type: 'punct', value: ch });
      i += 1;
      continue;
    }

    throw new Error(`Unexpected character "${ch}" in expression`);
  }

  tokens.push({ type: 'eof', value: '' });
  return tokens;
}

// ---------------------------------------------------------------------------
// AST Nodes & Recursive-Descent Parser
// ---------------------------------------------------------------------------

type AstNode =
  | { type: 'literal'; value: unknown }
  | { type: 'ident'; name: string }
  | { type: 'array'; elements: AstNode[] }
  | { type: 'object'; props: Array<{ key: string; value: AstNode }> }
  | { type: 'template'; quasis: string[]; expressions: AstNode[] }
  | { type: 'sequence'; expressions: AstNode[] }
  | { type: 'unary'; op: string; arg: AstNode }
  | { type: 'binary'; op: string; left: AstNode; right: AstNode }
  | { type: 'logical'; op: '&&' | '||' | '??'; left: AstNode; right: AstNode }
  | { type: 'conditional'; test: AstNode; consequent: AstNode; alternate: AstNode }
  | {
      type: 'member';
      object: AstNode;
      property: AstNode | string;
      computed: boolean;
      optional: boolean;
    }
  | { type: 'call'; callee: AstNode; args: AstNode[]; optional: boolean };

class Parser {
  private pos = 0;
  private depth = 0;

  constructor(private readonly tokens: Token[]) {}

  private peek(): Token {
    return this.tokens[this.pos] ?? { type: 'eof', value: '' };
  }

  private consume(): Token {
    const tok = this.peek();
    this.pos += 1;
    return tok;
  }

  private matchPunct(val: string): boolean {
    const tok = this.peek();
    if (tok.type === 'punct' && tok.value === val) {
      this.pos += 1;
      return true;
    }
    return false;
  }

  private expectPunct(val: string): void {
    if (!this.matchPunct(val)) {
      throw new Error(`Expected "${val}" in expression`);
    }
  }

  private enter(): void {
    this.depth += 1;
    if (this.depth > MAX_AST_DEPTH) {
      throw new Error('Expression nesting is too deep');
    }
  }

  private leave(): void {
    this.depth -= 1;
  }

  parse(): AstNode {
    const node = this.parseSequence();
    if (this.peek().type !== 'eof') {
      throw new Error(`Unexpected token "${this.peek().value || this.peek().type}" in expression`);
    }
    return node;
  }

  private parseSequence(): AstNode {
    this.enter();
    try {
      const expressions = [this.parseConditional()];
      while (this.matchPunct(',')) {
        expressions.push(this.parseConditional());
      }
      return expressions.length === 1
        ? expressions[0]!
        : { type: 'sequence', expressions };
    } finally {
      this.leave();
    }
  }

  private parseConditional(): AstNode {
    this.enter();
    try {
      const test = this.parseNullish();
      if (this.matchPunct('?')) {
        const consequent = this.parseConditional();
        this.expectPunct(':');
        const alternate = this.parseConditional();
        return { type: 'conditional', test, consequent, alternate };
      }
      return test;
    } finally {
      this.leave();
    }
  }

  private parseNullish(): AstNode {
    let left = this.parseLogicalOr();
    while (this.matchPunct('??')) {
      const right = this.parseLogicalOr();
      left = { type: 'logical', op: '??', left, right };
    }
    return left;
  }

  private parseLogicalOr(): AstNode {
    let left = this.parseLogicalAnd();
    while (this.matchPunct('||')) {
      const right = this.parseLogicalAnd();
      left = { type: 'logical', op: '||', left, right };
    }
    return left;
  }

  private parseLogicalAnd(): AstNode {
    let left = this.parseEquality();
    while (this.matchPunct('&&')) {
      const right = this.parseEquality();
      left = { type: 'logical', op: '&&', left, right };
    }
    return left;
  }

  private parseEquality(): AstNode {
    let left = this.parseRelational();
    while (true) {
      const tok = this.peek();
      if (
        tok.type === 'punct' &&
        (tok.value === '===' || tok.value === '!==' || tok.value === '==' || tok.value === '!=')
      ) {
        this.consume();
        const right = this.parseRelational();
        left = { type: 'binary', op: tok.value, left, right };
        continue;
      }
      break;
    }
    return left;
  }

  private parseRelational(): AstNode {
    let left = this.parseAdditive();
    while (true) {
      const tok = this.peek();
      if (
        tok.type === 'punct' &&
        (tok.value === '<' || tok.value === '<=' || tok.value === '>' || tok.value === '>=')
      ) {
        this.consume();
        const right = this.parseAdditive();
        left = { type: 'binary', op: tok.value, left, right };
        continue;
      }
      if (tok.type === 'ident' && tok.value === 'in') {
        this.consume();
        const right = this.parseAdditive();
        left = { type: 'binary', op: 'in', left, right };
        continue;
      }
      break;
    }
    return left;
  }

  private parseAdditive(): AstNode {
    let left = this.parseMultiplicative();
    while (true) {
      const tok = this.peek();
      if (tok.type === 'punct' && (tok.value === '+' || tok.value === '-')) {
        this.consume();
        const right = this.parseMultiplicative();
        left = { type: 'binary', op: tok.value, left, right };
        continue;
      }
      break;
    }
    return left;
  }

  private parseMultiplicative(): AstNode {
    let left = this.parseUnary();
    while (true) {
      const tok = this.peek();
      if (tok.type === 'punct' && (tok.value === '*' || tok.value === '/' || tok.value === '%')) {
        this.consume();
        const right = this.parseUnary();
        left = { type: 'binary', op: tok.value, left, right };
        continue;
      }
      break;
    }
    return left;
  }

  private parseUnary(): AstNode {
    this.enter();
    try {
      const tok = this.peek();
      if (
        (tok.type === 'punct' && (tok.value === '!' || tok.value === '+' || tok.value === '-')) ||
        (tok.type === 'ident' && tok.value === 'typeof')
      ) {
        this.consume();
        return { type: 'unary', op: tok.value, arg: this.parseUnary() };
      }
      return this.parsePostfix();
    } finally {
      this.leave();
    }
  }

  private parsePostfix(): AstNode {
    let expr = this.parsePrimary();
    while (true) {
      const tok = this.peek();
      if (tok.type === 'punct' && tok.value === '.') {
        this.consume();
        const prop = this.consume();
        if (prop.type !== 'ident') {
          throw new Error('Expected property name after "." in expression');
        }
        assertSafeKey(prop.value);
        expr = { type: 'member', object: expr, property: prop.value, computed: false, optional: false };
        continue;
      }
      if (tok.type === 'punct' && tok.value === '?.') {
        this.consume();
        if (this.matchPunct('[')) {
          const propExpr = this.parseSequence();
          this.expectPunct(']');
          expr = { type: 'member', object: expr, property: propExpr, computed: true, optional: true };
          continue;
        }
        if (this.matchPunct('(')) {
          const args = this.parseArgs();
          expr = { type: 'call', callee: expr, args, optional: true };
          continue;
        }
        const prop = this.consume();
        if (prop.type !== 'ident') {
          throw new Error('Expected property name after "?." in expression');
        }
        assertSafeKey(prop.value);
        expr = { type: 'member', object: expr, property: prop.value, computed: false, optional: true };
        continue;
      }
      if (tok.type === 'punct' && tok.value === '[') {
        this.consume();
        const propExpr = this.parseSequence();
        this.expectPunct(']');
        expr = { type: 'member', object: expr, property: propExpr, computed: true, optional: false };
        continue;
      }
      if (tok.type === 'punct' && tok.value === '(') {
        this.consume();
        const args = this.parseArgs();
        expr = { type: 'call', callee: expr, args, optional: false };
        continue;
      }
      break;
    }
    return expr;
  }

  private parseArgs(): AstNode[] {
    const args: AstNode[] = [];
    if (this.matchPunct(')')) return args;
    args.push(this.parseConditional());
    while (this.matchPunct(',')) {
      if (this.peek().type === 'punct' && this.peek().value === ')') break;
      args.push(this.parseConditional());
    }
    this.expectPunct(')');
    return args;
  }

  private parsePrimary(): AstNode {
    this.enter();
    try {
      const tok = this.consume();
      if (tok.type === 'number') {
        return { type: 'literal', value: tok.numValue ?? Number(tok.value) };
      }
      if (tok.type === 'string') {
        return { type: 'literal', value: tok.value };
      }
      if (tok.type === 'template_nosub') {
        return { type: 'literal', value: tok.value };
      }
      if (tok.type === 'template_head') {
        const quasis = [tok.value];
        const expressions: AstNode[] = [];
        expressions.push(this.parseSequence());
        while (true) {
          const next = this.consume();
          if (next.type === 'template_middle') {
            quasis.push(next.value);
            expressions.push(this.parseSequence());
            continue;
          }
          if (next.type === 'template_tail') {
            quasis.push(next.value);
            break;
          }
          throw new Error('Malformed template literal in expression');
        }
        return { type: 'template', quasis, expressions };
      }
      if (tok.type === 'ident') {
        if (tok.value === 'true') return { type: 'literal', value: true };
        if (tok.value === 'false') return { type: 'literal', value: false };
        if (tok.value === 'null') return { type: 'literal', value: null };
        if (tok.value === 'undefined') return { type: 'literal', value: undefined };
        return { type: 'ident', name: tok.value };
      }
      if (tok.type === 'punct' && tok.value === '(') {
        const inner = this.parseSequence();
        this.expectPunct(')');
        return inner;
      }
      if (tok.type === 'punct' && tok.value === '[') {
        const elements: AstNode[] = [];
        if (!this.matchPunct(']')) {
          elements.push(this.parseConditional());
          while (this.matchPunct(',')) {
            if (this.peek().type === 'punct' && this.peek().value === ']') break;
            elements.push(this.parseConditional());
          }
          this.expectPunct(']');
        }
        return { type: 'array', elements };
      }
      if (tok.type === 'punct' && tok.value === '{') {
        const props: Array<{ key: string; value: AstNode }> = [];
        if (!this.matchPunct('}')) {
          do {
            if (this.peek().type === 'punct' && this.peek().value === '}') break;
            const keyTok = this.consume();
            let key: string;
            if (keyTok.type === 'ident' || keyTok.type === 'string' || keyTok.type === 'number') {
              key = String(keyTok.value);
            } else {
              throw new Error('Invalid object key in expression');
            }
            assertSafeKey(key);
            if (this.matchPunct(':')) {
              const value = this.parseConditional();
              props.push({ key, value });
            } else if (keyTok.type === 'ident') {
              props.push({ key, value: { type: 'ident', name: key } });
            } else {
              throw new Error('Expected ":" after object property key');
            }
          } while (this.matchPunct(','));
          this.expectPunct('}');
        }
        return { type: 'object', props };
      }
      throw new Error(`Unexpected token "${tok.value || tok.type}" in expression`);
    } finally {
      this.leave();
    }
  }
}

// ---------------------------------------------------------------------------
// Evaluator
// ---------------------------------------------------------------------------

function evalAst(
  node: AstNode,
  clonedValues: Record<string, unknown>,
  state: { steps: number }
): unknown {
  state.steps += 1;
  if (state.steps > MAX_EVAL_STEPS) {
    throw new Error('Expression exceeded maximum evaluation steps');
  }

  switch (node.type) {
    case 'literal':
      return node.value;

    case 'ident': {
      if (node.name === 'values') {
        return clonedValues;
      }
      if (FORBIDDEN_GLOBAL_SET.has(node.name)) {
        return undefined;
      }
      if (SAFE_TOP_LEVEL_NAMESPACES.has(node.name)) {
        return SAFE_TOP_LEVEL_NAMESPACES.get(node.name);
      }
      if (SAFE_TOP_LEVEL_CALLABLES.has(node.name)) {
        return SAFE_TOP_LEVEL_CALLABLES.get(node.name);
      }
      if (node.name === 'NaN') return NaN;
      if (node.name === 'Infinity') return Infinity;
      return undefined;
    }

    case 'array':
      return node.elements.map((el) => evalAst(el, clonedValues, state));

    case 'object': {
      const obj: Record<string, unknown> = {};
      for (const prop of node.props) {
        assertSafeKey(prop.key);
        obj[prop.key] = evalAst(prop.value, clonedValues, state);
      }
      return obj;
    }

    case 'template': {
      let out = node.quasis[0] ?? '';
      for (let i = 0; i < node.expressions.length; i++) {
        const val = evalAst(node.expressions[i]!, clonedValues, state);
        out += val === undefined ? 'undefined' : val === null ? 'null' : String(val);
        out += node.quasis[i + 1] ?? '';
      }
      return out;
    }

    case 'sequence': {
      let last: unknown = undefined;
      for (const expr of node.expressions) {
        last = evalAst(expr, clonedValues, state);
      }
      return last;
    }

    case 'unary': {
      if (node.op === 'typeof') {
        if (node.arg.type === 'ident') {
          const val = evalAst(node.arg, clonedValues, state);
          return typeof val;
        }
        return typeof evalAst(node.arg, clonedValues, state);
      }
      const val = evalAst(node.arg, clonedValues, state);
      switch (node.op) {
        case '!':
          return !val;
        case '+':
          return Number(val);
        case '-':
          return -Number(val);
        default:
          throw new Error(`Unsupported unary operator "${node.op}"`);
      }
    }

    case 'logical': {
      const left = evalAst(node.left, clonedValues, state);
      if (node.op === '&&') return left ? evalAst(node.right, clonedValues, state) : left;
      if (node.op === '||') return left ? left : evalAst(node.right, clonedValues, state);
      // ??
      return left !== null && left !== undefined
        ? left
        : evalAst(node.right, clonedValues, state);
    }

    case 'binary': {
      const left = evalAst(node.left, clonedValues, state);
      const right = evalAst(node.right, clonedValues, state);
      switch (node.op) {
        case '+':
          return (left as number) + (right as number);
        case '-':
          return Number(left) - Number(right);
        case '*':
          return Number(left) * Number(right);
        case '/':
          return Number(left) / Number(right);
        case '%':
          return Number(left) % Number(right);
        case '===':
          return left === right;
        case '!==':
          return left !== right;
        case '==':
          // eslint-disable-next-line eqeqeq
          return left == right;
        case '!=':
          // eslint-disable-next-line eqeqeq
          return left != right;
        case '<':
          return (left as number) < (right as number);
        case '<=':
          return (left as number) <= (right as number);
        case '>':
          return (left as number) > (right as number);
        case '>=':
          return (left as number) >= (right as number);
        case 'in': {
          if (right === null || typeof right !== 'object') {
            throw new TypeError('Cannot use "in" operator on non-object');
          }
          const key = assertSafeKey(left as PropertyKey);
          return Object.prototype.hasOwnProperty.call(right, key);
        }
        default:
          throw new Error(`Unsupported binary operator "${node.op}"`);
      }
    }

    case 'conditional': {
      const test = evalAst(node.test, clonedValues, state);
      return evalAst(test ? node.consequent : node.alternate, clonedValues, state);
    }

    case 'member': {
      const obj = evalAst(node.object, clonedValues, state);
      if (obj === null || obj === undefined) {
        if (node.optional) return undefined;
        throw new TypeError(
          `Cannot read properties of ${obj === null ? 'null' : 'undefined'}`
        );
      }
      const rawKey =
        node.computed && typeof node.property !== 'string'
          ? evalAst(node.property, clonedValues, state)
          : (node.property as string);
      const key = assertSafeKey(rawKey as PropertyKey);

      if (typeof obj === 'string') {
        if (key === 'length') return obj.length;
        const idx = Number(key);
        if (Number.isInteger(idx) && idx >= 0 && String(idx) === String(key)) {
          return obj[idx];
        }
        return undefined;
      }

      if (Array.isArray(obj)) {
        if (key === 'length') return obj.length;
        const idx = Number(key);
        if (Number.isInteger(idx) && idx >= 0 && String(idx) === String(key)) {
          return obj[idx];
        }
        return undefined;
      }

      if (typeof obj === 'object') {
        // Safe namespaces (Math, Array, Object, JSON) only expose their own frozen keys
        if (Object.prototype.hasOwnProperty.call(obj, key)) {
          return (obj as Record<string, unknown>)[String(key)];
        }
        return undefined;
      }

      return undefined;
    }

    case 'call': {
      // 1. Direct method call on member expression (strict allowlist)
      if (node.callee.type === 'member') {
        const target = evalAst(node.callee.object, clonedValues, state);
        if (target === null || target === undefined) {
          if (node.optional || node.callee.optional) return undefined;
          throw new TypeError(
            `Cannot call method on ${target === null ? 'null' : 'undefined'}`
          );
        }

        const rawKey =
          node.callee.computed && typeof node.callee.property !== 'string'
            ? evalAst(node.callee.property, clonedValues, state)
            : (node.callee.property as string);
        const methodName = String(assertSafeKey(rawKey as PropertyKey));
        const args = node.args.map((arg) => evalAst(arg, clonedValues, state));

        // Safe static namespace methods (Math.max, Array.isArray, Object.keys, JSON.stringify, ...)
        if (
          target === (SAFE_MATH as unknown) ||
          target === (SAFE_ARRAY_NS as unknown) ||
          target === (SAFE_OBJECT_NS as unknown) ||
          target === (SAFE_JSON_NS as unknown)
        ) {
          const nsRecord = target as Record<string, unknown>;
          if (
            Object.prototype.hasOwnProperty.call(nsRecord, methodName) &&
            typeof nsRecord[methodName] === 'function'
          ) {
            return (nsRecord[methodName] as (...a: unknown[]) => unknown)(...args);
          }
          throw new Error(`Disallowed method "${methodName}" in expression`);
        }

        if (Array.isArray(target)) {
          if (SAFE_ARRAY_METHODS.has(methodName)) {
            const fn = (target as unknown as Record<string, unknown>)[methodName];
            if (typeof fn === 'function') {
              return (fn as (...a: unknown[]) => unknown).apply(target, args);
            }
          }
          throw new Error(`Disallowed array method "${methodName}" in expression`);
        }

        if (typeof target === 'string') {
          if (SAFE_STRING_METHODS.has(methodName)) {
            const fn = (String.prototype as unknown as Record<string, unknown>)[methodName];
            if (typeof fn === 'function') {
              return (fn as (...a: unknown[]) => unknown).apply(target, args);
            }
          }
          throw new Error(`Disallowed string method "${methodName}" in expression`);
        }

        if (typeof target === 'number') {
          if (SAFE_NUMBER_METHODS.has(methodName)) {
            const fn = (Number.prototype as unknown as Record<string, unknown>)[methodName];
            if (typeof fn === 'function') {
              return (fn as (...a: unknown[]) => unknown).apply(target, args);
            }
          }
          throw new Error(`Disallowed number method "${methodName}" in expression`);
        }

        if (typeof target === 'boolean') {
          if (SAFE_BOOLEAN_METHODS.has(methodName)) {
            const fn = (Boolean.prototype as unknown as Record<string, unknown>)[methodName];
            if (typeof fn === 'function') {
              return (fn as (...a: unknown[]) => unknown).apply(target, args);
            }
          }
          throw new Error(`Disallowed boolean method "${methodName}" in expression`);
        }

        throw new Error(`Disallowed method call "${methodName}" in expression`);
      }

      // 2. Direct top-level callable (Number, String, parseInt, etc.)
      if (node.callee.type === 'ident') {
        const fn = SAFE_TOP_LEVEL_CALLABLES.get(node.callee.name);
        if (!fn) {
          throw new TypeError(`${node.callee.name} is not a callable function in expressions`);
        }
        const args = node.args.map((arg) => evalAst(arg, clonedValues, state));
        return fn(...args);
      }

      if (node.optional) {
        const callee = evalAst(node.callee, clonedValues, state);
        if (callee === null || callee === undefined) return undefined;
      }
      throw new TypeError('Arbitrary function invocation is not allowed in expressions');
    }
  }
}

export function evaluateExpression(
  expr: string,
  values: Record<string, unknown>
): ExpressionResult {
  if (typeof expr !== 'string' || expr.trim().length === 0) {
    return { ok: true, value: undefined };
  }

  const trimmed = expr.trim();
  if (trimmed.length > MAX_EXPRESSION_LENGTH) {
    return {
      ok: false,
      value: undefined,
      error: `Expression exceeds maximum length of ${MAX_EXPRESSION_LENGTH} characters`,
    };
  }

  try {
    const tokens = tokenize(trimmed);
    const ast = new Parser(tokens).parse();
    const clonedValues = safeClone(values ?? {});
    const value = evalAst(ast, clonedValues, { steps: 0 });
    return { ok: true, value };
  } catch (err) {
    return {
      ok: false,
      value: undefined,
      error: formatError(err),
    };
  }
}

export function evaluateVisibility(
  visibleIf: string | undefined,
  values: Record<string, unknown>
): VisibilityResult {
  if (!visibleIf || visibleIf.trim().length === 0) {
    return { visible: true };
  }

  const result = evaluateExpression(visibleIf, values);
  if (!result.ok) {
    return { visible: false, error: result.error };
  }

  return { visible: Boolean(result.value) };
}

/**
 * Balanced `{{ ... }}` scanner that respects quoted strings and nested `{}`.
 */
export function interpolateText(
  template: string,
  values: Record<string, unknown>
): InterpolateResult {
  if (!template) {
    return { text: '', errors: [] };
  }

  const errors: string[] = [];
  let result = '';
  let i = 0;

  while (i < template.length) {
    const start = template.indexOf('{{', i);
    if (start === -1) {
      result += template.slice(i);
      break;
    }

    result += template.slice(i, start);
    let cursor = start + 2;
    let braceDepth = 0;
    let inQuote: string | null = null;
    let end = -1;

    while (cursor < template.length) {
      const ch = template[cursor]!;
      if (inQuote) {
        if (ch === '\\') {
          cursor += 2;
          continue;
        }
        if (ch === inQuote) {
          inQuote = null;
        }
        cursor += 1;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        inQuote = ch;
        cursor += 1;
        continue;
      }
      if (ch === '{') {
        braceDepth += 1;
        cursor += 1;
        continue;
      }
      if (ch === '}') {
        if (braceDepth > 0) {
          braceDepth -= 1;
          cursor += 1;
          continue;
        }
        if (template[cursor + 1] === '}') {
          end = cursor;
          break;
        }
      }
      cursor += 1;
    }

    if (end === -1) {
      // No matching closing `}}`, preserve remaining text literally
      result += template.slice(start);
      break;
    }

    const expr = template.slice(start + 2, end).trim();
    i = end + 2;

    if (!expr) {
      continue;
    }

    const res = evaluateExpression(expr, values);
    if (!res.ok) {
      errors.push(res.error ?? `Failed to evaluate "${expr}"`);
      continue;
    }

    if (res.value === null || res.value === undefined) {
      continue;
    }

    if (typeof res.value === 'object') {
      try {
        result += JSON.stringify(res.value);
      } catch {
        result += String(res.value);
      }
      continue;
    }

    result += String(res.value);
  }

  return { text: result, errors };
}

export function computeDerivedValues(
  blocks: Block[],
  values: Record<string, unknown>
): DerivedValuesResult {
  const nextValues: Record<string, unknown> = safeClone(values ?? {});
  const errors: Record<string, string> = {};

  if (!Array.isArray(blocks)) {
    return { values: nextValues, errors };
  }

  const computedBlocks: Block[] = [];
  const collect = (list: Block[]) => {
    for (const block of list) {
      if (block.type === 'section' && Array.isArray(block.children)) {
        collect(block.children);
        continue;
      }
      if (
        block.type === 'computed' &&
        block.expression &&
        block.expression.trim().length > 0
      ) {
        computedBlocks.push(block);
      }
    }
  };
  collect(blocks);

  // Up to 3 convergence passes so computed blocks referencing later computed blocks resolve
  const MAX_PASSES = 3;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let changed = false;
    for (const block of computedBlocks) {
      const res = evaluateExpression(block.expression!, nextValues);
      if (res.ok) {
        if (block.key && !isDangerousKey(block.key)) {
          if (!Object.is(nextValues[block.key], res.value)) {
            nextValues[block.key] = res.value;
            changed = true;
          }
          delete errors[block.key];
        }
      } else if (block.key) {
        errors[block.key] =
          res.error ?? 'Failed to evaluate computed expression';
      }
    }
    if (!changed) break;
  }

  return { values: nextValues, errors };
}

const NON_INPUT_BLOCK_TYPES = new Set<string>([
  'heading',
  'paragraph',
  'divider',
  'page_break',
  'section',
  'callout',
  'markdown',
  'image',
  'embed',
  'computed',
  'payment',
  'hidden',
]);

/**
 * Strips any client-supplied values for `computed` block keys and recomputes
 * all derived values authoritatively on the server.
 */
export function prepareServerSubmissionValues(
  blocks: Block[],
  rawValues: Record<string, unknown>
): Record<string, unknown> {
  const cleaned = safeClone(rawValues ?? {});
  const stripComputed = (list: Block[]) => {
    for (const block of list) {
      if (block.type === 'section' && Array.isArray(block.children)) {
        stripComputed(block.children);
        continue;
      }
      if (block.type === 'computed' && block.key && !isDangerousKey(block.key)) {
        delete cleaned[block.key];
      }
    }
  };
  if (Array.isArray(blocks)) {
    stripComputed(blocks);
  }
  return computeDerivedValues(blocks, cleaned).values;
}

/**
 * Validates all visible required input blocks on the server.
 * Skips display-only, hidden, computed, and payment blocks.
 */
export function validateRequiredBlocks(
  blocks: Block[],
  values: Record<string, unknown>
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!Array.isArray(blocks)) return errors;

  const isMissingValue = (block: Block, val: unknown): boolean => {
    if (val === undefined || val === null) return true;
    if (block.type === 'checkbox') {
      return val !== true;
    }
    if (block.type === 'multiselect' || block.type === 'repeater') {
      return !Array.isArray(val) || val.length === 0;
    }
    if (
      block.type === 'number' ||
      block.type === 'rating' ||
      block.type === 'scale' ||
      block.type === 'slider'
    ) {
      if (typeof val === 'string' && val.trim() === '') return true;
      const num = Number(val);
      return !Number.isFinite(num);
    }
    if (block.type === 'file' || block.type === 'signature') {
      if (typeof val === 'string') return val.trim().length === 0;
      if (Array.isArray(val)) return val.length === 0;
      if (typeof val === 'object') return Object.keys(val as object).length === 0;
      return true;
    }
    if (typeof val === 'string') {
      return val.trim().length === 0;
    }
    return false;
  };

  const walk = (list: Block[]) => {
    for (const block of list) {
      if (block.visibleIf && !evaluateVisibility(block.visibleIf, values).visible) {
        continue;
      }
      if (block.type === 'section' && Array.isArray(block.children)) {
        walk(block.children);
        continue;
      }
      if (NON_INPUT_BLOCK_TYPES.has(block.type) || !block.required || !block.key) {
        continue;
      }
      if (isMissingValue(block, values[block.key])) {
        errors[block.key] = `${block.label || block.key} is required`;
      }
    }
  };

  walk(blocks);
  return errors;
}
