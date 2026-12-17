import type { ActionCallLog, ScriptLogEntry } from '@/lib/types';

export type HookExecutionName =
  | 'prefill'
  | 'onLoad'
  | 'onChange'
  | 'onBeforeSubmit'
  | 'onSubmit';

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
  error?: string;
  blocked?: boolean;
  trigger?: string;
  revealedKeys?: string[];
  hiddenKeys?: string[];
  computedChanges?: ComputedChangeEntry[];
  overrideChanges?: string[];
  valuesSnapshot?: Record<string, unknown>;
}

export type ScriptLogRun = ScriptRunRecord;
