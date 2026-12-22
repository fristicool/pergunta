import { NextResponse, type NextRequest } from 'next/server';
import { getAuth0Client, isAuth0Configured } from '@/lib/auth0';

export async function proxy(request: NextRequest) {
  if (!isAuth0Configured()) {
    if (request.nextUrl.pathname.startsWith('/auth/')) {
      return NextResponse.redirect(new URL('/', request.url));
    }
    return NextResponse.next();
  }

  const auth0 = getAuth0Client();
  if (!auth0) {
    return NextResponse.next();
  }

  return await auth0.middleware(request);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|api/auth|embed\\.js|favicon.ico|icon\\.svg|icon|apple-icon|opengraph-image|twitter-image|manifest\\.webmanifest|icon-192\\.png|icon-512\\.png|brand/|sitemap.xml|robots.txt|llms.txt|llms-full.txt).*)',
  ],
};
