'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Eraser, PenLine } from 'lucide-react';

interface SignaturePadProps {
  id?: string;
  value: string;
  disabled?: boolean;
  hasError?: boolean;
  isDark?: boolean;
  placeholder?: string;
  onChange: (dataUrl: string) => void;
  onBlur?: () => void;
}

const PAD_HEIGHT = 156;

export function SignaturePad({
  id,
  value,
  disabled = false,
  hasError = false,
  isDark = false,
  placeholder = 'Draw your signature here',
  onChange,
  onBlur,
}: SignaturePadProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef<boolean>(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastEmittedRef = useRef<string>(value || '');
  const sizeRef = useRef<{ width: number; height: number }>({
    width: 0,
    height: PAD_HEIGHT,
  });
  const [hasInk, setHasInk] = useState<boolean>(() =>
    Boolean(value && value.startsWith('data:image/'))
  );

  const drawDataUrl = useCallback((dataUrl: string) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = sizeRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      return;
    }

    const img = new Image();
    img.onload = () => {
      const currentCanvas = canvasRef.current;
      if (!currentCanvas) return;
      const currentCtx = currentCanvas.getContext('2d');
      if (!currentCtx) return;
      const currentSize = sizeRef.current;
      const currentDpr = Math.min(window.devicePixelRatio || 1, 3);
      currentCtx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
      currentCtx.clearRect(0, 0, currentSize.width, currentSize.height);
      currentCtx.drawImage(img, 0, 0, currentSize.width, currentSize.height);
    };
    img.src = dataUrl;
  }, []);

  const syncCanvasSize = useCallback(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const rect = container.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width));
    const height = PAD_HEIGHT;

    if (
      sizeRef.current.width === width &&
      sizeRef.current.height === height &&
      canvas.width > 0
    ) {
      return;
    }

    // Preserve existing drawing across resize
    const snapshot =
      canvas.width > 0 && hasInk ? canvas.toDataURL('image/png') : value;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    sizeRef.current = { width, height };
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2;
    }

    if (snapshot && snapshot.startsWith('data:image/')) {
      drawDataUrl(snapshot);
    }
  }, [drawDataUrl, hasInk, value]);

  useEffect(() => {
    syncCanvasSize();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      syncCanvasSize();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [syncCanvasSize]);

  // Sync external value updates (draft restore, rewind, reset, script setValue)
  useEffect(() => {
    const normalized = value || '';
    if (normalized === lastEmittedRef.current) {
      return;
    }
    lastEmittedRef.current = normalized;
    const nextHasInk = normalized.startsWith('data:image/');
    setHasInk(nextHasInk);
    drawDataUrl(normalized);
  }, [drawDataUrl, value]);

  const getPoint = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors in synthetic test environments
    }

    const pt = getPoint(e);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = isDark ? '#EBEBEA' : '#191919';
    ctx.fillStyle = isDark ? '#EBEBEA' : '#191919';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2;

    // Draw initial dot for crisp single-tap signatures
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 1, 0, Math.PI * 2);
    ctx.fill();

    isDrawingRef.current = true;
    lastPointRef.current = pt;
    setHasInk(true);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (disabled || !isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    e.preventDefault();
    const pt = getPoint(e);
    const prev = lastPointRef.current ?? pt;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = isDark ? '#EBEBEA' : '#191919';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2;

    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPointRef.current = pt;
  };

  const finishStroke = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPointRef.current = null;

    const canvas = canvasRef.current;
    if (canvas) {
      try {
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors
      }
      const dataUrl = canvas.toDataURL('image/png');
      lastEmittedRef.current = dataUrl;
      onChange(dataUrl);
      onBlur?.();
    }
  };

  const handleClear = () => {
    if (disabled) return;
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const dpr = Math.min(window.devicePixelRatio || 1, 3);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, sizeRef.current.width, sizeRef.current.height);
      }
    }
    lastEmittedRef.current = '';
    setHasInk(false);
    onChange('');
    onBlur?.();
  };

  const borderClass = hasError
    ? 'border-[#D44C47] focus-within:border-[#D44C47] focus-within:shadow-[0_0_0_3px_rgba(212,76,71,0.14)]'
    : 'border-[var(--runner-input-border)] hover:border-[var(--runner-input-hover)] focus-within:border-[var(--form-focus)] focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--form-focus)_16%,transparent)]';

  return (
    <div
      className={`overflow-hidden rounded-md border bg-[var(--runner-input)] transition-[border-color,box-shadow] ${borderClass} ${
        disabled ? 'opacity-60' : ''
      }`}
    >
      <div
        ref={containerRef}
        className="relative w-full select-none"
        style={{ height: `${PAD_HEIGHT}px` }}
      >
        {/* Subtle signature baseline */}
        <div
          className="pointer-events-none absolute inset-x-5 bottom-7 border-b border-dashed border-[var(--runner-border)]"
          aria-hidden="true"
        />
        {!hasInk && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-[var(--runner-subtle-text)]">
            <PenLine className="h-4 w-4 opacity-75" />
            <span className="text-[12.5px]">{placeholder}</span>
          </div>
        )}
        <canvas
          id={id}
          ref={canvasRef}
          tabIndex={disabled ? -1 : 0}
          aria-label="Signature drawing canvas"
          aria-invalid={hasError}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onBlur={() => onBlur?.()}
          className={`block h-full w-full touch-none focus:outline-none ${
            disabled ? 'cursor-not-allowed' : 'cursor-crosshair'
          }`}
        />
      </div>

      <div className="flex items-center justify-between border-t border-[var(--runner-border)] bg-[var(--runner-surface)] px-3 py-1.5 text-[11.5px] text-[var(--runner-subtle-text)]">
        <span>{hasInk ? 'Signed' : 'Use mouse or touch to sign'}</span>
        <button
          type="button"
          disabled={disabled || !hasInk}
          onClick={handleClear}
          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11.5px] font-medium text-[var(--runner-muted)] transition-colors hover:bg-[var(--runner-hover)] hover:text-[var(--runner-text)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Eraser className="h-3 w-3" />
          Clear
        </button>
      </div>
    </div>
  );
}
