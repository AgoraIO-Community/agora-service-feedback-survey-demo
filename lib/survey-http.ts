import { visitorFor, liveDemo } from './survey-visitor';
import { notifySurvey } from './survey-notify';
import { NextResponse } from 'next/server';
import { ownerDraft, readSurvey, surveyAction, SurveyError } from './survey-store';

export function bearer(request: Request) {
  return request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1] ?? '';
}

export async function handleSurvey(request: Request, voice = false) {
  const headers = { 'Cache-Control': 'private, no-store' };
  try {
    const token = bearer(request);
    if (!token) throw new SurveyError(401, 'Survey access is required.');
    const input = await request.json().catch(() => null);
    if (!input || typeof input !== 'object' || Array.isArray(input))
      throw new SurveyError(400, 'Expected a survey action.');
    const visitor = voice ? undefined : visitorFor(request);
    if (!voice && liveDemo() && !visitor) throw new SurveyError(401, 'Demo session expired. Reload to start again.');
    const opening = !voice && input.action === 'open';
    const id = voice ? '' : await ownerDraft(token, opening, visitor);
    if (opening) return NextResponse.json(await readSurvey(id), { headers });
    const { state, channel, conflict } = await surveyAction(id, input, voice ? token : undefined);
    if (channel && input.action !== 'get_survey_definition') await notifySurvey(channel, state);
    if (conflict) throw conflict;
    return NextResponse.json(state, { headers });
  } catch (error) {
    const known = error instanceof SurveyError;
    return NextResponse.json({ error: known ? error.message : 'Survey storage unavailable. Retry shortly.' },
      { status: known ? error.status : 503, headers });
  }
}
