import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

export const liveDemo = () => process.env.SURVEY_MODE === 'live';
export const visitorCookie = 'survey-visitor';
export const lifetime = 86400;
export type Visitor = { id: string; expires: number };

function sign(value: string) {
  return createHmac('sha256', process.env.SURVEY_COOKIE_SECRET || process.env.NEXT_AGORA_APP_CERTIFICATE!)
    .update('survey-visitor:' + value).digest('hex');
}

export function newVisitor() {
  const value = randomUUID() + '.' + (Date.now() + lifetime * 1000);
  return value + '.' + sign(value);
}

export function visitorFor(request: Request): Visitor | undefined {
  if (!liveDemo()) return;
  const token = request.headers.get('cookie')?.match(/(?:^|;\s*)survey-visitor=([^;]+)/)?.[1];
  if (!token) return;
  const [id, expiry, proof, extra] = token.split('.');
  if (extra !== undefined || !/^[a-f0-9]{64}$/.test(proof ?? '') || Number(expiry) <= Date.now()) return;
  if (!timingSafeEqual(Buffer.from(sign(id + '.' + expiry)), Buffer.from(proof))) return;
  return { id: createHash('sha256').update(id).digest('hex'), expires: Number(expiry) };
}
