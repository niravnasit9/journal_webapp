import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  
  // Get the role cookie set during login
  const role = request.cookies.get('userRole')?.value;
  
  // Landing page, pricing & PWA static files - completely open
  if (
    pathname === '/' ||
    pathname === '/pricing' ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/sw.js' ||
    pathname === '/icon-192.png' ||
    pathname === '/icon-512.png' ||
    pathname === '/badge-96.png' ||
    pathname === '/icon.svg'
  ) {
    return NextResponse.next();
  }

  // Auth routes - redirect if already logged in
  if (pathname === '/login' || pathname === '/register') {
    if (role === 'admin') {
      return NextResponse.redirect(new URL('/admin/dashboard', request.url));
    } else if (role === 'user') {
      return NextResponse.redirect(new URL('/dashboard', request.url));
    }
    return NextResponse.next();
  }

  if (
    pathname.startsWith('/strategy/') ||
    pathname.startsWith('/trade/') ||
    pathname.startsWith('/trader/') ||
    pathname.startsWith('/checkout/') ||
    pathname === '/verify-email'
  ) {
    return NextResponse.next();
  }

  // Protect all other routes - redirect to register if no valid role
  if (!role || role === 'null' || role === 'undefined' || role === '') {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  // Admin routes - only admins allowed
  if (pathname.startsWith('/admin')) {
    if (role !== 'admin') {
      return NextResponse.redirect(new URL('/dashboard', request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    '/((?!api|_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|icon-192.png|icon-512.png|badge-96.png|icon.svg).*)',
  ],
};
