import type {
  ActionCallLog,
  KvChangeLog,
  OutboundRequestLog,
  ScriptLogEntry,
} from '@/lib/types';

export type HookExecutionName =
  | 'onBeforeLoad'
  | 'prefill'
  | 'onLoad'
  | 'onChange'
  | 'onDebouncedChange'
  | 'onBlur'
  | 'onStepChange'
  | 'onBeforeSubmit'
  | 'onSubmit'
  | 'repl';

export interface ComputedChangeEntry {
  key: string;
  value: unknown;
}

export interface ScriptRunRecord {
  id: string;
  hook: HookExecutionName;
  timestamp: number;
  durationMs: number;
  fieldKey?: string;
  logs: ScriptLogEntry[];
  actionCalls?: ActionCallLog[];
  outboundRequests?: OutboundRequestLog[];
  kvChanges?: KvChangeLog[];
  error?: string;
  blocked?: boolean;
  trigger?: string;
  revealedKeys?: string[];
  hiddenKeys?: string[];
  computedChanges?: ComputedChangeEntry[];
  overrideChanges?: string[];
  valuesSnapshot?: Record<string, unknown>;
  replExpression?: string;
  replResult?: unknown;
}

export type ScriptLogRun = ScriptRunRecord;
