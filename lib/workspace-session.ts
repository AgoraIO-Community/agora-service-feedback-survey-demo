import { createHash, randomBytes } from 'node:crypto';
import type { NextRequest, NextResponse } from 'next/server';

const COOKIE_NAME = 'agora-workspace-09';
const COOKIE_FORMAT = /^[A-Za-z0-9_-]{43}$/;

// Keep the anonymous browser capability separate from RTC user and tool IDs.
export function getWorkspaceSession(request: NextRequest) {
  const existing = request.cookies.get(COOKIE_NAME)?.value;
  const hasCookie = Boolean(existing && COOKIE_FORMAT.test(existing));
  const capability = hasCookie && existing ? existing : randomBytes(32).toString('base64url');
  const participantId = createHash('sha256').update(capability).digest('hex');

  return {
    participantId,
    hasCookie,
    apply(response: NextResponse) {
      response.headers.set('Cache-Control', 'private, no-store');
      if (!hasCookie) {
        response.cookies.set(COOKIE_NAME, capability, {
          httpOnly: true,
          sameSite: 'lax',
          secure: request.nextUrl.protocol === 'https:',
          path: '/',
          maxAge: 30 * 24 * 60 * 60,
        });
      }
      return response;
    },
  };
}
