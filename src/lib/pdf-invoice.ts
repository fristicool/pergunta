import crypto from 'node:crypto';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { FormRecord, SubmissionRecord } from '@/lib/types';

export interface GenerateInvoicePdfInput {
  form: Pick<FormRecord, 'id' | 'title' | 'slug'>;
  submission: Pick<
    SubmissionRecord,
    | 'id'
    | 'values'
    | 'serverOutput'
    | 'paymentStatus'
    | 'paymentAmountCents'
    | 'paymentCurrency'
    | 'createdAt'
  >;
  sellerName?: string;
  sellerVat?: string;
  reverseCharge?: boolean;
  vatRate?: number;
}

const INVOICE_TOKEN_TTL_SEC = 7 * 24 * 3600; // 7 days
const STATUS_TOKEN_TTL_SEC = 24 * 3600; // 24 hours

function isBuildPhase(): boolean {
  return process.env.NEXT_PHASE === 'phase-production-build';
}

function pdfTokenSecret(): string {
  const configured =
    process.env.PERGUNTA_ENCRYPTION_KEY?.trim() ||
    process.env.PERGUNTA_AUTH_SECRET?.trim() ||
    '';
  if (configured && !configured.startsWith('replace-with-')) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production' && !isBuildPhase()) {
    throw new Error(
      'PERGUNTA_ENCRYPTION_KEY or PERGUNTA_AUTH_SECRET must be set in production to sign invoice and status tokens.'
    );
  }
  return 'pergunta-dev-invoice-secret';
}

function signScopedToken(
  purpose: 'invoice' | 'status',
  formId: string,
  submissionId: string,
  ttlSec: number
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const sig = crypto
    .createHmac('sha256', pdfTokenSecret())
    .update(`${purpose}:${formId}:${submissionId}:${exp}`, 'utf8')
    .digest('hex')
    .slice(0, 32);
  return `${exp}.${sig}`;
}

function verifyScopedToken(
  purpose: 'invoice' | 'status',
  formId: string,
  submissionId: string,
  token: string
): boolean {
  if (!token) return false;
  const dotIdx = token.indexOf('.');
  if (dotIdx === -1) return false;
  const expStr = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!/^\d+$/.test(expStr) || !sig) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', pdfTokenSecret())
    .update(`${purpose}:${formId}:${submissionId}:${exp}`, 'utf8')
    .digest('hex')
    .slice(0, 32);
  if (expected.length !== sig.length) return false;
  try {
    return crypto.timingSafeEqual(
      Buffer.from(expected, 'utf8'),
      Buffer.from(sig, 'utf8')
    );
  } catch {
    return false;
  }
}

export function signInvoiceDownloadToken(
  formId: string,
  submissionId: string
): string {
  return signScopedToken('invoice', formId, submissionId, INVOICE_TOKEN_TTL_SEC);
}

export function verifyInvoiceDownloadToken(
  formId: string,
  submissionId: string,
  token: string
): boolean {
  return verifyScopedToken('invoice', formId, submissionId, token);
}

export function signSubmissionStatusToken(
  formId: string,
  submissionId: string
): string {
  return signScopedToken('status', formId, submissionId, STATUS_TOKEN_TTL_SEC);
}

export function verifySubmissionStatusToken(
  formId: string,
  submissionId: string,
  token: string
): boolean {
  return verifyScopedToken('status', formId, submissionId, token);
}

function sanitizePdfText(value: unknown): string {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/€/g, 'EUR ')
    .replace(/£/g, 'GBP ')
    // WinAnsi safety for Helvetica standard font
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .trim();
}

function pickFirstString(
  record: Record<string, unknown> | null | undefined,
  keys: string[]
): string {
  if (!record) return '';
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

function formatMoney(amount: number, currency: string): string {
  const code = (currency || 'EUR').toUpperCase();
  return `${code} ${amount.toFixed(2)}`;
}

export async function generateSubmissionInvoicePdf(
  input: GenerateInvoicePdfInput
): Promise<{ buffer: Buffer; filename: string }> {
  const { form, submission } = input;
  const out = submission.serverOutput ?? {};
  const vals = submission.values ?? {};

  const refCode =
    (typeof out.referenceCode === 'string' && out.referenceCode.trim()) ||
    submission.id.slice(0, 8).toUpperCase();
  const currency = (
    submission.paymentCurrency ||
    (typeof out.currency === 'string' ? out.currency : 'EUR')
  ).toUpperCase();

  const totalFromPayment =
    typeof submission.paymentAmountCents === 'number'
      ? submission.paymentAmountCents / 100
      : null;
  const totalFromOutput =
    out.total !== undefined && Number.isFinite(Number(out.total))
      ? Number(out.total)
      : null;
  const totalAmount = totalFromPayment ?? totalFromOutput ?? 0;

  const isReverseCharge =
    input.reverseCharge ??
    Boolean(out.reverseCharge === true || out.reverseChargeEligible === true);
  const vatRate =
    typeof input.vatRate === 'number'
      ? input.vatRate
      : typeof out.vatRate === 'number'
        ? out.vatRate
        : isReverseCharge
          ? 0
          : 21;

  const subtotal =
    out.subtotal !== undefined && Number.isFinite(Number(out.subtotal))
      ? Number(out.subtotal)
      : totalAmount > 0
        ? totalAmount / (1 + vatRate / 100)
        : 0;
  const vatAmount = Math.max(0, totalAmount - subtotal);

  const buyerName = pickFirstString(vals, [
    'name',
    'fullName',
    'full_name',
    'customerName',
    'contactName',
  ]);
  const buyerEmail = pickFirstString(vals, ['email', 'billingEmail', 'billing_email']);
  const buyerCompany = pickFirstString(vals, ['company', 'companyName', 'company_name', 'organization']);
  const buyerVat = pickFirstString(vals, ['vatNumber', 'vat_number', 'vat', 'taxId']);

  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4
  const { width, height } = page.getSize();

  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const ink = rgb(0.098, 0.098, 0.098); // #191919
  const muted = rgb(0.435, 0.427, 0.400); // #6F6D66
  const vermilion = rgb(0.878, 0.282, 0.149); // #E04826
  const hairline = rgb(0.922, 0.914, 0.894); // #EBE9E4
  const paper = rgb(0.980, 0.976, 0.969); // #FAF9F7

  const margin = 48;

  // Top Vermilion brand accent bar
  page.drawRectangle({
    x: 0,
    y: height - 8,
    width,
    height: 8,
    color: vermilion,
  });

  // Brand + Invoice Header
  page.drawText('PERGUNTA', {
    x: margin,
    y: height - 56,
    size: 11,
    font: fontBold,
    color: vermilion,
  });

  page.drawText(sanitizePdfText(input.sellerName || 'Pergunta'), {
    x: margin,
    y: height - 74,
    size: 15,
    font: fontBold,
    color: ink,
  });

  if (input.sellerVat) {
    page.drawText(sanitizePdfText(`VAT: ${input.sellerVat}`), {
      x: margin,
      y: height - 90,
      size: 9.5,
      font: fontRegular,
      color: muted,
    });
  }

  page.drawText('INVOICE / RECEIPT', {
    x: width - margin - 165,
    y: height - 56,
    size: 14,
    font: fontBold,
    color: ink,
  });
  page.drawText(sanitizePdfText(`Reference: ${refCode}`), {
    x: width - margin - 165,
    y: height - 74,
    size: 9.5,
    font: fontRegular,
    color: muted,
  });
  const dateLabel = submission.createdAt
    ? submission.createdAt.slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  page.drawText(`Issued: ${dateLabel}`, {
    x: width - margin - 165,
    y: height - 88,
    size: 9.5,
    font: fontRegular,
    color: muted,
  });
  if (submission.paymentStatus) {
    page.drawText(`Status: ${sanitizePdfText(submission.paymentStatus.toUpperCase())}`, {
      x: width - margin - 165,
      y: height - 102,
      size: 9.5,
      font: fontBold,
      color: submission.paymentStatus === 'paid' ? rgb(0.06, 0.46, 0.43) : muted,
    });
  }

  // Divider
  page.drawLine({
    start: { x: margin, y: height - 122 },
    end: { x: width - margin, y: height - 122 },
    thickness: 1,
    color: hairline,
  });

  // Bill To block
  let y = height - 150;
  page.drawText('BILL TO', {
    x: margin,
    y,
    size: 9,
    font: fontBold,
    color: muted,
  });
  y -= 16;
  if (buyerCompany) {
    page.drawText(sanitizePdfText(buyerCompany), {
      x: margin,
      y,
      size: 11,
      font: fontBold,
      color: ink,
    });
    y -= 14;
  }
  if (buyerName) {
    page.drawText(sanitizePdfText(buyerName), {
      x: margin,
      y,
      size: 10.5,
      font: fontRegular,
      color: ink,
    });
    y -= 14;
  }
  if (buyerEmail) {
    page.drawText(sanitizePdfText(buyerEmail), {
      x: margin,
      y,
      size: 10,
      font: fontRegular,
      color: muted,
    });
    y -= 14;
  }
  if (buyerVat) {
    page.drawText(sanitizePdfText(`VAT ID: ${buyerVat}`), {
      x: margin,
      y,
      size: 10,
      font: fontRegular,
      color: ink,
    });
    y -= 14;
  }

  // Summary Table
  y = Math.min(y - 26, height - 250);
  page.drawRectangle({
    x: margin,
    y: y - 4,
    width: width - margin * 2,
    height: 24,
    color: paper,
  });
  page.drawText('DESCRIPTION', {
    x: margin + 10,
    y: y + 4,
    size: 9,
    font: fontBold,
    color: muted,
  });
  page.drawText('AMOUNT', {
    x: width - margin - 90,
    y: y + 4,
    size: 9,
    font: fontBold,
    color: muted,
  });

  y -= 28;
  const rawTitle = sanitizePdfText(form.title || 'Order');
  const displayTitle =
    rawTitle.length > 58 ? `${rawTitle.slice(0, 55).trim()}...` : rawTitle;
  page.drawText(displayTitle, {
    x: margin + 10,
    y,
    size: 11,
    font: fontRegular,
    color: ink,
  });
  page.drawText(formatMoney(subtotal, currency), {
    x: width - margin - 90,
    y,
    size: 11,
    font: fontRegular,
    color: ink,
  });

  y -= 16;
  page.drawLine({
    start: { x: margin, y },
    end: { x: width - margin, y },
    thickness: 1,
    color: hairline,
  });

  // Totals
  y -= 24;
  page.drawText('Subtotal', {
    x: width - margin - 180,
    y,
    size: 10,
    font: fontRegular,
    color: muted,
  });
  page.drawText(formatMoney(subtotal, currency), {
    x: width - margin - 90,
    y,
    size: 10,
    font: fontRegular,
    color: ink,
  });

  y -= 18;
  page.drawText(`VAT (${vatRate}%)`, {
    x: width - margin - 180,
    y,
    size: 10,
    font: fontRegular,
    color: muted,
  });
  page.drawText(formatMoney(vatAmount, currency), {
    x: width - margin - 90,
    y,
    size: 10,
    font: fontRegular,
    color: ink,
  });

  y -= 24;
  page.drawLine({
    start: { x: width - margin - 180, y: y + 14 },
    end: { x: width - margin, y: y + 14 },
    thickness: 1,
    color: ink,
  });
  page.drawText('Total', {
    x: width - margin - 180,
    y,
    size: 12,
    font: fontBold,
    color: ink,
  });
  page.drawText(formatMoney(totalAmount, currency), {
    x: width - margin - 90,
    y,
    size: 12,
    font: fontBold,
    color: ink,
  });

  if (isReverseCharge) {
    y -= 42;
    page.drawRectangle({
      x: margin,
      y: y - 10,
      width: width - margin * 2,
      height: 36,
      color: paper,
      borderColor: hairline,
      borderWidth: 1,
    });
    page.drawText(
      'VAT reverse-charged under Article 196 of Council Directive 2006/112/EC.',
      {
        x: margin + 12,
        y: y + 4,
        size: 9.5,
        font: fontBold,
        color: ink,
      }
    );
  }

  // Footer
  page.drawText(
    sanitizePdfText(`Generated by Pergunta (pergunta.eu) - Submission ${submission.id}`),
    {
      x: margin,
      y: 36,
      size: 8.5,
      font: fontRegular,
      color: muted,
    }
  );

  const bytes = await doc.save();
  const safeRef = refCode.replace(/[^A-Za-z0-9_-]/g, '').toLowerCase() || 'receipt';
  return {
    buffer: Buffer.from(bytes),
    filename: `invoice-${safeRef}.pdf`,
  };
}
