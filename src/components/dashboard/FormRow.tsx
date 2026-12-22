'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  Copy,
  CopyPlus,
  ExternalLink,
  FileText,
  Inbox,
  Link2,
  Loader2,
  MoreHorizontal,
  Pencil,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { FormWithCount } from '@/lib/types';

interface FormRowProps {
  form: FormWithCount;
  isConfirmingDelete: boolean;
  isDeleting: boolean;
  isDuplicating: boolean;
  onOpenResponses: (formId: string) => void;
  onDuplicate: (formId: string) => Promise<void>;
  onRequestDelete: (formId: string) => void;
  onConfirmDelete: (formId: string) => Promise<void>;
  onCancelDelete: () => void;
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const diffSeconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSeconds < 45) return 'just now';
  if (diffSeconds < 3600) {
    const mins = Math.max(1, Math.floor(diffSeconds / 60));
    return `${mins}m ago`;
  }
  if (diffSeconds < 86400) {
    const hours = Math.floor(diffSeconds / 3600);
    return `${hours}h ago`;
  }
  if (diffSeconds < 86400 * 7) {
    const days = Math.floor(diffSeconds / 86400);
    return `${days}d ago`;
  }

  const sameYear = date.getUTCFullYear() === new Date().getUTCFullYear();
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(date);
}

function formatExactDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return (
    new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'UTC',
    }).format(date) + ' UTC'
  );
}

export function FormRow({
  form,
  isConfirmingDelete,
  isDeleting,
  isDuplicating,
  onOpenResponses,
  onDuplicate,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: FormRowProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const copiedTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!menuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    return () => {
      if (copiedTimeoutRef.current) {
        clearTimeout(copiedTimeoutRef.current);
      }
    };
  }, []);

  const handleCopyLink = async () => {
    const url = `${window.location.origin}/f/${form.slug}`;
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      try {
        const input = document.createElement('textarea');
        input.value = url;
        input.setAttribute('readonly', '');
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        ok = document.execCommand('copy');
        document.body.removeChild(input);
      } catch {
        ok = false;
      }
    }

    if (ok) {
      setCopied(true);
      if (copiedTimeoutRef.current) {
        clearTimeout(copiedTimeoutRef.current);
      }
      copiedTimeoutRef.current = setTimeout(() => {
        setCopied(false);
        setMenuOpen(false);
      }, 900);
    } else {
      setMenuOpen(false);
    }
  };

  const handleDuplicateClick = async () => {
    setMenuOpen(false);
    await onDuplicate(form.id);
  };

  const handleDeleteClick = () => {
    setMenuOpen(false);
    onRequestDelete(form.id);
  };

  const formIcon = form.theme?.icon?.trim();
  const responseLabel =
    form.submissionCount === 1
      ? '1 response'
      : `${form.submissionCount} responses`;

  return (
    <div className="border-b border-[#EFEFEE]">
      <div className="group relative -mx-3 flex items-center justify-between gap-4 rounded-md px-3 py-3 transition-colors hover:bg-[#F7F7F5]">
        {/* Left: Icon, Title, Subtitle */}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Link
            href={`/builder/${form.id}`}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-[#9B9A97]"
            tabIndex={-1}
            aria-hidden="true"
          >
            {formIcon ? (
              <span className="text-[17px] leading-none">{formIcon}</span>
            ) : (
              <FileText className="h-4 w-4 stroke-[1.75]" />
            )}
          </Link>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Link
                href={`/builder/${form.id}`}
                className="truncate text-[14px] font-medium text-[#37352F] transition-colors hover:text-[#191919]"
              >
                {form.title}
              </Link>
              {isDuplicating && (
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[#9B9A97]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Duplicating…
                </span>
              )}
            </div>

            <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-[#9B9A97]">
              <span className="truncate font-mono">/f/{form.slug}</span>
              <span aria-hidden="true">·</span>
              <span
                className="shrink-0"
                title={`Updated ${formatExactDate(form.updatedAt)}`}
                suppressHydrationWarning
              >
                Updated {formatRelativeTime(form.updatedAt)}
              </span>
            </div>
          </div>
        </div>

        {/* Middle/Right: Responses + Quiet Actions / Inline Delete */}
        {isConfirmingDelete ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="mr-1 text-[12px] font-medium text-[#D44C47]">
              Delete form?
            </span>
            <button
              type="button"
              onClick={() => onConfirmDelete(form.id)}
              disabled={isDeleting}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md bg-[#D44C47] px-2.5 text-[12px] font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isDeleting ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                'Delete'
              )}
            </button>
            <button
              type="button"
              onClick={onCancelDelete}
              disabled={isDeleting}
              className="inline-flex h-7 cursor-pointer items-center rounded-md px-2 text-[12px] font-medium text-[#787774] transition-colors hover:bg-[#EAEAE8] hover:text-[#37352F] disabled:opacity-60"
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {/* Response count */}
            <button
              type="button"
              onClick={() => onOpenResponses(form.id)}
              className="cursor-pointer rounded px-2 py-1 text-[13px] tabular-nums text-[#787774] transition-colors hover:bg-[#EAEAE8] hover:text-[#37352F]"
              title="Inspect responses"
            >
              {responseLabel}
            </button>

            {/* Quick hover ghost actions */}
            <div className="hidden items-center gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 sm:flex">
              <Link
                href={`/builder/${form.id}`}
                className="inline-flex h-7 items-center gap-1 rounded px-2 text-[12px] font-medium text-[#787774] transition-colors hover:bg-[#EAEAE8] hover:text-[#37352F]"
              >
                Edit
              </Link>
              <Link
                href={`/f/${form.slug}`}
                className="inline-flex h-7 items-center gap-1 rounded px-2 text-[12px] font-medium text-[#787774] transition-colors hover:bg-[#EAEAE8] hover:text-[#37352F]"
              >
                Open
              </Link>
            </div>

            {/* Overflow ••• menu */}
            <div className="relative" ref={menuContainerRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label={`More actions for ${form.title}`}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded text-[#787774] transition-colors hover:bg-[#EAEAE8] hover:text-[#37352F] ${
                  menuOpen ? 'bg-[#EAEAE8] text-[#37352F]' : ''
                }`}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  aria-label={`Actions for ${form.title}`}
                  className="absolute right-0 top-full z-30 mt-1 w-52 rounded-md border border-[#EBEBEA] bg-white py-1 shadow-[0_4px_16px_rgba(0,0,0,0.08)]"
                >
                  <Link
                    href={`/builder/${form.id}`}
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 px-3 py-1.5 text-[13px] text-[#37352F] transition-colors hover:bg-[#F5F5F4]"
                  >
                    <Pencil className="h-3.5 w-3.5 text-[#787774]" />
                    <span>Edit form</span>
                  </Link>

                  <Link
                    href={`/builder/${form.id}?tab=responses`}
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 px-3 py-1.5 text-[13px] text-[#37352F] transition-colors hover:bg-[#F5F5F4]"
                  >
                    <Inbox className="h-3.5 w-3.5 text-[#787774]" />
                    <span>Responses</span>
                  </Link>

                  <Link
                    href={`/builder/${form.id}?tab=share`}
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 px-3 py-1.5 text-[13px] text-[#37352F] transition-colors hover:bg-[#F5F5F4]"
                  >
                    <Link2 className="h-3.5 w-3.5 text-[#787774]" />
                    <span>Share &amp; Prefill</span>
                  </Link>

                  <Link
                    href={`/f/${form.slug}`}
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 px-3 py-1.5 text-[13px] text-[#37352F] transition-colors hover:bg-[#F5F5F4] sm:hidden"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-[#787774]" />
                    <span>Open live form</span>
                  </Link>

                  <Link
                    href={`/f/${form.slug}?staging=1&debug=1`}
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 px-3 py-1.5 text-[13px] text-[#37352F] transition-colors hover:bg-[#F5F5F4]"
                  >
                    <Terminal className="h-3.5 w-3.5 text-[#787774]" />
                    <span>Preview with DevTools</span>
                  </Link>

                  <div className="my-1 border-t border-[#EFEFEE]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleCopyLink}
                    className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left text-[13px] text-[#37352F] transition-colors hover:bg-[#F5F5F4]"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#0F766E]" />
                        <span className="font-medium text-[#0F766E]">
                          Copied
                        </span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-[#787774]" />
                        <span>Copy form link</span>
                      </>
                    )}
                  </button>

                  {form.role !== 'editor' && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleDuplicateClick}
                        disabled={isDuplicating}
                        className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left text-[13px] text-[#37352F] transition-colors hover:bg-[#F5F5F4] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <CopyPlus className="h-3.5 w-3.5 text-[#787774]" />
                        <span>Duplicate</span>
                      </button>

                      <div className="my-1 border-t border-[#EFEFEE]" />

                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleDeleteClick}
                        className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left text-[13px] text-[#D44C47] transition-colors hover:bg-[#FDF2F2]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
