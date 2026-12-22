import dns from 'node:dns/promises';
import nodemailer from 'nodemailer';
import { createEmailDelivery, getEffectiveFormSecrets } from '@/db/queries';
import { evaluateExpression } from '@/lib/engine/expression';
import { isPrivateOrLoopbackHost } from '@/lib/engine/server-runner';
import { isMultiTenantMode } from '@/lib/payments';
import { generateSubmissionInvoicePdf } from '@/lib/pdf-invoice';
import type {
  EmailDeliveryKind,
  EmailDeliveryRecord,
  FormEmailConfig,
  FormRecord,
  SubmissionRecord,
} from '@/lib/types';

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
  from?: string;
  replyTo?: string;
  attachments?: EmailAttachment[];
}

export interface SendEmailResult {
  ok: boolean;
  provider: string;
  statusCode: number | null;
  providerMessageId: string | null;
  error: string | null;
}

export type ResolvedEmailProvider = 'resend' | 'postmark' | 'smtp' | 'none';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function textToSimpleHtml(text: string): string {
  const paragraphs = text
    .split(/\n{2,}/)
    .map(
      (chunk) =>
        `<p style="margin:0 0 12px;line-height:1.55;">${escapeHtml(chunk).replace(/\n/g, '<br/>')}</p>`
    )
    .join('');
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:14px;color:#191919;max-width:600px;">${paragraphs}</div>`;
}

export function interpolateEmailTemplate(
  template: string,
  context: {
    values: Record<string, unknown>;
    result?: Record<string, unknown> | null;
    form?: { id?: string; slug?: string; title?: string };
  }
): string {
  if (!template) return '';
  const evalScope = {
    values: {
      ...context.values,
      ...(context.result ? { result: context.result } : {}),
    },
    result: context.result ?? {},
    form: context.form ?? {},
  };

  return template.replace(/\{\{([\s\S]*?)\}\}/g, (_match, rawExpr: string) => {
    const expr = rawExpr.trim();
    if (!expr) return '';

    // Support direct result.* and form.* lookups cleanly alongside evaluateExpression
    if (/^result\.[a-zA-Z0-9_]+$/.test(expr)) {
      const key = expr.slice('result.'.length);
      const val = context.result?.[key];
      return val === undefined || val === null ? '' : String(val);
    }
    if (/^form\.[a-zA-Z0-9_]+$/.test(expr)) {
      const key = expr.slice('form.'.length) as 'id' | 'slug' | 'title';
      const val = context.form?.[key];
      return val === undefined || val === null ? '' : String(val);
    }

    const normalized = expr.replace(/\bresult\./g, 'values.result.');
    const evaluated = evaluateExpression(normalized, evalScope.values);
    if (evaluated.error || evaluated.value === undefined || evaluated.value === null) {
      return '';
    }
    if (typeof evaluated.value === 'object') {
      try {
        return JSON.stringify(evaluated.value);
      } catch {
        return '';
      }
    }
    return String(evaluated.value);
  });
}

function hasHeaderInjection(val: string | undefined): boolean {
  return typeof val === 'string' && /[\r\n]/.test(val);
}

const SINGLE_EMAIL_REGEX = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

function getSecretOrEnv(
  key: string,
  secrets?: Record<string, string>
): string {
  const secretVal = secrets?.[key]?.trim();
  if (secretVal) return secretVal;
  if (isMultiTenantMode()) return '';
  return process.env[key]?.trim() || '';
}

async function assertSafeSmtpHost(host: string): Promise<void> {
  if (process.env.PERGUNTA_ALLOW_PRIVATE_FETCH?.toLowerCase() === 'true') {
    return;
  }
  const cleanHost = host.trim();
  if (!cleanHost || isPrivateOrLoopbackHost(cleanHost)) {
    throw new Error(`Blocked SMTP host "${cleanHost}": private or loopback address`);
  }
  const records = await dns.lookup(cleanHost, { all: true });
  if (records.length === 0) {
    throw new Error(`Blocked SMTP host "${cleanHost}": DNS resolution failed`);
  }
  for (const rec of records) {
    if (isPrivateOrLoopbackHost(rec.address)) {
      throw new Error(
        `Blocked SMTP host "${cleanHost}": resolves to private or loopback address`
      );
    }
  }
}

export function detectConfiguredEmailProvider(
  emailConfig?: FormEmailConfig,
  secrets?: Record<string, string>
): ResolvedEmailProvider {
  const explicit = emailConfig?.provider;
  const hasResend = Boolean(getSecretOrEnv('RESEND_API_KEY', secrets));
  const hasPostmark = Boolean(getSecretOrEnv('POSTMARK_SERVER_TOKEN', secrets));
  const hasSmtp = Boolean(getSecretOrEnv('SMTP_HOST', secrets));

  if (explicit === 'resend') return hasResend ? 'resend' : 'none';
  if (explicit === 'postmark') return hasPostmark ? 'postmark' : 'none';
  if (explicit === 'smtp') return hasSmtp ? 'smtp' : 'none';

  if (hasResend) return 'resend';
  if (hasPostmark) return 'postmark';
  if (hasSmtp) return 'smtp';
  return 'none';
}

export async function sendTransactionalEmail(
  input: SendEmailInput,
  options?: {
    emailConfig?: FormEmailConfig;
    secrets?: Record<string, string>;
    fetchImpl?: typeof fetch;
    singleRecipient?: boolean;
  }
): Promise<SendEmailResult> {
  const recipient = input.to.trim();
  if (
    hasHeaderInjection(recipient) ||
    hasHeaderInjection(input.subject) ||
    hasHeaderInjection(input.from) ||
    hasHeaderInjection(input.replyTo)
  ) {
    return {
      ok: false,
      provider: 'none',
      statusCode: null,
      providerMessageId: null,
      error: 'Invalid email header characters detected',
    };
  }

  const recipientList = recipient
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const validRecipients =
    recipientList.length > 0 &&
    recipientList.every((addr) => SINGLE_EMAIL_REGEX.test(addr)) &&
    (!options?.singleRecipient || recipientList.length === 1);

  if (!validRecipients) {
    return {
      ok: false,
      provider: 'none',
      statusCode: null,
      providerMessageId: null,
      error: `Invalid recipient email address: "${recipient}"`,
    };
  }

  const provider = detectConfiguredEmailProvider(
    options?.emailConfig,
    options?.secrets
  );
  if (provider === 'none') {
    return {
      ok: false,
      provider: 'none',
      statusCode: null,
      providerMessageId: null,
      error:
        'No email provider configured (set RESEND_API_KEY, POSTMARK_SERVER_TOKEN, or SMTP_HOST)',
    };
  }

  const fromAddress =
    input.from?.trim() ||
    options?.emailConfig?.from?.trim() ||
    getSecretOrEnv('EMAIL_FROM', options?.secrets) ||
    'Pergunta <noreply@pergunta.eu>';
  const html = input.html ?? textToSimpleHtml(input.text);
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;

  try {
    if (provider === 'resend') {
      const apiKey = getSecretOrEnv('RESEND_API_KEY', options?.secrets);
      const res = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          from: fromAddress,
          to: recipientList.slice(0, 10),
          subject: input.subject,
          text: input.text,
          html,
          ...(input.replyTo?.trim() ? { reply_to: input.replyTo.trim() } : {}),
          ...(input.attachments?.length
            ? {
                attachments: input.attachments.map((att) => ({
                  filename: att.filename,
                  content: att.content.toString('base64'),
                })),
              }
            : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        message?: string;
      };
      if (!res.ok) {
        return {
          ok: false,
          provider: 'resend',
          statusCode: res.status,
          providerMessageId: null,
          error: data.message || `Resend HTTP ${res.status}`,
        };
      }
      return {
        ok: true,
        provider: 'resend',
        statusCode: res.status,
        providerMessageId: data.id ?? null,
        error: null,
      };
    }

    if (provider === 'postmark') {
      const token = getSecretOrEnv('POSTMARK_SERVER_TOKEN', options?.secrets);
      const res = await fetchFn('https://api.postmarkapp.com/email', {
        method: 'POST',
        headers: {
          'X-Postmark-Server-Token': token,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          From: fromAddress,
          To: recipientList.slice(0, 10).join(', '),
          Subject: input.subject,
          TextBody: input.text,
          HtmlBody: html,
          ...(input.replyTo?.trim() ? { ReplyTo: input.replyTo.trim() } : {}),
          ...(input.attachments?.length
            ? {
                Attachments: input.attachments.map((att) => ({
                  Name: att.filename,
                  Content: att.content.toString('base64'),
                  ContentType: att.contentType,
                })),
              }
            : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        MessageID?: string;
        Message?: string;
      };
      if (!res.ok) {
        return {
          ok: false,
          provider: 'postmark',
          statusCode: res.status,
          providerMessageId: null,
          error: data.Message || `Postmark HTTP ${res.status}`,
        };
      }
      return {
        ok: true,
        provider: 'postmark',
        statusCode: res.status,
        providerMessageId: data.MessageID ?? null,
        error: null,
      };
    }

    // SMTP via nodemailer (with SSRF guard & strict timeouts)
    const host = getSecretOrEnv('SMTP_HOST', options?.secrets);
    await assertSafeSmtpHost(host);
    const port = Number(getSecretOrEnv('SMTP_PORT', options?.secrets) || '587');
    const user = getSecretOrEnv('SMTP_USER', options?.secrets);
    const pass = getSecretOrEnv('SMTP_PASS', options?.secrets);
    const secureRaw = getSecretOrEnv('SMTP_SECURE', options?.secrets);
    const secure = secureRaw === 'true' || port === 465;

    const transporter = nodemailer.createTransport({
      host,
      port: Number.isFinite(port) && port > 0 ? port : 587,
      secure,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 5000,
      ...(user ? { auth: { user, pass } } : {}),
    });

    const info = await transporter.sendMail({
      from: fromAddress,
      to: recipientList.slice(0, 10).join(', '),
      subject: input.subject,
      text: input.text,
      html,
      ...(input.replyTo?.trim() ? { replyTo: input.replyTo.trim() } : {}),
      ...(input.attachments?.length
        ? {
            attachments: input.attachments.map((att) => ({
              filename: att.filename,
              content: att.content,
              contentType: att.contentType,
            })),
          }
        : {}),
    });

    return {
      ok: true,
      provider: 'smtp',
      statusCode: 250,
      providerMessageId: info.messageId ?? null,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      provider,
      statusCode: null,
      providerMessageId: null,
      error: err instanceof Error ? err.message : 'Email send failed',
    };
  }
}

export async function dispatchFormEmails(input: {
  form: FormRecord;
  submission: SubmissionRecord;
  serverOutput: Record<string, unknown> | null;
  attachments?: EmailAttachment[];
  fetchImpl?: typeof fetch;
}): Promise<EmailDeliveryRecord[]> {
  const emailConfig = input.form.emailConfig;
  if (!emailConfig) return [];

  const rules: Array<{
    kind: EmailDeliveryKind;
    rule: NonNullable<FormEmailConfig['ownerNotification']>;
  }> = [];

  if (emailConfig.ownerNotification?.enabled) {
    rules.push({ kind: 'owner_notification', rule: emailConfig.ownerNotification });
  }
  if (emailConfig.respondentReceipt?.enabled) {
    rules.push({ kind: 'respondent_receipt', rule: emailConfig.respondentReceipt });
  }
  if (rules.length === 0) return [];

  const tplCtx = {
    values: input.submission.values,
    result: input.serverOutput,
    form: {
      id: input.form.id,
      slug: input.form.slug,
      title: input.form.title,
    },
  };

  const effectiveSecrets = await getEffectiveFormSecrets(input.form);

  const results: EmailDeliveryRecord[] = [];
  for (const { kind, rule } of rules) {
    const to = interpolateEmailTemplate(rule.to, tplCtx).trim();
    const subject =
      interpolateEmailTemplate(rule.subject, tplCtx).trim() ||
      `New response: ${input.form.title}`;
    const bodyText = interpolateEmailTemplate(rule.body, tplCtx);
    const replyTo = rule.replyTo
      ? interpolateEmailTemplate(rule.replyTo, tplCtx).trim()
      : undefined;

    let ruleAttachments =
      kind === 'respondent_receipt' ? input.attachments : undefined;
    if (
      kind === 'respondent_receipt' &&
      rule.attachPdfReceipt &&
      (!ruleAttachments || ruleAttachments.length === 0)
    ) {
      try {
        const pdf = await generateSubmissionInvoicePdf({
          form: input.form,
          submission: {
            ...input.submission,
            serverOutput: input.serverOutput,
          },
        });
        ruleAttachments = [
          {
            filename: pdf.filename,
            content: pdf.buffer,
            contentType: 'application/pdf',
          },
        ];
      } catch (err) {
        console.error('Failed to generate PDF receipt attachment:', err);
      }
    }

    const sendRes = await sendTransactionalEmail(
      {
        to,
        subject,
        text: bodyText,
        replyTo,
        attachments: ruleAttachments,
      },
      {
        emailConfig,
        secrets: effectiveSecrets,
        fetchImpl: input.fetchImpl,
        singleRecipient: kind === 'respondent_receipt',
      }
    );

    const record = await createEmailDelivery({
      formId: input.form.id,
      submissionId: input.submission.id,
      kind,
      provider: sendRes.provider,
      to,
      subject,
      bodyText,
      ok: sendRes.ok,
      statusCode: sendRes.statusCode,
      providerMessageId: sendRes.providerMessageId,
      error: sendRes.error,
      attempts: 1,
    });
    results.push(record);
  }

  return results;
}
