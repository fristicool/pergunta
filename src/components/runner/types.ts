import type { ScriptLogEntry } from '@/lib/types';

export type HookExecutionName =
  | 'prefill'
  | 'onLoad'
  | 'onChange'
  | 'onBeforeSubmit'
  | 'onSubmit';

export interface ScriptRunRecord {
  id: string;
  hook: HookExecutionName;
  timestamp: number;
  durationMs: number;
  fieldKey?: string;
  logs: ScriptLogEntry[];
  error?: string;
  blocked?: boolean;
}
