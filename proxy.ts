import { NextResponse, type NextRequest } from 'next/server';
import { visitorCookie, visitorFor, newVisitor, lifetime, liveDemo } from '@/lib/survey-visitor';

export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  if (liveDemo() && !visitorFor(request)) {
    response.cookies.set(visitorCookie, newVisitor(), {
      httpOnly: true, sameSite: 'lax', path: '/', secure: request.nextUrl.protocol === 'https:', maxAge: lifetime,
    });
    response.headers.set('Cache-Control', 'private, no-store');
  }
  return response;
}
export const config = { matcher: ['/', '/reports'] };
