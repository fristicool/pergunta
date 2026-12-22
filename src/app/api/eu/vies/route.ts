import { NextResponse } from 'next/server';
import { z } from 'zod';
import { checkEuViesVat, EU_MEMBER_STATES } from '@/lib/eu-vies';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { parseJsonBody, validationErrorResponse } from '../../_lib';

export const dynamic = 'force-dynamic';

const viesInputSchema = z.object({
  vatNumber: z.string().trim().min(1, 'VAT number is required').max(40),
  sellerCountry: z.string().trim().max(4).optional(),
});

export async function POST(request: Request) {
  const rate = checkRateLimit(request, 'eu-vies', {
    limit: 30,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }

  const parsed = await parseJsonBody(request);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error },
      { status: parsed.status }
    );
  }

  const validated = viesInputSchema.safeParse(parsed.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const sellerCountry = validated.data.sellerCountry?.trim().toUpperCase();
  if (sellerCountry) {
    const mapped = sellerCountry === 'GR' ? 'EL' : sellerCountry;
    if (!EU_MEMBER_STATES[mapped]) {
      return NextResponse.json(
        { error: `Invalid EU sellerCountry code: ${sellerCountry}` },
        { status: 400 }
      );
    }
  }

  const result = await checkEuViesVat(validated.data.vatNumber, {
    sellerCountry,
  });

  return NextResponse.json(result, { status: 200 });
}
