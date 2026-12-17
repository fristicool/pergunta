import type { Block, BlockType, SelectOption } from '@/lib/types';

export type BlockCategory = 'Inputs' | 'Layout' | 'Logic & Script';

export const BLOCK_CATEGORY_ORDER: BlockCategory[] = [
  'Inputs',
  'Layout',
  'Logic & Script',
];

export interface BlockCatalogItem {
  type: BlockType;
  label: string;
  shortLabel: string;
  description: string;
  category: BlockCategory;
  keywords: string[];
  canBeRepeaterChild: boolean;
  supportsRequired: boolean;
  supportsPlaceholder: boolean;
  supportsDefaultValue: boolean;
  defaultLabel: string;
  defaultPlaceholder?: string;
  keyPrefix: string;
}

// Ordered strictly by BLOCK_CATEGORY_ORDER ('Inputs' -> 'Layout' -> 'Logic & Script')
// so filtered indices match rendered menu order 1:1.
export const BLOCK_CATALOG: BlockCatalogItem[] = [
  // Inputs
  {
    type: 'text',
    label: 'Short text',
    shortLabel: 'Text',
    description: 'Single-line answer field',
    category: 'Inputs',
    keywords: ['input', 'string', 'name', 'short', 'field', 'answer'],
    canBeRepeaterChild: true,
    supportsRequired: true,
    supportsPlaceholder: true,
    supportsDefaultValue: true,
    defaultLabel: 'Short answer',
    defaultPlaceholder: 'Type your answer...',
    keyPrefix: 'field',
  },
  {
    type: 'textarea',
    label: 'Long text',
    shortLabel: 'Long text',
    description: 'Multi-line paragraph response',
    category: 'Inputs',
    keywords: ['long', 'multiline', 'notes', 'comment', 'bio', 'message', 'paragraph'],
    canBeRepeaterChild: true,
    supportsRequired: true,
    supportsPlaceholder: true,
    supportsDefaultValue: true,
    defaultLabel: 'Long answer',
    defaultPlaceholder: 'Type your detailed answer...',
    keyPrefix: 'notes',
  },
  {
    type: 'number',
    label: 'Number',
    shortLabel: 'Number',
    description: 'Quantities, prices, or counts',
    category: 'Inputs',
    keywords: ['integer', 'float', 'amount', 'quantity', 'numeric', 'count'],
    canBeRepeaterChild: true,
    supportsRequired: true,
    supportsPlaceholder: true,
    supportsDefaultValue: true,
    defaultLabel: 'Number',
    defaultPlaceholder: '0',
    keyPrefix: 'number',
  },
  {
    type: 'email',
    label: 'Email',
    shortLabel: 'Email',
    description: 'Email address with validation',
    category: 'Inputs',
    keywords: ['mail', 'contact', 'address'],
    canBeRepeaterChild: true,
    supportsRequired: true,
    supportsPlaceholder: true,
    supportsDefaultValue: true,
    defaultLabel: 'Email address',
    defaultPlaceholder: 'name@example.com',
    keyPrefix: 'email',
  },
  {
    type: 'select',
    label: 'Dropdown',
    shortLabel: 'Dropdown',
    description: 'Single choice from a list of options',
    category: 'Inputs',
    keywords: ['select', 'choice', 'menu', 'options', 'picklist'],
    canBeRepeaterChild: true,
    supportsRequired: true,
    supportsPlaceholder: false,
    supportsDefaultValue: true,
    defaultLabel: 'Select an option',
    keyPrefix: 'select',
  },
  {
    type: 'checkbox',
    label: 'Checkbox',
    shortLabel: 'Checkbox',
    description: 'Toggle for opt-ins or conditional logic',
    category: 'Inputs',
    keywords: ['boolean', 'toggle', 'check', 'agree', 'switch'],
    canBeRepeaterChild: true,
    supportsRequired: true,
    supportsPlaceholder: false,
    supportsDefaultValue: true,
    defaultLabel: 'I agree to the terms',
    keyPrefix: 'checkbox',
  },
  {
    type: 'date',
    label: 'Date',
    shortLabel: 'Date',
    description: 'Calendar date picker',
    category: 'Inputs',
    keywords: ['calendar', 'day', 'schedule', 'birthday', 'time'],
    canBeRepeaterChild: true,
    supportsRequired: true,
    supportsPlaceholder: true,
    supportsDefaultValue: true,
    defaultLabel: 'Date',
    defaultPlaceholder: 'YYYY-MM-DD',
    keyPrefix: 'date',
  },
  {
    type: 'rating',
    label: 'Rating',
    shortLabel: 'Rating',
    description: '1 to 5 star rating scale',
    category: 'Inputs',
    keywords: ['stars', 'score', 'review', 'nps', 'feedback', 'rank'],
    canBeRepeaterChild: true,
    supportsRequired: true,
    supportsPlaceholder: false,
    supportsDefaultValue: true,
    defaultLabel: 'How would you rate your experience?',
    keyPrefix: 'rating',
  },

  // Layout
  {
    type: 'heading',
    label: 'Heading',
    shortLabel: 'Heading',
    description: 'Section title inside your form',
    category: 'Layout',
    keywords: ['title', 'h1', 'h2', 'header', 'section'],
    canBeRepeaterChild: false,
    supportsRequired: false,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: 'Section heading',
    keyPrefix: 'heading',
  },
  {
    type: 'paragraph',
    label: 'Paragraph',
    shortLabel: 'Paragraph',
    description: 'Body copy with {{ expressions }}',
    category: 'Layout',
    keywords: ['text', 'note', 'description', 'copy', 'interpolation'],
    canBeRepeaterChild: false,
    supportsRequired: false,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: '',
    keyPrefix: 'paragraph',
  },
  {
    type: 'divider',
    label: 'Divider',
    shortLabel: 'Divider',
    description: 'Subtle horizontal section line',
    category: 'Layout',
    keywords: ['line', 'hr', 'separator', 'rule', 'break'],
    canBeRepeaterChild: false,
    supportsRequired: false,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: '',
    keyPrefix: 'divider',
  },

  // Logic & Script
  {
    type: 'repeater',
    label: 'Repeater',
    shortLabel: 'Repeater',
    description: 'Repeatable group of nested fields',
    category: 'Logic & Script',
    keywords: ['array', 'list', 'group', 'rows', 'items', 'nested', 'repeat'],
    canBeRepeaterChild: false,
    supportsRequired: true,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: 'Items',
    keyPrefix: 'items',
  },
  {
    type: 'computed',
    label: 'Computed',
    shortLabel: 'Computed',
    description: 'Live read-only value from JS expression',
    category: 'Logic & Script',
    keywords: ['formula', 'calc', 'expression', 'fx', 'derived', 'total', 'math'],
    canBeRepeaterChild: false,
    supportsRequired: false,
    supportsPlaceholder: true,
    supportsDefaultValue: false,
    defaultLabel: 'Total',
    defaultPlaceholder: '',
    keyPrefix: 'computed',
  },
  {
    type: 'hidden',
    label: 'Hidden field',
    shortLabel: 'Hidden',
    description: 'Invisible value bound to URL params or scripts',
    category: 'Logic & Script',
    keywords: ['utm', 'param', 'query', 'prefill', 'secret', 'meta', 'invisible'],
    canBeRepeaterChild: false,
    supportsRequired: false,
    supportsPlaceholder: false,
    supportsDefaultValue: true,
    defaultLabel: 'Hidden field',
    keyPrefix: 'utm_source',
  },
];

export const REPEATER_CHILD_TYPES: BlockType[] = [
  'text',
  'textarea',
  'number',
  'email',
  'select',
  'checkbox',
  'date',
  'rating',
];

export function getCatalogItem(type: BlockType): BlockCatalogItem {
  return (
    BLOCK_CATALOG.find((item) => item.type === type) ?? BLOCK_CATALOG[0]
  );
}

export function filterBlockCatalog(
  query: string,
  allowedTypes?: BlockType[]
): BlockCatalogItem[] {
  const base = allowedTypes
    ? BLOCK_CATALOG.filter((item) => allowedTypes.includes(item.type))
    : BLOCK_CATALOG;

  const q = query.trim().toLowerCase();
  if (!q) return base;

  return base.filter((item) => {
    if (item.type.toLowerCase().includes(q)) return true;
    if (item.label.toLowerCase().includes(q)) return true;
    if (item.description.toLowerCase().includes(q)) return true;
    return item.keywords.some((kw) => kw.includes(q));
  });
}

let idCounter = 0;

export function generateBlockId(prefix = 'blk'): string {
  idCounter += 1;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${idCounter}`;
}

export function generateUniqueKey(
  prefix: string,
  existingBlocks: Block[],
  excludeBlockId?: string
): string {
  const taken = new Set(
    existingBlocks
      .filter((b) => b.id !== excludeBlockId)
      .map((b) => b.key)
  );
  if (!taken.has(prefix) && prefix === 'utm_source') {
    return prefix;
  }
  let index = 1;
  while (taken.has(`${prefix}_${index}`)) {
    index += 1;
  }
  return `${prefix}_${index}`;
}

export function createNewBlock(
  type: BlockType,
  existingBlocks: Block[],
  options?: { emptyLabel?: boolean }
): Block {
  const meta = getCatalogItem(type);
  const key = generateUniqueKey(meta.keyPrefix, existingBlocks);
  const id = generateBlockId('blk');

  const block: Block = {
    id,
    key,
    type,
    label: options?.emptyLabel ? '' : meta.defaultLabel,
  };

  if (meta.defaultPlaceholder !== undefined && meta.supportsPlaceholder) {
    block.placeholder = meta.defaultPlaceholder;
  }

  if (type === 'select') {
    block.options = ['Option 1', 'Option 2'];
  }

  if (type === 'computed') {
    block.expression = '0';
    block.placeholder = `{{ values.${key} ?? '' }}`;
  }

  if (type === 'hidden') {
    block.defaultValue = '';
  }

  if (type === 'repeater') {
    block.children = [
      {
        id: generateBlockId('child'),
        key: 'name',
        type: 'text',
        label: 'Name',
        placeholder: 'Enter name...',
        required: true,
      },
    ];
  }

  return block;
}

export function duplicateBlock(block: Block, existingBlocks: Block[]): Block {
  const baseKey = block.key
    ? `${block.key}_copy`
    : getCatalogItem(block.type).keyPrefix;
  const taken = new Set(existingBlocks.map((b) => b.key));

  let nextKey = baseKey;
  if (taken.has(nextKey)) {
    let suffix = 2;
    while (taken.has(`${baseKey}_${suffix}`)) {
      suffix += 1;
    }
    nextKey = `${baseKey}_${suffix}`;
  }

  const cloneOption = (opt: SelectOption): SelectOption =>
    typeof opt === 'string' ? opt : { label: opt.label, value: opt.value };

  return {
    ...block,
    id: generateBlockId('blk'),
    key: nextKey,
    options: block.options ? block.options.map(cloneOption) : undefined,
    children: block.children
      ? block.children.map((child) => ({
          ...child,
          id: generateBlockId('child'),
          options: child.options ? child.options.map(cloneOption) : undefined,
        }))
      : undefined,
  };
}
