import { NextResponse } from 'next/server';
import {
  countWorkspaceSubmissionsForMonth,
  createSubmission,
  createWebhookDelivery,
  deletePartialSubmission,
  getFormById,
  getFormWorkspaceEntitlements,
  getUserRoleForForm,
  recordAnalyticsEvent,
  resolveRuntimeForm,
} from '@/db/queries';
import { getCurrentUser } from '@/lib/auth';
import { planFeatureBlockedResponse } from '@/lib/billing';
import { dispatchFormEmails } from '@/lib/email';
import {
  evaluateVisibility,
  prepareServerSubmissionValues,
  validateRequiredBlocks,
} from '@/lib/engine/expression';
import {
  createKvAdapter,
  runServerScriptAsync,
} from '@/lib/engine/server-runner';
import { signInvoiceDownloadToken } from '@/lib/pdf-invoice';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { canRolePerform } from '@/lib/rbac';
import { submissionInputSchema, type Block, type ServerScriptResult } from '@/lib/types';
import { parseJsonBody, validationErrorResponse } from '../../../_lib';

function hasVisiblePaymentBlock(
  blocks: Block[],
  values: Record<string, unknown>
): boolean {
  for (const block of blocks) {
    if (block.visibleIf && !evaluateVisibility(block.visibleIf, values).visible) {
      continue;
    }
    if (block.type === 'payment') {
      return true;
    }
    if (block.type === 'section' && Array.isArray(block.children)) {
      if (hasVisiblePaymentBlock(block.children, values)) {
        return true;
      }
    }
  }
  return false;
}

function sanitizeServerResultForPublic(
  res: ServerScriptResult
): ServerScriptResult {
  return {
    ok: res.ok,
    output: res.output,
    logs: [],
    outboundRequests: [],
    kvChanges: [],
    webhookDeliveries: [],
    durationMs: res.durationMs,
    ...(res.error ? { error: res.error } : {}),
  };
}

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;

  const rate = checkRateLimit(request, `submit:${id}`, {
    limit: 30,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { error: parsedBody.error },
      { status: parsedBody.status }
    );
  }

  if (
    !parsedBody.data ||
    typeof parsedBody.data !== 'object' ||
    Array.isArray(parsedBody.data)
  ) {
    return NextResponse.json(
      { error: 'Request body must be a JSON object' },
      { status: 400 }
    );
  }

  const validated = submissionInputSchema.safeParse(parsedBody.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const rawForm = await getFormById(id);
  if (!rawForm) {
    return NextResponse.json({ error: 'Form not found' }, { status: 404 });
  }

  const user = await getCurrentUser();
  const userRole = user ? await getUserRoleForForm(rawForm, user) : null;
  const canInspectScripts = canRolePerform(userRole, 'edit_scripts');
  const form = resolveRuntimeForm(rawForm, {
    allowDraft: Boolean(validated.data.staging && userRole),
  });

  const authoritativeValues = prepareServerSubmissionValues(
    form.blocks,
    validated.data.values
  );

  if (hasVisiblePaymentBlock(form.blocks, authoritativeValues)) {
    return NextResponse.json(
      { error: 'This form requires payment. Please submit via /checkout.' },
      { status: 402 }
    );
  }

  const requiredErrors = validateRequiredBlocks(
    form.blocks,
    authoritativeValues
  );
  const firstRequiredError = Object.values(requiredErrors)[0];
  if (firstRequiredError) {
    return NextResponse.json(
      { error: firstRequiredError, fieldErrors: requiredErrors },
      { status: 400 }
    );
  }

  const { workspaceId, entitlements } = await getFormWorkspaceEntitlements(rawForm);
  if (
    entitlements.multiTenant &&
    workspaceId &&
    entitlements.monthlySubmissionsLimit !== null
  ) {
    const usedThisMonth = await countWorkspaceSubmissionsForMonth(workspaceId);
    if (usedThisMonth >= entitlements.monthlySubmissionsLimit) {
      const nextPlan =
        entitlements.effectivePlan === 'free' ? 'pro' : 'team';
      return planFeatureBlockedResponse({
        message: `Monthly submission limit reached (${entitlements.monthlySubmissionsLimit}/month on ${entitlements.effectivePlan}). Upgrade your workspace plan to keep accepting responses.`,
        code: 'PLAN_LIMIT_REACHED',
        currentPlan: entitlements.effectivePlan,
        requiredPlan: nextPlan,
      });
    }
  }

  let serverResult: ServerScriptResult;
  try {
    serverResult = await runServerScriptAsync(
      form.serverScript,
      {
        values: authoritativeValues,
        formMeta: {
          id: form.id,
          slug: form.slug,
          title: form.title,
          description: form.description,
        },
        scriptConfig: form.scriptConfig,
        user,
      },
      {
        kvStore: createKvAdapter(form.id, { dryRun: false }),
      }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected server script error';
    serverResult = {
      ok: false,
      output: null,
      logs: [
        {
          level: 'error',
          args: [message],
          timestamp: Date.now(),
          hook: 'onSubmit',
        },
      ],
      outboundRequests: [],
      kvChanges: [],
      webhookDeliveries: [],
      durationMs: 0,
      error: message,
    };
  }

  if (!serverResult.ok) {
    if (
      Array.isArray(serverResult.webhookDeliveries) &&
      serverResult.webhookDeliveries.length > 0
    ) {
      serverResult.webhookDeliveries = await Promise.all(
        serverResult.webhookDeliveries.map((delivery) =>
          createWebhookDelivery({
            formId: form.id,
            submissionId: null,
            url: delivery.url,
            payload: delivery.payload,
            signature: delivery.signature,
            statusCode: delivery.statusCode,
            ok: delivery.ok,
            attempts: delivery.attempts,
            durationMs: delivery.durationMs,
            responsePreview: delivery.responsePreview,
            error: delivery.error,
          })
        )
      );
    }

    return NextResponse.json(
      {
        error: serverResult.error || 'Server script failed',
        serverResult: canInspectScripts
          ? serverResult
          : sanitizeServerResultForPublic(serverResult),
      },
      { status: 422 }
    );
  }

  try {
    const submission = await createSubmission({
      formId: form.id,
      values: authoritativeValues,
      serverOutput: serverResult.output,
    });

    if (
      Array.isArray(serverResult.webhookDeliveries) &&
      serverResult.webhookDeliveries.length > 0
    ) {
      serverResult.webhookDeliveries = await Promise.all(
        serverResult.webhookDeliveries.map((delivery) =>
          createWebhookDelivery({
            formId: form.id,
            submissionId: submission.id,
            url: delivery.url,
            payload: delivery.payload,
            signature: delivery.signature,
            statusCode: delivery.statusCode,
            ok: delivery.ok,
            attempts: delivery.attempts,
            durationMs: delivery.durationMs,
            responsePreview: delivery.responsePreview,
            error: delivery.error,
          })
        )
      );
    }

    const analyticsSessionId = validated.data.analyticsSessionId?.trim();
    if (analyticsSessionId) {
      await Promise.allSettled([
        recordAnalyticsEvent({
          formId: form.id,
          sessionId: analyticsSessionId,
          eventType: 'submit',
        }),
        deletePartialSubmission(form.id, analyticsSessionId),
      ]);
    }

    if (
      entitlements.emails &&
      (form.emailConfig?.ownerNotification?.enabled ||
        form.emailConfig?.respondentReceipt?.enabled)
    ) {
      await dispatchFormEmails({
        form,
        submission,
        serverOutput: serverResult.output,
      }).catch((err) => {
        console.error(`Email dispatch failed for form ${form.id}:`, err);
      });
    }

    const invoiceToken = signInvoiceDownloadToken(form.id, submission.id);
    const invoiceDownloadUrl = `/api/forms/${encodeURIComponent(form.id)}/submissions/${encodeURIComponent(submission.id)}/invoice.pdf?downloadToken=${encodeURIComponent(invoiceToken)}`;

    return NextResponse.json(
      {
        submission,
        invoiceDownloadUrl,
        serverResult: canInspectScripts
          ? serverResult
          : sanitizeServerResultForPublic(serverResult),
      },
      { status: 201 }
    );
  } catch (err) {
    console.error(`POST /api/forms/${id}/submit persistence failed:`, err);
    return NextResponse.json(
      { error: 'Failed to save submission' },
      { status: 500 }
    );
  }
}
