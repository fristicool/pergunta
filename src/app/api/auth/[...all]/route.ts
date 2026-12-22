import { toNextJsHandler } from 'better-auth/next-js';
import { getBetterAuth } from '@/lib/better-auth';

export const dynamic = 'force-dynamic';

async function handle(request: Request): Promise<Response> {
  const auth = await getBetterAuth();
  const handlers = toNextJsHandler(auth);
  if (request.method === 'POST') return handlers.POST(request);
  if (request.method === 'PATCH') return handlers.PATCH(request);
  if (request.method === 'PUT') return handlers.PUT(request);
  if (request.method === 'DELETE') return handlers.DELETE(request);
  return handlers.GET(request);
}

export { handle as GET, handle as POST, handle as PATCH, handle as PUT, handle as DELETE };
