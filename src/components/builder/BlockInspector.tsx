'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { extractServerActionNames } from '@/lib/script-intellisense';
import { uploadBuilderAsset } from '@/lib/upload-client';
import {
  normalizeOptions,
  type Block,
  type BlockType,
  type CalloutTone,
  type SelectOption,
  type WorkspacePaymentKeyStatus,
  type WorkspaceRole,
} from '@/lib/types';
import { getCatalogItem } from './block-catalog';
import { BlockTypeIcon } from './SlashCommandMenu';

interface BlockInspectorProps {
  formId?: string;
  workspaceId?: string | null;
  userRole?: WorkspaceRole;
  formSecrets?: Record<string, string>;
  onUpdateFormSecret?: (key: string, value: string | null) => void;
  block: Block;
  parentBlock: Block | null;
  siblingKeys: string[];
  serverScript?: string;
  onChange: (updater: (prev: Block) => Block) => void;
  onDelete: () => void;
  onSelectParent?: () => void;
  onClose: () => void;
}

const ADORNMENT_TYPES = new Set<BlockType>([
  'text',
  'number',
  'email',
  'slider',
  'computed',
]);

const OPTIONS_TYPES = new Set<BlockType>([
  'select',
  'radio',
  'multiselect',
  'combobox',
]);

const ALLOW_OTHER_TYPES = new Set<BlockType>(['radio', 'multiselect']);

const RANGE_TYPES = new Set<BlockType>(['slider', 'scale', 'number']);

const CALLOUT_TONES: Array<{ value: CalloutTone; label: string; dot: string }> =
  [
    { value: 'neutral', label: 'Neutral', dot: 'bg-[#9B9A97]' },
    { value: 'info', label: 'Info', dot: 'bg-[#0070D7]' },
    { value: 'success', label: 'Success', dot: 'bg-[#0F766E]' },
    { value: 'warning', label: 'Warning', dot: 'bg-[#D97706]' },
    { value: 'danger', label: 'Danger', dot: 'bg-[#D44C47]' },
  ];

const CALLOUT_ICONS = ['💡', 'ℹ️', '✅', '⚠️', '🚨', '📌'];

function ToggleRow({
  label,
  description,
  checked,
  ariaLabel,
  onToggle,
}: {
  label: string;
  description: string;
  checked: boolean;
  ariaLabel: string;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 py-1">
      <div className="min-w-0">
        <div className="text-[12.5px] font-medium text-[#37352F]">{label}</div>
        <div className="text-[11px] text-[#9B9A97]">{description}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        onClick={onToggle}
        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
          checked ? 'bg-[#191919]' : 'bg-[#DFDFDE]'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-4.5' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

export function BlockInspector({
  formId,
  workspaceId = null,
  userRole = 'admin',
  formSecrets,
  onUpdateFormSecret,
  block,
  parentBlock,
  siblingKeys,
  serverScript = '',
  onChange,
  onDelete,
  onSelectParent,
  onClose,
}: BlockInspectorProps) {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageUploadError, setImageUploadError] = useState<string | null>(null);

  // Payment key inline configuration state
  const [wsPaymentStatus, setWsPaymentStatus] =
    useState<WorkspacePaymentKeyStatus | null>(null);
  const [wsPaymentLoading, setWsPaymentLoading] = useState(false);
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [webhookInput, setWebhookInput] = useState('');
  const [showKeyPlain, setShowKeyPlain] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [keySuccess, setKeySuccess] = useState<string | null>(null);
  const [copiedStripeHook, setCopiedStripeHook] = useState(false);

  const loadWsPaymentStatus = useCallback(async () => {
    if (!workspaceId) return;
    setWsPaymentLoading(true);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/payments`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as WorkspacePaymentKeyStatus;
        setWsPaymentStatus(data);
      }
    } catch {
      // Non-fatal: inspector still lets users configure form overrides
    } finally {
      setWsPaymentLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (block.type === 'payment' && workspaceId) {
      void loadWsPaymentStatus();
    }
  }, [block.type, workspaceId, loadWsPaymentStatus]);

  const paymentProvider = block.paymentProvider === 'stripe' ? 'stripe' : 'mollie';
  const canManagePaymentKeys =
    wsPaymentStatus?.canManage ?? (userRole === 'admin' || userRole === 'developer');
  const formOverrideConfigured =
    paymentProvider === 'stripe'
      ? Boolean(formSecrets?.STRIPE_SECRET_KEY?.trim())
      : Boolean(formSecrets?.MOLLIE_API_KEY?.trim());
  const workspaceKeyConfigured =
    paymentProvider === 'stripe'
      ? Boolean(wsPaymentStatus?.stripe.configured)
      : Boolean(wsPaymentStatus?.mollie.configured);
  const envFallbackConfigured =
    paymentProvider === 'stripe'
      ? Boolean(wsPaymentStatus?.envFallback.stripe)
      : Boolean(wsPaymentStatus?.envFallback.mollie);
  const paymentKeyConnected =
    formOverrideConfigured || workspaceKeyConfigured || envFallbackConfigured;
  const paymentKeySourceLabel = formOverrideConfigured
    ? 'Form override'
    : workspaceKeyConfigured
      ? wsPaymentStatus?.[paymentProvider].mode === 'live'
        ? 'Workspace · Live'
        : wsPaymentStatus?.[paymentProvider].mode === 'test'
          ? 'Workspace · Test'
          : 'Workspace'
      : envFallbackConfigured
        ? 'Server env'
        : 'Not connected';

  const handleSaveKeyToWorkspace = async () => {
    if (!workspaceId || savingKey) return;
    const trimmedKey = keyInput.trim();
    const trimmedHook = webhookInput.trim();
    if (!trimmedKey && !(paymentProvider === 'stripe' && trimmedHook)) return;

    setSavingKey(true);
    setKeyError(null);
    setKeySuccess(null);
    try {
      const payload =
        paymentProvider === 'stripe'
          ? {
              ...(trimmedKey ? { stripeSecretKey: trimmedKey } : {}),
              ...(trimmedHook ? { stripeWebhookSecret: trimmedHook } : {}),
            }
          : { mollieApiKey: trimmedKey };

      const res = await fetch(`/api/workspaces/${workspaceId}/payments`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<
        WorkspacePaymentKeyStatus & { error: string }
      >;
      if (!res.ok) {
        setKeyError(data.error || `Failed to save key (HTTP ${res.status})`);
        return;
      }
      setWsPaymentStatus(data as WorkspacePaymentKeyStatus);
      setKeyInput('');
      setWebhookInput('');
      setShowKeyForm(false);
      setKeySuccess('Saved to workspace (encrypted).');
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setSavingKey(false);
    }
  };

  const handleSaveKeyToForm = () => {
    if (!onUpdateFormSecret) return;
    const trimmedKey = keyInput.trim();
    const trimmedHook = webhookInput.trim();
    if (!trimmedKey && !(paymentProvider === 'stripe' && trimmedHook)) return;

    if (paymentProvider === 'stripe') {
      if (trimmedKey) onUpdateFormSecret('STRIPE_SECRET_KEY', trimmedKey);
      if (trimmedHook) onUpdateFormSecret('STRIPE_WEBHOOK_SECRET', trimmedHook);
    } else {
      onUpdateFormSecret('MOLLIE_API_KEY', trimmedKey);
    }
    setKeyInput('');
    setWebhookInput('');
    setShowKeyForm(false);
    setKeyError(null);
    setKeySuccess('Added to form secrets. Click Save in the top bar.');
  };
  const meta = getCatalogItem(block.type);
  const isDuplicateKey =
    block.key.trim().length > 0 && siblingKeys.includes(block.key.trim());
  const normalizedOpts = normalizeOptions(block.options);
  const isRepeaterChild = parentBlock?.type === 'repeater';
  const isSectionChild = parentBlock?.type === 'section';

  const detectedActions = useMemo(
    () =>
      block.type === 'combobox' ? extractServerActionNames(serverScript) : [],
    [block.type, serverScript]
  );

  const handleUpdateOption = (idx: number, nextText: string) => {
    onChange((prev) => {
      const current = [...(prev.options ?? [])];
      const existing = current[idx];
      if (typeof existing === 'object' && existing !== null) {
        current[idx] = { label: nextText, value: nextText };
      } else {
        current[idx] = nextText;
      }
      return { ...prev, options: current };
    });
  };

  const handleAddOption = () => {
    onChange((prev) => {
      const current: SelectOption[] = [...(prev.options ?? [])];
      current.push(`Option ${current.length + 1}`);
      return { ...prev, options: current };
    });
  };

  const handleRemoveOption = (idx: number) => {
    onChange((prev) => {
      const current = [...(prev.options ?? [])];
      current.splice(idx, 1);
      return { ...prev, options: current };
    });
  };

  const parseOptionalNumber = (raw: string): number | undefined => {
    if (raw.trim() === '') return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
  };

  const labelFieldTitle =
    block.type === 'page_break'
      ? 'Step label'
      : block.type === 'image'
        ? 'Caption / alt text'
        : block.type === 'markdown'
          ? 'Markdown content'
          : block.type === 'callout'
            ? 'Callout text'
            : 'Label';

  return (
    <aside
      aria-label="Block settings"
      className="flex h-full w-full flex-col bg-[#FBFBFB]"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#EBEBEA] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[#EBEBEA] bg-white text-[#787774]">
            <BlockTypeIcon type={block.type} className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium text-[#37352F]">
              {meta.label}
            </div>
            <div className="font-mono text-[10px] text-[#9B9A97]">
              {isRepeaterChild
                ? 'repeater child'
                : isSectionChild
                  ? 'section child'
                  : block.type}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close settings"
          aria-label="Close block settings"
          className="rounded-md p-1 text-[#9B9A97] transition-colors hover:bg-[#EBEBEA]/60 hover:text-[#37352F]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Parent breadcrumb if editing repeater or section child */}
      {parentBlock && onSelectParent && (
        <div className="border-b border-[#EBEBEA] px-4 py-2">
          <button
            type="button"
            onClick={onSelectParent}
            className="inline-flex items-center gap-1.5 text-[12px] text-[#787774] transition-colors hover:text-[#37352F]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to{' '}
            <span className="max-w-[160px] truncate font-mono text-[11px] text-[#37352F]">
              {parentBlock.label || parentBlock.key}
            </span>
          </button>
        </div>
      )}

      {/* Body fields */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {/* Variable Key */}
        <div>
          <label
            htmlFor="inspector-key"
            className="block text-[12px] font-medium text-[#37352F]"
          >
            Key
          </label>
          <input
            id="inspector-key"
            type="text"
            value={block.key}
            onChange={(e) =>
              onChange((prev) => ({ ...prev, key: e.target.value }))
            }
            placeholder="e.g. quantity"
            className={`mt-1 h-8 w-full rounded-md border bg-white px-2.5 font-mono text-[12px] text-[#37352F] focus:outline-none ${
              isDuplicateKey
                ? 'border-[#D44C47] focus:border-[#D44C47]'
                : 'border-[#DFDFDE] focus:border-[#37352F]'
            }`}
          />
          {isDuplicateKey ? (
            <p className="mt-1 flex items-center gap-1 text-[11px] text-[#D44C47]">
              <AlertCircle className="h-3 w-3 shrink-0" />
              Duplicate key in this scope
            </p>
          ) : (
            <p className="mt-1 text-[11px] text-[#9B9A97]">
              {isRepeaterChild && parentBlock
                ? `values.${parentBlock.key}[i].${block.key || 'key'}`
                : `values.${block.key || 'key'}`}
            </p>
          )}
        </div>

        {/* Label / Text Content */}
        {block.type !== 'divider' && (
          <div>
            <label
              htmlFor="inspector-label"
              className="block text-[12px] font-medium text-[#37352F]"
            >
              {labelFieldTitle}
            </label>
            {block.type === 'paragraph' ||
            block.type === 'callout' ||
            block.type === 'markdown' ? (
              <textarea
                id="inspector-label"
                rows={block.type === 'markdown' ? 5 : 3}
                value={block.label}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, label: e.target.value }))
                }
                placeholder={
                  block.type === 'markdown'
                    ? '### Heading\n\nWrite Markdown...'
                    : block.type === 'callout'
                      ? 'Callout message or {{ values.key }}...'
                      : 'Paragraph text...'
                }
                className={`mt-1 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 py-1.5 text-[12.5px] leading-relaxed text-[#37352F] focus:border-[#37352F] focus:outline-none ${
                  block.type === 'markdown' ? 'font-mono text-[11.5px]' : ''
                }`}
              />
            ) : (
              <input
                id="inspector-label"
                type="text"
                value={block.label}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, label: e.target.value }))
                }
                placeholder="Field label"
                className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 text-[12.5px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
              />
            )}
          </div>
        )}

        {/* Placeholder / Display Format */}
        {meta.supportsPlaceholder && (
          <div>
            <label
              htmlFor="inspector-placeholder"
              className="block text-[12px] font-medium text-[#37352F]"
            >
              {block.type === 'computed' ? 'Display format' : 'Placeholder'}
            </label>
            <input
              id="inspector-placeholder"
              type="text"
              value={block.placeholder ?? ''}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  placeholder: e.target.value || undefined,
                }))
              }
              placeholder={
                block.type === 'computed'
                  ? `€{{ values.${block.key || 'total'} || '0.00' }}`
                  : meta.defaultPlaceholder ?? 'Placeholder...'
              }
              className={`mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 text-[12.5px] text-[#37352F] focus:border-[#37352F] focus:outline-none ${
                block.type === 'computed' ? 'font-mono text-[12px]' : ''
              }`}
            />
          </div>
        )}

        {/* Prefix & Suffix Adornments */}
        {ADORNMENT_TYPES.has(block.type) && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="inspector-prefix"
                className="block text-[12px] font-medium text-[#37352F]"
              >
                Prefix
              </label>
              <input
                id="inspector-prefix"
                type="text"
                maxLength={32}
                value={block.prefix ?? ''}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    prefix: e.target.value || undefined,
                  }))
                }
                placeholder="e.g. $"
                className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 text-[12.5px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="inspector-suffix"
                className="block text-[12px] font-medium text-[#37352F]"
              >
                Suffix
              </label>
              <input
                id="inspector-suffix"
                type="text"
                maxLength={32}
                value={block.suffix ?? ''}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    suffix: e.target.value || undefined,
                  }))
                }
                placeholder="e.g. USD"
                className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 text-[12.5px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Combobox: Server Action & Debounce */}
        {block.type === 'combobox' && (
          <div className="space-y-3 rounded-md border border-[#EBEBEA] bg-white p-2.5">
            <div>
              <label
                htmlFor="inspector-action-name"
                className="block text-[12px] font-medium text-[#37352F]"
              >
                Server action
              </label>
              {detectedActions.length > 0 && (
                <select
                  aria-label="Select detected server action"
                  value={
                    detectedActions.includes(block.actionName ?? '')
                      ? block.actionName ?? ''
                      : ''
                  }
                  onChange={(e) => {
                    const chosen = e.target.value;
                    if (chosen) {
                      onChange((prev) => ({ ...prev, actionName: chosen }));
                    }
                  }}
                  className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2 font-mono text-[12px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
                >
                  <option value="">Pick from onSubmit.js actions...</option>
                  {detectedActions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              )}
              <input
                id="inspector-action-name"
                type="text"
                maxLength={120}
                value={block.actionName ?? ''}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    actionName: e.target.value || undefined,
                  }))
                }
                placeholder="e.g. searchCompanies"
                className="mt-1.5 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 font-mono text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-[#9B9A97]">
                {detectedActions.length > 0
                  ? `${detectedActions.length} action${detectedActions.length === 1 ? '' : 's'} detected in onSubmit.js`
                  : 'Define const actions = { name(params) {} } in onSubmit.js'}
              </p>
            </div>

            <div>
              <label
                htmlFor="inspector-debounce-ms"
                className="block text-[12px] font-medium text-[#37352F]"
              >
                Debounce (ms)
              </label>
              <input
                id="inspector-debounce-ms"
                type="number"
                min={0}
                max={10000}
                step={50}
                value={block.debounceMs ?? ''}
                onChange={(e) => {
                  const val = parseOptionalNumber(e.target.value);
                  onChange((prev) => ({
                    ...prev,
                    debounceMs:
                      val !== undefined
                        ? Math.max(0, Math.min(10000, Math.round(val)))
                        : undefined,
                  }));
                }}
                placeholder="300"
                className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 font-mono text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Callout Tone & Icon */}
        {block.type === 'callout' && (
          <div className="space-y-3">
            <div>
              <label className="block text-[12px] font-medium text-[#37352F]">
                Tone
              </label>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                {CALLOUT_TONES.map((tone) => {
                  const isActive = (block.calloutTone ?? 'info') === tone.value;
                  return (
                    <button
                      key={tone.value}
                      type="button"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          calloutTone: tone.value,
                        }))
                      }
                      className={`flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-[12px] transition-colors ${
                        isActive
                          ? 'border-[#191919] bg-white font-medium text-[#37352F]'
                          : 'border-[#EBEBEA] bg-white text-[#787774] hover:border-[#DFDFDE] hover:text-[#37352F]'
                      }`}
                    >
                      <span className={`h-2 w-2 rounded-full ${tone.dot}`} />
                      <span>{tone.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="inspector-callout-icon"
                className="block text-[12px] font-medium text-[#37352F]"
              >
                Icon
              </label>
              <div className="mt-1 flex items-center gap-1.5">
                <input
                  id="inspector-callout-icon"
                  type="text"
                  maxLength={32}
                  value={block.calloutIcon ?? ''}
                  onChange={(e) =>
                    onChange((prev) => ({
                      ...prev,
                      calloutIcon: e.target.value || undefined,
                    }))
                  }
                  placeholder="💡"
                  className="h-8 w-16 rounded-md border border-[#DFDFDE] bg-white px-2 text-center text-[14px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
                />
                <div className="flex flex-1 items-center gap-0.5">
                  {CALLOUT_ICONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() =>
                        onChange((prev) => ({ ...prev, calloutIcon: emoji }))
                      }
                      className="flex h-7 w-7 items-center justify-center rounded hover:bg-[#EBEBEA]/60"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Min / Max / Step (slider, scale, number) */}
        {RANGE_TYPES.has(block.type) && (
          <div className="space-y-3">
            <div
              className={`grid gap-2 ${
                block.type === 'scale' ? 'grid-cols-2' : 'grid-cols-3'
              }`}
            >
              <div>
                <label
                  htmlFor="inspector-min"
                  className="block text-[12px] font-medium text-[#37352F]"
                >
                  Min
                </label>
                <input
                  id="inspector-min"
                  type="number"
                  value={block.min ?? ''}
                  onChange={(e) =>
                    onChange((prev) => ({
                      ...prev,
                      min: parseOptionalNumber(e.target.value),
                    }))
                  }
                  placeholder={block.type === 'number' ? '—' : '0'}
                  className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2 font-mono text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="inspector-max"
                  className="block text-[12px] font-medium text-[#37352F]"
                >
                  Max
                </label>
                <input
                  id="inspector-max"
                  type="number"
                  value={block.max ?? ''}
                  onChange={(e) =>
                    onChange((prev) => ({
                      ...prev,
                      max: parseOptionalNumber(e.target.value),
                    }))
                  }
                  placeholder={
                    block.type === 'scale'
                      ? '10'
                      : block.type === 'slider'
                        ? '100'
                        : '—'
                  }
                  className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2 font-mono text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
                />
              </div>
              {block.type !== 'scale' && (
                <div>
                  <label
                    htmlFor="inspector-step"
                    className="block text-[12px] font-medium text-[#37352F]"
                  >
                    Step
                  </label>
                  <input
                    id="inspector-step"
                    type="number"
                    min={0}
                    step="any"
                    value={block.step ?? ''}
                    onChange={(e) => {
                      const val = parseOptionalNumber(e.target.value);
                      onChange((prev) => ({
                        ...prev,
                        step: val !== undefined && val > 0 ? val : undefined,
                      }));
                    }}
                    placeholder={block.type === 'slider' ? '5' : '1'}
                    className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2 font-mono text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
                  />
                </div>
              )}
            </div>

            {(block.type === 'scale' || block.type === 'slider') && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="inspector-min-label"
                    className="block text-[12px] font-medium text-[#37352F]"
                  >
                    Min label
                  </label>
                  <input
                    id="inspector-min-label"
                    type="text"
                    maxLength={80}
                    value={block.minLabel ?? ''}
                    onChange={(e) =>
                      onChange((prev) => ({
                        ...prev,
                        minLabel: e.target.value || undefined,
                      }))
                    }
                    placeholder="Not likely"
                    className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2 text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="inspector-max-label"
                    className="block text-[12px] font-medium text-[#37352F]"
                  >
                    Max label
                  </label>
                  <input
                    id="inspector-max-label"
                    type="text"
                    maxLength={80}
                    value={block.maxLabel ?? ''}
                    onChange={(e) =>
                      onChange((prev) => ({
                        ...prev,
                        maxLabel: e.target.value || undefined,
                      }))
                    }
                    placeholder="Very likely"
                    className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2 text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* File Upload constraints */}
        {block.type === 'file' && (
          <div className="space-y-3">
            <div>
              <label
                htmlFor="inspector-accept"
                className="block text-[12px] font-medium text-[#37352F]"
              >
                Accepted file types
              </label>
              <input
                id="inspector-accept"
                type="text"
                maxLength={255}
                value={block.accept ?? ''}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    accept: e.target.value || undefined,
                  }))
                }
                placeholder=".pdf,image/*,.docx"
                className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 font-mono text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="inspector-max-size"
                className="block text-[12px] font-medium text-[#37352F]"
              >
                Max file size (MB)
              </label>
              <input
                id="inspector-max-size"
                type="number"
                min={0.1}
                max={100}
                step={0.5}
                value={block.maxFileSizeMb ?? ''}
                onChange={(e) => {
                  const val = parseOptionalNumber(e.target.value);
                  onChange((prev) => ({
                    ...prev,
                    maxFileSizeMb:
                      val !== undefined && val > 0
                        ? Math.min(100, val)
                        : undefined,
                  }));
                }}
                placeholder="5"
                className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 font-mono text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Image / Embed Media URL & Height */}
        {(block.type === 'image' || block.type === 'embed') && (
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="inspector-media-url"
                  className="block text-[12px] font-medium text-[#37352F]"
                >
                  {block.type === 'image' ? 'Image URL' : 'Embed URL'}
                </label>
                {block.type === 'image' && formId && (
                  <>
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file || uploadingImage) return;
                        setUploadingImage(true);
                        setImageUploadError(null);
                        try {
                          const { publicUrl } = await uploadBuilderAsset(
                            formId,
                            'image',
                            file
                          );
                          onChange((prev) => ({
                            ...prev,
                            mediaUrl: publicUrl,
                          }));
                        } catch (err) {
                          setImageUploadError(
                            err instanceof Error
                              ? err.message
                              : 'Image upload failed'
                          );
                        } finally {
                          setUploadingImage(false);
                          if (imageInputRef.current) {
                            imageInputRef.current.value = '';
                          }
                        }
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={() => imageInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#787774] transition-colors hover:bg-[#EFEFEE] hover:text-[#37352F] disabled:opacity-50"
                    >
                      {uploadingImage ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Upload className="h-3 w-3" />
                      )}
                      <span>{uploadingImage ? 'Uploading…' : 'Upload'}</span>
                    </button>
                  </>
                )}
              </div>
              <input
                id="inspector-media-url"
                type="text"
                value={block.mediaUrl ?? ''}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    mediaUrl: e.target.value || undefined,
                  }))
                }
                placeholder={
                  block.type === 'image'
                    ? 'https://images.unsplash.com/...'
                    : 'https://www.youtube.com/embed/...'
                }
                className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 font-mono text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
              />
              {imageUploadError && (
                <p className="mt-1 text-[11px] text-[#D44C47]">
                  {imageUploadError}
                </p>
              )}
            </div>

            {block.type === 'embed' && (
              <div>
                <label
                  htmlFor="inspector-embed-height"
                  className="block text-[12px] font-medium text-[#37352F]"
                >
                  Embed height (px)
                </label>
                <input
                  id="inspector-embed-height"
                  type="number"
                  min={80}
                  max={2000}
                  step={20}
                  value={block.embedHeight ?? ''}
                  onChange={(e) => {
                    const val = parseOptionalNumber(e.target.value);
                    onChange((prev) => ({
                      ...prev,
                      embedHeight:
                        val !== undefined
                          ? Math.max(80, Math.min(2000, Math.round(val)))
                          : undefined,
                    }));
                  }}
                  placeholder="360"
                  className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 font-mono text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
                />
              </div>
            )}
          </div>
        )}

        {/* Section Collapsible settings */}
        {block.type === 'section' && (
          <div className="space-y-1">
            <ToggleRow
              label="Collapsible"
              description="Allow respondents to toggle this section"
              checked={Boolean(block.collapsible)}
              ariaLabel="Collapsible section"
              onToggle={() =>
                onChange((prev) => ({
                  ...prev,
                  collapsible: !prev.collapsible,
                  defaultCollapsed: !prev.collapsible
                    ? prev.defaultCollapsed
                    : false,
                }))
              }
            />
            {block.collapsible && (
              <ToggleRow
                label="Collapsed by default"
                description="Start closed until opened"
                checked={Boolean(block.defaultCollapsed)}
                ariaLabel="Section collapsed by default"
                onToggle={() =>
                  onChange((prev) => ({
                    ...prev,
                    defaultCollapsed: !prev.defaultCollapsed,
                  }))
                }
              />
            )}
          </div>
        )}

        {/* Default Value (hidden & inputs) */}
        {meta.supportsDefaultValue && (
          <div>
            <label
              htmlFor="inspector-default-value"
              className="block text-[12px] font-medium text-[#37352F]"
            >
              Default value
            </label>
            <input
              id="inspector-default-value"
              type="text"
              value={block.defaultValue ?? ''}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  defaultValue: e.target.value || undefined,
                }))
              }
              placeholder={
                block.type === 'hidden'
                  ? 'e.g. direct (or pass ?utm_source=...)'
                  : block.type === 'checkbox'
                    ? 'true or false'
                    : block.type === 'rating'
                      ? '1 - 5'
                      : 'Optional initial value'
              }
              className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 text-[12.5px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
            />
            {!isRepeaterChild && (
              <p className="mt-1 text-[11px] text-[#9B9A97]">
                URL param{' '}
                <code className="text-[#787774]">
                  ?{block.key || 'key'}=...
                </code>{' '}
                overrides this automatically.
              </p>
            )}
          </div>
        )}

        {/* Required toggle */}
        {meta.supportsRequired && (
          <ToggleRow
            label="Required"
            description="Respondent must answer"
            checked={Boolean(block.required)}
            ariaLabel="Required field"
            onToggle={() =>
              onChange((prev) => ({
                ...prev,
                required: !prev.required,
              }))
            }
          />
        )}

        {/* Allow "Other" toggle (radio, multiselect) */}
        {ALLOW_OTHER_TYPES.has(block.type) && (
          <ToggleRow
            label='Allow "Other" option'
            description="Let respondent enter a custom value"
            checked={Boolean(block.allowOther)}
            ariaLabel="Allow Other option"
            onToggle={() =>
              onChange((prev) => ({
                ...prev,
                allowOther: !prev.allowOther,
              }))
            }
          />
        )}

        {/* Options list (select, radio, multiselect, combobox) */}
        {OPTIONS_TYPES.has(block.type) && (
          <div>
            <div className="flex items-center justify-between">
              <label className="text-[12px] font-medium text-[#37352F]">
                {block.type === 'combobox' ? 'Static options' : 'Options'}
              </label>
              <button
                type="button"
                onClick={handleAddOption}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#787774] transition-colors hover:bg-[#EBEBEA]/60 hover:text-[#37352F]"
              >
                <Plus className="h-3 w-3" />
                Add
              </button>
            </div>

            <div className="mt-1.5 space-y-1.5">
              {normalizedOpts.length === 0 ? (
                <div className="rounded-md border border-dashed border-[#DFDFDE] px-3 py-2.5 text-center text-[11px] text-[#9B9A97]">
                  {block.type === 'combobox'
                    ? 'Populated dynamically by server action'
                    : 'No options yet'}
                </div>
              ) : (
                normalizedOpts.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-1">
                    <input
                      type="text"
                      value={opt.label}
                      onChange={(e) => handleUpdateOption(idx, e.target.value)}
                      placeholder={`Option ${idx + 1}`}
                      aria-label={`Option ${idx + 1}`}
                      className="h-7 flex-1 rounded-md border border-[#DFDFDE] bg-white px-2 text-[12px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveOption(idx)}
                      title="Remove option"
                      aria-label={`Remove option ${idx + 1}`}
                      className="rounded p-1 text-[#9B9A97] transition-colors hover:bg-[#FDF2F2] hover:text-[#D44C47]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Payment Block Configuration */}
        {block.type === 'payment' && (
          <div className="space-y-3 rounded-lg border border-[#EBE9E4] bg-[#FAF9F7] p-3">
            <div className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#6F6D66]">
              Checkout Settings
            </div>
            <div>
              <label
                htmlFor="inspector-payment-provider"
                className="block text-[12px] font-medium text-[#37352F]"
              >
                Provider
              </label>
              <select
                id="inspector-payment-provider"
                value={block.paymentProvider ?? 'mollie'}
                onChange={(e) => {
                  const nextProvider =
                    e.target.value === 'stripe' ? 'stripe' : 'mollie';
                  setKeyError(null);
                  setKeySuccess(null);
                  setKeyInput('');
                  setWebhookInput('');
                  onChange((prev) => ({
                    ...prev,
                    paymentProvider: nextProvider,
                  }));
                }}
                className="mt-1 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 py-1.5 text-[12.5px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
              >
                <option value="mollie">Mollie (iDEAL, Bancontact, SEPA, Card)</option>
                <option value="stripe">Stripe Checkout</option>
              </select>
            </div>

            {/* Inline Payment API Key Setup */}
            <div className="space-y-2 rounded-md border border-[#E5E3DC] bg-white p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#37352F]">
                  <KeyRound className="h-3 w-3 text-[#787774]" />
                  {paymentProvider === 'stripe' ? 'Stripe API key' : 'Mollie API key'}
                </span>
                {wsPaymentLoading ? (
                  <Loader2 className="h-3 w-3 animate-spin text-[#9B9A97]" />
                ) : (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      paymentKeyConnected
                        ? 'bg-[#EDF7F3] text-[#0F766E]'
                        : 'bg-[#FEF3C7] text-[#92400E]'
                    }`}
                  >
                    {paymentKeySourceLabel}
                  </span>
                )}
              </div>

              {keyError && (
                <p className="text-[11px] text-[#D44C47]">{keyError}</p>
              )}
              {keySuccess && (
                <p className="text-[11px] text-[#0F766E]">{keySuccess}</p>
              )}

              {paymentKeyConnected && !showKeyForm && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#787774]">
                  <span className="truncate font-mono">
                    {formOverrideConfigured
                      ? 'Form secret set'
                      : workspaceKeyConfigured
                        ? wsPaymentStatus?.[paymentProvider].hint || 'Configured'
                        : 'Using server env'}
                  </span>
                  {canManagePaymentKeys && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowKeyForm(true);
                        setKeySuccess(null);
                      }}
                      className="shrink-0 cursor-pointer font-medium text-[#37352F] underline underline-offset-2 hover:text-[#191919]"
                    >
                      Change key
                    </button>
                  )}
                </div>
              )}

              {canManagePaymentKeys && (!paymentKeyConnected || showKeyForm) && (
                <div className="space-y-2">
                  <div className="relative">
                    <input
                      type={showKeyPlain ? 'text' : 'password'}
                      autoComplete="off"
                      value={keyInput}
                      onChange={(e) => setKeyInput(e.target.value)}
                      placeholder={
                        paymentProvider === 'stripe'
                          ? 'sk_live_... or sk_test_...'
                          : 'live_... or test_...'
                      }
                      className="w-full rounded border border-[#DFDFDE] bg-white py-1.5 pl-2.5 pr-8 font-mono text-[11.5px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKeyPlain((prev) => !prev)}
                      aria-label={showKeyPlain ? 'Hide key' : 'Show key'}
                      className="absolute inset-y-0 right-0 flex w-7 cursor-pointer items-center justify-center text-[#9B9A97] hover:text-[#37352F]"
                    >
                      {showKeyPlain ? (
                        <EyeOff className="h-3 w-3" />
                      ) : (
                        <Eye className="h-3 w-3" />
                      )}
                    </button>
                  </div>

                  {paymentProvider === 'stripe' && (
                    <>
                      <input
                        type={showKeyPlain ? 'text' : 'password'}
                        autoComplete="off"
                        value={webhookInput}
                        onChange={(e) => setWebhookInput(e.target.value)}
                        placeholder="whsec_... (optional webhook secret)"
                        className="w-full rounded border border-[#DFDFDE] bg-white px-2.5 py-1.5 font-mono text-[11.5px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const hookUrl = `${
                            typeof window !== 'undefined'
                              ? window.location.origin
                              : 'https://pergunta.eu'
                          }/api/payments/webhook/stripe`;
                          try {
                            await navigator.clipboard.writeText(hookUrl);
                            setCopiedStripeHook(true);
                            setTimeout(() => setCopiedStripeHook(false), 1500);
                          } catch {
                            // ignore
                          }
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 text-[10.5px] text-[#787774] hover:text-[#37352F]"
                      >
                        {copiedStripeHook ? (
                          <>
                            <Check className="h-3 w-3 text-[#0F766E]" />
                            Webhook URL copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy Stripe webhook URL
                          </>
                        )}
                      </button>
                    </>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5">
                    {workspaceId && (
                      <button
                        type="button"
                        onClick={handleSaveKeyToWorkspace}
                        disabled={
                          savingKey ||
                          (!keyInput.trim() &&
                            !(paymentProvider === 'stripe' && webhookInput.trim()))
                        }
                        className="inline-flex cursor-pointer items-center gap-1 rounded bg-[#191919] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#2F2F2F] disabled:opacity-50"
                      >
                        {savingKey && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        Save to Workspace
                      </button>
                    )}
                    {onUpdateFormSecret && (
                      <button
                        type="button"
                        onClick={handleSaveKeyToForm}
                        disabled={
                          !keyInput.trim() &&
                          !(paymentProvider === 'stripe' && webhookInput.trim())
                        }
                        className="cursor-pointer rounded border border-[#DFDFDE] bg-white px-2 py-1 text-[11px] font-medium text-[#37352F] hover:bg-[#F5F5F4] disabled:opacity-50"
                      >
                        This form only
                      </button>
                    )}
                    {showKeyForm && paymentKeyConnected && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowKeyForm(false);
                          setKeyInput('');
                          setWebhookInput('');
                        }}
                        className="cursor-pointer px-1 text-[11px] text-[#787774] hover:text-[#37352F]"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              )}

              {!canManagePaymentKeys && !paymentKeyConnected && (
                <p className="text-[11px] text-[#787774]">
                  Ask a workspace Admin or Developer to connect a{' '}
                  {paymentProvider === 'stripe' ? 'Stripe' : 'Mollie'} key.
                </p>
              )}

              <Link
                href="/dashboard?view=payments"
                className="inline-flex items-center gap-1 text-[11px] text-[#787774] hover:text-[#37352F]"
              >
                <span>Manage in Dashboard → Payments</span>
                <ExternalLink className="h-2.5 w-2.5" />
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="inspector-payment-currency"
                  className="block text-[12px] font-medium text-[#37352F]"
                >
                  Currency
                </label>
                <select
                  id="inspector-payment-currency"
                  value={(block.currency ?? 'EUR').toUpperCase()}
                  onChange={(e) =>
                    onChange((prev) => ({
                      ...prev,
                      currency: e.target.value.toUpperCase(),
                    }))
                  }
                  className="mt-1 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 py-1.5 font-mono text-[12px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
                >
                  <option value="EUR">EUR</option>
                  <option value="USD">USD</option>
                  <option value="GBP">GBP</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="inspector-payment-reserve"
                  className="block text-[12px] font-medium text-[#37352F]"
                >
                  KV Reserve Key
                </label>
                <input
                  id="inspector-payment-reserve"
                  type="text"
                  value={block.reserveKvKey ?? ''}
                  onChange={(e) =>
                    onChange((prev) => ({
                      ...prev,
                      reserveKvKey: e.target.value || undefined,
                    }))
                  }
                  placeholder="seats_left"
                  className="mt-1 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 py-1.5 font-mono text-[12px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
                />
              </div>
              <div className="col-span-2">
                <label
                  htmlFor="inspector-payment-reserve-qty"
                  className="block text-[12px] font-medium text-[#37352F]"
                >
                  KV Reserve Quantity Field Key
                </label>
                <input
                  id="inspector-payment-reserve-qty"
                  type="text"
                  value={block.reserveQuantityKey ?? ''}
                  onChange={(e) =>
                    onChange((prev) => ({
                      ...prev,
                      reserveQuantityKey: e.target.value || undefined,
                    }))
                  }
                  placeholder="quantity (defaults to 1)"
                  className="mt-1 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 py-1.5 font-mono text-[12px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="inspector-payment-amount-expr"
                className="block text-[12px] font-medium text-[#37352F]"
              >
                Amount Expression (major units)
              </label>
              <input
                id="inspector-payment-amount-expr"
                type="text"
                value={block.amountExpression ?? ''}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    amountExpression: e.target.value || undefined,
                  }))
                }
                placeholder="(values.quantity || 1) * 25"
                className="mt-1 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 py-1.5 font-mono text-[12px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-[#787774]">
                Recomputed strictly on the server (or override via{' '}
                <code>onBeforePay()</code> in <code>server.js</code>).
              </p>
            </div>
            <div>
              <label
                htmlFor="inspector-payment-desc"
                className="block text-[12px] font-medium text-[#37352F]"
              >
                Checkout Description
              </label>
              <input
                id="inspector-payment-desc"
                type="text"
                value={block.paymentDescription ?? ''}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    paymentDescription: e.target.value || undefined,
                  }))
                }
                placeholder="Event ticket checkout"
                className="mt-1 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 py-1.5 text-[12.5px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Computed Expression */}
        {block.type === 'computed' && (
          <div>
            <label
              htmlFor="inspector-expression"
              className="block text-[12px] font-medium text-[#37352F]"
            >
              Expression
            </label>
            <textarea
              id="inspector-expression"
              rows={3}
              value={block.expression ?? ''}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  expression: e.target.value,
                }))
              }
              placeholder="(values.quantity || 0) * 25"
              className="mt-1 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 py-2 font-mono text-[12px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-[#9B9A97]">
              Evaluated reactively against <code>values</code>.
            </p>
          </div>
        )}

        {/* Conditional Visibility (visibleIf) */}
        <div>
          <label
            htmlFor="inspector-visible-if"
            className="block text-[12px] font-medium text-[#37352F]"
          >
            Conditional visibility
          </label>
          <input
            id="inspector-visible-if"
            type="text"
            value={block.visibleIf ?? ''}
            onChange={(e) =>
              onChange((prev) => ({
                ...prev,
                visibleIf: e.target.value || undefined,
              }))
            }
            placeholder="values.needInvoice === true"
            className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 font-mono text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
          />
          <p className="mt-1 text-[11px] text-[#9B9A97]">
            JS expression — shown when truthy.
          </p>
        </div>
      </div>

      {/* Footer Delete */}
      <div className="border-t border-[#EBEBEA] p-3">
        <button
          type="button"
          onClick={onDelete}
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[#EBEBEA] bg-white px-3 py-1.5 text-[12px] font-medium text-[#D44C47] transition-colors hover:border-[#F5C2C2] hover:bg-[#FDF2F2]"
        >
          <Trash2 className="h-3.5 w-3.5" />
          {parentBlock ? 'Remove child field' : 'Delete block'}
        </button>
      </div>
    </aside>
  );
}
