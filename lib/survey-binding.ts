import { createHmac } from 'node:crypto';

// Only fresh, server-issued RTC channels can attach a browser's draft to voice tools.
export function surveyBinding(owner: string, channel: string, uid: string, expiry: number) {
  return createHmac('sha256', process.env.NEXT_AGORA_APP_CERTIFICATE!)
    .update(JSON.stringify(['survey-invite', owner, channel, uid, expiry])).digest('hex');
}
