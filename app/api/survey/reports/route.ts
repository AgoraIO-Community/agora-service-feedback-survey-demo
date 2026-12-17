import { createHash, timingSafeEqual } from 'node:crypto';
import { bearer } from '@/lib/survey-http';
import { hasActiveVoice, resetVisitor, surveyReports } from '@/lib/survey-store';
import { liveDemo, visitorFor } from '@/lib/survey-visitor';
import { addSamples } from '@/lib/survey-samples';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store' };
const digest = (text: string) => createHash('sha256').update(text).digest('hex');

export async function POST(request: Request) {
  const visitor = visitorFor(request);
  if (liveDemo()) {
    if (!visitor) return Response.json({ error: 'Session expired. Reload this page.' }, { status: 401, headers });
  } else {
    const token = process.env.SURVEY_REPORT_TOKEN?.trim();
    if (!token) return Response.json({ error: 'Reports are disabled. Configure SURVEY_REPORT_TOKEN on the server.' }, { status: 503, headers });
    if (!timingSafeEqual(Buffer.from(digest(bearer(request))), Buffer.from(digest(token))))
      return Response.json({ error: 'Enter a valid report key.' }, { status: 401, headers });
  }
  try {
    const { currentVersion, versions } = await surveyReports(visitor);
    const voiceActive = visitor ? await hasActiveVoice(visitor) : false;
    return Response.json({
      source: 'Sandbox', voiceActive, currentVersion,
      versions: visitor ? addSamples(versions) : versions,
      visitorVersions: visitor ? versions : undefined,
    }, { headers });
  } catch {
    return Response.json({ error: 'Reports are temporarily unavailable.' }, { status: 503, headers });
  }
}

export async function DELETE(request: Request) {
  const visitor = visitorFor(request);
  if (!visitor || request.headers.get('x-survey-reset') !== 'confirm')
    return Response.json({ error: 'Reload before resetting.' }, { status: 403, headers });
  try {
    if (!await resetVisitor(visitor)) {
      return Response.json({ error: 'End the voice session before resetting the demo.' }, { status: 409, headers });
    }
    return Response.json({ reset: true }, { headers });
  } catch {
    return Response.json({ error: 'Reset unavailable. Please try again.' }, { status: 503, headers });
  }
}
