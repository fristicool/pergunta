'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Check, ChevronDown, Loader2, Search, X } from 'lucide-react';
import type {
  Block,
  NormalizedSelectOption,
  ServerActionResult,
} from '@/lib/types';

interface AsyncComboboxProps {
  id: string;
  formId: string;
  block: Block;
  value: string;
  staticOptions: NormalizedSelectOption[];
  values: Record<string, unknown>;
  disabled?: boolean;
  hasError?: boolean;
  onChange: (value: string) => void;
  onBlur?: () => void;
}

function parseActionOptions(data: unknown): NormalizedSelectOption[] {
  let rawList: unknown[] | null = null;

  if (Array.isArray(data)) {
    rawList = data;
  } else if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>;
    if (Array.isArray(record.options)) {
      rawList = record.options;
    } else if (Array.isArray(record.items)) {
      rawList = record.items;
    } else if (Array.isArray(record.results)) {
      rawList = record.results;
    }
  }

  if (!rawList) return [];

  const out: NormalizedSelectOption[] = [];
  const seen = new Set<string>();

  for (const item of rawList) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        out.push({ label: trimmed, value: trimmed });
      }
      continue;
    }
    if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const rawValue =
        obj.value ?? obj.id ?? obj.code ?? obj.key ?? obj.label ?? obj.name;
      const rawLabel =
        obj.label ?? obj.name ?? obj.title ?? obj.value ?? obj.id;
      if (rawValue !== undefined && rawValue !== null) {
        const valStr = String(rawValue);
        const lblStr =
          rawLabel !== undefined && rawLabel !== null
            ? String(rawLabel)
            : valStr;
        if (!seen.has(valStr)) {
          seen.add(valStr);
          out.push({ label: lblStr, value: valStr });
        }
      }
    }
  }

  return out;
}

export function AsyncCombobox({
  id,
  formId,
  block,
  value,
  staticOptions,
  values,
  disabled = false,
  hasError = false,
  onChange,
  onBlur,
}: AsyncComboboxProps) {
  const actionName = block.actionName?.trim() || '';
  const debounceMs =
    typeof block.debounceMs === 'number' && Number.isFinite(block.debounceMs)
      ? Math.max(0, block.debounceMs)
      : 300;

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [remoteOptions, setRemoteOptions] = useState<NormalizedSelectOption[]>(
    []
  );
  const [labelCache, setLabelCache] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef<number>(0);
  const valuesRef = useRef(values);
  valuesRef.current = values;

  const selectedLabel = useMemo(() => {
    if (!value) return '';
    const fromStatic = staticOptions.find((opt) => opt.value === value);
    if (fromStatic) return fromStatic.label;
    const fromRemote = remoteOptions.find((opt) => opt.value === value);
    if (fromRemote) return fromRemote.label;
    if (labelCache[value]) return labelCache[value];
    return value;
  }, [labelCache, remoteOptions, staticOptions, value]);

  const displayedOptions = useMemo(() => {
    if (actionName) {
      return remoteOptions;
    }
    const q = query.trim().toLowerCase();
    if (!q || !isTyping) {
      return staticOptions;
    }
    return staticOptions.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q)
    );
  }, [actionName, isTyping, query, remoteOptions, staticOptions]);

  const cancelPendingFetch = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cancelPendingFetch();
    };
  }, [cancelPendingFetch]);

  const runRemoteSearch = useCallback(
    async (searchQuery: string) => {
      if (!actionName) return;
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++requestSeqRef.current;

      setIsLoading(true);
      setFetchError(null);

      try {
        const response = await fetch(`/api/forms/${formId}/action`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            action: actionName,
            params: { query: searchQuery },
            values: valuesRef.current,
          }),
        });

        const payload = (await response.json().catch(() => null)) as
          | { actionResult?: ServerActionResult; error?: string }
          | null;

        if (requestSeqRef.current !== seq) return;

        if (!response.ok || !payload?.actionResult?.ok) {
          const msg =
            payload?.actionResult?.error ||
            payload?.error ||
            `Search failed (HTTP ${response.status})`;
          setFetchError(msg);
          setRemoteOptions([]);
          setHighlightedIndex(0);
          return;
        }

        const parsed = parseActionOptions(payload.actionResult.data);
        setRemoteOptions(parsed);
        setHighlightedIndex(0);
        if (parsed.length > 0) {
          setLabelCache((prev) => {
            const next = { ...prev };
            for (const opt of parsed) {
              next[opt.value] = opt.label;
            }
            return next;
          });
        }
      } catch (err) {
        if (controller.signal.aborted || requestSeqRef.current !== seq) return;
        setFetchError(
          err instanceof Error ? err.message : 'Failed to load options'
        );
        setRemoteOptions([]);
      } finally {
        if (requestSeqRef.current === seq) {
          setIsLoading(false);
        }
      }
    },
    [actionName, formId]
  );

  const scheduleRemoteSearch = useCallback(
    (searchQuery: string, immediate = false) => {
      if (!actionName) return;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (immediate || debounceMs === 0) {
        void runRemoteSearch(searchQuery);
        return;
      }
      setIsLoading(true);
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void runRemoteSearch(searchQuery);
      }, debounceMs);
    },
    [actionName, debounceMs, runRemoteSearch]
  );

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
        setIsTyping(false);
        onBlur?.();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isOpen, onBlur]);

  const handleSelectOption = (option: NormalizedSelectOption) => {
    setLabelCache((prev) => ({ ...prev, [option.value]: option.label }));
    setQuery(option.label);
    setIsTyping(false);
    setIsOpen(false);
    onChange(option.value);
  };

  const handleClear = () => {
    if (disabled) return;
    setQuery('');
    setIsTyping(false);
    onChange('');
    inputRef.current?.focus();
  };

  const handleInputFocus = () => {
    if (disabled) return;
    setIsOpen(true);
    if (actionName && remoteOptions.length === 0 && !isLoading) {
      scheduleRemoteSearch(isTyping ? query : '', true);
    }
  };

  const handleInputChange = (nextText: string) => {
    setQuery(nextText);
    setIsTyping(true);
    setIsOpen(true);
    setHighlightedIndex(0);
    if (actionName) {
      scheduleRemoteSearch(nextText, false);
    }
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        if (actionName && remoteOptions.length === 0 && !isLoading) {
          scheduleRemoteSearch(isTyping ? query : '', true);
        }
        return;
      }
      if (displayedOptions.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % displayedOptions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      if (displayedOptions.length > 0) {
        setHighlightedIndex(
          (prev) =>
            (prev - 1 + displayedOptions.length) % displayedOptions.length
        );
      }
    } else if (e.key === 'Enter') {
      if (isOpen && displayedOptions[highlightedIndex]) {
        e.preventDefault();
        handleSelectOption(displayedOptions[highlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        setIsOpen(false);
        setIsTyping(false);
      }
    }
  };

  const inputValue = isTyping ? query : selectedLabel;
  const listboxId = `${id}-listbox`;

  const borderClass = hasError
    ? 'border-[#D44C47] focus-within:border-[#D44C47] focus-within:shadow-[0_0_0_3px_rgba(212,76,71,0.14)]'
    : 'border-[var(--runner-input-border)] hover:border-[var(--runner-input-hover)] focus-within:border-[var(--form-focus)] focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--form-focus)_16%,transparent)]';

  return (
    <div ref={containerRef} className="relative">
      <div
        className={`flex h-10 w-full items-center rounded-md border bg-[var(--runner-input)] px-3 transition-[border-color,box-shadow] ${borderClass} ${
          disabled ? 'cursor-not-allowed opacity-60' : ''
        }`}
      >
        <Search className="mr-2 h-4 w-4 shrink-0 text-[var(--runner-subtle-text)]" />
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-invalid={hasError}
          autoComplete="off"
          disabled={disabled}
          value={inputValue}
          placeholder={
            block.placeholder ||
            (actionName ? 'Search...' : 'Select or search an option...')
          }
          onFocus={handleInputFocus}
          onChange={(e) => handleInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-[var(--runner-text)] placeholder:text-[var(--runner-placeholder)] focus:outline-none disabled:cursor-not-allowed"
        />

        <div className="ml-2 flex shrink-0 items-center gap-1">
          {isLoading && (
            <Loader2
              className="h-3.5 w-3.5 animate-spin text-[var(--runner-muted)]"
              aria-label="Searching"
            />
          )}
          {!disabled && value && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear selection"
              className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--runner-subtle-text)] transition-colors hover:bg-[var(--runner-hover)] hover:text-[var(--runner-text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              const next = !isOpen;
              setIsOpen(next);
              if (next) {
                inputRef.current?.focus();
                if (actionName && remoteOptions.length === 0 && !isLoading) {
                  scheduleRemoteSearch(isTyping ? query : '', true);
                }
              }
            }}
            aria-label="Toggle options"
            className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--runner-subtle-text)] transition-colors hover:text-[var(--runner-text)]"
          >
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${
                isOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>
      </div>

      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 z-30 mt-1.5 max-h-60 overflow-y-auto rounded-md border border-[var(--runner-border)] bg-[var(--runner-input)] py-1 shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
        >
          {fetchError ? (
            <div className="px-3 py-2.5 text-[13px] text-[#D44C47]">
              {fetchError}
            </div>
          ) : isLoading && displayedOptions.length === 0 ? (
            <div className="flex items-center gap-2 px-3 py-2.5 text-[13px] text-[var(--runner-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Searching...</span>
            </div>
          ) : displayedOptions.length === 0 ? (
            <div className="px-3 py-2.5 text-[13px] text-[var(--runner-subtle-text)]">
              No matching results
            </div>
          ) : (
            displayedOptions.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === highlightedIndex;
              return (
                <button
                  key={`${opt.value}-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onMouseDown={(e) => {
                    // Prevent input blur before click registers
                    e.preventDefault();
                    handleSelectOption(opt);
                  }}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[14px] transition-colors ${
                    isHighlighted
                      ? 'bg-[var(--runner-hover)] text-[var(--runner-text)]'
                      : 'text-[var(--runner-text)]'
                  }`}
                >
                  <span className="min-w-0 truncate">{opt.label}</span>
                  {isSelected && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: 'var(--form-focus)' }}
                    />
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
