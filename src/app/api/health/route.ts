import { NextResponse } from 'next/server';
import { checkDatabaseHealth } from '@/db';
import { isAuth0Configured } from '@/lib/auth0';
import { isEncryptionConfigured } from '@/lib/crypto';
import { isR2Configured } from '@/lib/r2';

export const dynamic = 'force-dynamic';

export async function GET() {
  const db = await checkDatabaseHealth();

  return NextResponse.json(
    {
      ok: db.ok,
      db: db.mode,
      latencyMs: db.latencyMs,
      ...(db.error ? { dbError: db.error } : {}),
      auth0Configured: isAuth0Configured(),
      r2Configured: isR2Configured(),
      encryptionEnabled: isEncryptionConfigured(),
      timestamp: new Date().toISOString(),
    },
    { status: db.ok ? 200 : 503 }
  );
}
