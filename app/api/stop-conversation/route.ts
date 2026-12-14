import { liveDemo } from '@/lib/survey-visitor';
import { endVoice } from '@/lib/survey-store';
import { NextResponse } from 'next/server';
import { AgoraClient, Area } from 'agora-agents';
import { ConvoAITokenBuilder } from 'agora-token';
import { TOKEN_LIFETIME_SECONDS } from '@/lib/agora';
import { StopConversationRequest } from '@/types/conversation';

function isAgentAlreadyStoppingOrStopped(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;

  const maybeErr = error as {
    statusCode?: number;
    body?: { detail?: string; reason?: string };
    message?: string;
  };

  const statusCode = maybeErr.statusCode;
  const reason = maybeErr.body?.reason?.toLowerCase();
  const detail = maybeErr.body?.detail?.toLowerCase() ?? maybeErr.message?.toLowerCase() ?? '';

  if (statusCode === 404) return true;
  if (reason === 'invalidrequest' && detail.includes('already in the process of shutting down')) {
    return true;
  }
  return false;
}

export async function POST(request: Request) {
  try {
    const body: StopConversationRequest = await request.json();
    const { agent_id } = body;

    if (!agent_id) {
      return NextResponse.json(
        { error: 'agent_id is required' },
        { status: 400 },
      );
    }

    const appId = process.env.NEXT_PUBLIC_AGORA_APP_ID;
    const appCertificate = process.env.NEXT_AGORA_APP_CERTIFICATE;
    if (!appId || !appCertificate) {
      throw new Error(
        'Missing Agora configuration. Set NEXT_PUBLIC_AGORA_APP_ID and NEXT_AGORA_APP_CERTIFICATE.',
      );
    }

    // area: change to Area.EU or Area.AP for European or Asia-Pacific deployments.
    const client = new AgoraClient({
      area: Area.US,
      appId,
      appCertificate,
      authToken: ConvoAITokenBuilder.buildToken(
        appId, appCertificate, 'stop', '0',
        TOKEN_LIFETIME_SECONDS, TOKEN_LIFETIME_SECONDS,
      ),
    });
    // Start both operations independently. A failed ticket cleanup must never
    // prevent sending the stop request, and a failed stop must not skip revocation.
    const [stop, revoke] = await Promise.allSettled([
      client.stopAgent(agent_id),
      process.env.SURVEY_TOOL_ORIGIN || liveDemo() ? endVoice(agent_id) : Promise.resolve(),
    ]);
    const cleanupPending = revoke.status === 'rejected';
    if (cleanupPending) console.warn('Survey ticket revocation pending. Retry the stop request.');
    if (stop.status === 'rejected') {
      if (!isAgentAlreadyStoppingOrStopped(stop.reason)) throw stop.reason;
      return NextResponse.json({ success: true, state: 'already-stopping', cleanupPending });
    }
    return NextResponse.json({ success: true, cleanupPending });
  } catch {
    return NextResponse.json({ error: 'Failed to stop conversation' }, { status: 500 });
  }
}
