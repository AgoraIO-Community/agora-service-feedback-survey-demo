import type { RTMClient, RTMEvents } from 'agora-rtm';
import type { SurveyState } from './survey';

// Review and submission can advance without changing the answer revision.
export function surveyOrder(state: SurveyState) {
  return state.revision * 3 + (state.receipt ? 2 : state.confirmation_id ? 1 : 0);
}

export function listenForSurvey(client: RTMClient, channel: string, refresh: (order?: number) => void) {
  const message = (event: RTMEvents.MessageEvent) => {
    if (event.channelName !== channel || event.publisher !== 'survey-server') return;
    const text = typeof event.message === 'string' ? event.message : new TextDecoder().decode(event.message);
    let change;
    try { change = JSON.parse(text); } catch { return; }
    if (change?.type !== 'survey.changed' || !Number.isSafeInteger(change.revision) || change.revision < 0) return;
    const stage = ['draft', 'review', 'submitted'].indexOf(change.stage);
    if (stage >= 0) refresh(change.revision * 3 + stage);
  };
  const connected = (event: RTMEvents.LinkStateEvent) => {
    if (event.currentState === 'CONNECTED' && event.previousState !== 'CONNECTED') refresh();
  };
  client.addEventListener('message', message);
  client.addEventListener('linkState', connected);
  return () => {
    client.removeEventListener('message', message);
    client.removeEventListener('linkState', connected);
  };
}
