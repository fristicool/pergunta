import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { isAuth0Configured } from '@/lib/auth0';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getCurrentUser();
  return NextResponse.json(
    {
      authenticated: Boolean(user),
      auth0Configured: isAuth0Configured(),
    },
    { status: 200 }
  );
}
