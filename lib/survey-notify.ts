import { EventEmitter } from 'node:events';
import type { SurveyState } from './survey';

// A local SQLite deployment has a single process. Keep the stream isolated by draft.
const local = globalThis as typeof globalThis & { surveyChanges?: EventEmitter };
export const surveyChanges = local.surveyChanges ??= new EventEmitter();
export const localStream = () => !process.env.VERCEL && !process.env.TURSO_DATABASE_URL && !canNotifySurvey();

export function canNotifySurvey() {
  return Boolean(process.env.AGORA_CUSTOMER_ID && process.env.AGORA_CUSTOMER_SECRET && process.env.NEXT_PUBLIC_AGORA_APP_ID);
}

// The browser already subscribes to this call's channel. Only publish an invalidation.
export async function notifySurvey(channel: string, state: SurveyState) {
  if (localStream()) surveyChanges.emit(state.draft_id);
  if (!channel || !canNotifySurvey()) return;
  const app = encodeURIComponent(process.env.NEXT_PUBLIC_AGORA_APP_ID!);
  const auth = Buffer.from(process.env.AGORA_CUSTOMER_ID + ':' + process.env.AGORA_CUSTOMER_SECRET).toString('base64');
  const stage = state.receipt ? 'submitted' : state.confirmation_id ? 'review' : 'draft';
  try {
    const response = await fetch('https://api.agora.io/dev/v2/project/' + app + '/rtm/users/survey-server/channel_messages', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(1500),
      headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel_name: channel,
        payload: JSON.stringify({ type: 'survey.changed', revision: state.revision, stage }),
      }),
    });
    if (response.ok && (await response.json()).result === 'success') return;
  } catch { /* The database transaction has already committed. */ }
  console.warn('Survey notification unavailable. Reconnect or reopen the survey to refresh it.');
}
