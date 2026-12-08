import crypto from 'node:crypto';

export const DEMO_SESSION_HEADER = 'x-demo-session';

const DEV_FALLBACK_SECRET = '09-customer-survey-dev-sandbox-secret';

export interface DemoSessionScope {
  channelName: string;
  requesterId: string;
  issuedAt: number;
}

function getSessionSecret(explicitSecret?: string): string {
  return (
    explicitSecret?.trim() ||
    process.env.NEXT_AGORA_APP_CERTIFICATE?.trim() ||
    DEV_FALLBACK_SECRET
  );
}

function signPayload(encodedPayload: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
}

export function signDemoSessionToken(options: {
  channelName: string;
  requesterId: string;
  secret?: string;
}): string {
  const payload: DemoSessionScope = {
    channelName: options.channelName,
    requesterId: options.requesterId,
    issuedAt: Date.now(),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url',
  );
  const signature = signPayload(
    encodedPayload,
    getSessionSecret(options.secret),
  );
  return `${encodedPayload}.${signature}`;
}

export function verifyDemoSessionToken(
  token: string | null | undefined,
  explicitSecret?: string,
): DemoSessionScope | null {
  if (!token || typeof token !== 'string') {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [encodedPayload, providedSignature] = parts;
  if (!encodedPayload || !providedSignature) {
    return null;
  }

  const expectedSignature = signPayload(
    encodedPayload,
    getSessionSecret(explicitSecret),
  );
  const providedBuf = Buffer.from(providedSignature, 'utf8');
  const expectedBuf = Buffer.from(expectedSignature, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8'),
    ) as Partial<DemoSessionScope>;
    if (
      typeof parsed.channelName !== 'string' ||
      !parsed.channelName.trim() ||
      typeof parsed.requesterId !== 'string' ||
      !parsed.requesterId.trim() ||
      typeof parsed.issuedAt !== 'number'
    ) {
      return null;
    }
    return {
      channelName: parsed.channelName,
      requesterId: parsed.requesterId,
      issuedAt: parsed.issuedAt,
    };
  } catch {
    return null;
  }
}
