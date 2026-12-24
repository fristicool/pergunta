import { NextResponse } from 'next/server';
import {
  getPlatformAdminOverview,
  listAllWorkspacesForAdmin,
} from '@/db/queries';
import {
  getPlatformAdminDiagnostics,
  requirePlatformAdmin,
} from '@/lib/admin';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const admin = await requirePlatformAdmin();
  if (!admin.ok) return admin.response;

  const url = new URL(request.url);
  const search = url.searchParams.get('q') ?? undefined;
  const plan = url.searchParams.get('plan') ?? undefined;

  const [overview, workspaces, diagnostics] = await Promise.all([
    getPlatformAdminOverview(),
    listAllWorkspacesForAdmin({ search, plan }),
    getPlatformAdminDiagnostics(),
  ]);

  return NextResponse.json(
    {
      overview,
      workspaces,
      diagnostics,
    },
    { status: 200 }
  );
}
