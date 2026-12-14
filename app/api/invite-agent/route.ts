import { randomInt } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  AgoraClient,
  Agent,
  Area,
  DeepgramSTT,
  MiniMaxTTS,
  OpenAI,
} from 'agora-agents';
import { ConvoAITokenBuilder } from 'agora-token';
import { ClientStartRequest, AgentResponse } from '@/types/conversation';
import { TOKEN_LIFETIME_SECONDS } from '@/lib/agora';
import { RUNTIME_PROFILE } from '@/lib/runtime-profile';
import { getScenarioConfig, getScenarioPrompt } from '@/lib/agent-config';
import { surveyBinding } from '@/lib/survey-binding';
import { bindAgent, discardTicket, ownerDraft, issueVoiceTicket, readSurvey } from '@/lib/survey-store';
import { visitorFor, liveDemo } from '@/lib/survey-visitor';
import { canNotifySurvey, localStream } from '@/lib/survey-notify';
import { bearer } from '@/lib/survey-http';
import { getScenarioTools } from '@/lib/agent-tools';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export async function POST(request: NextRequest) {
  let ticket: string | undefined;
  try {
    // --- 1. Parse request ---

    const body: ClientStartRequest = await request.json();
    const { requester_id, channel_name } = body;

    // Validate required env vars on first request so misconfiguration surfaces
    // with a clear error message rather than a silent failure.
    const appId = requireEnv('NEXT_PUBLIC_AGORA_APP_ID');
    const appCertificate = requireEnv('NEXT_AGORA_APP_CERTIFICATE');

    if (!channel_name || !requester_id) {
      return NextResponse.json(
        { error: 'channel_name and requester_id are required' },
        { status: 400 },
      );
    }

    // --- 2. Build and start the agent ---

    // AgoraClient authenticates API calls to the Agora Conversational AI service.
    // area: change to Area.EU or Area.AP for European or Asia-Pacific deployments.
    const scenario = getScenarioConfig();
    const owner = bearer(request);
    const endpoint = process.env.SURVEY_TOOL_ORIGIN;
    let scenarioTools = getScenarioTools();
    if (owner && (endpoint || liveDemo())) {
      const origin = endpoint ? new URL(endpoint) : undefined;
      if (origin && origin.protocol !== 'https:') throw new Error('Survey tools require HTTPS.');
      const binding = body.surveyInvite;
      if (!binding || !Number.isSafeInteger(binding.expiry) || binding.expiry < Date.now() ||
          binding.proof !== surveyBinding(owner, channel_name, String(requester_id), binding.expiry))
        return NextResponse.json({ error: 'Restart voice to renew survey access.' }, { status: 403 });
      const visitor = visitorFor(request);
      if (liveDemo() && !visitor) return NextResponse.json({ error: 'Reload to start a new session.' }, { status: 401 });
      const draft = await ownerDraft(owner, true, visitor);
      ticket = await issueVoiceTicket(draft, channel_name);
      // The live demo also protects a call without hosted tools against Reset.
      if (origin) scenarioTools = getScenarioTools({ origin: origin.origin, ticket, draftId: draft, definition: (await readSurvey(draft)).definition });
    }
    const toolsEnabled = scenarioTools.length > 0;
    const greeting = toolsEnabled ? scenario.greeting : 'Would you like to talk through your feedback? You can save and submit your answers using the questionnaire on screen.';

    // RTM identities span channels under one App ID. Browser UIDs are below 10,000,000.
    let agentUid: string;
    do {
      agentUid = String(randomInt(10_000_000, 0x8000_0000));
    } while (Number(agentUid) === Number(requester_id));

    // The explicit builder avoids the SDK 2.14 / agora-token 2.0.7
    // positional-argument mismatch that otherwise creates a one-second token.
    const token = ConvoAITokenBuilder.buildToken(
      appId, appCertificate, channel_name, agentUid,
      TOKEN_LIFETIME_SECONDS, TOKEN_LIFETIME_SECONDS,
    );
    const client = new AgoraClient({
      area: Area.US,
      appId,
      appCertificate,
      authToken: token,
    });

    // Pipeline: Deepgram (reseller) STT → OpenAI (reseller) LLM → MiniMax (reseller) TTS.
    // Omit vendor API keys for supported models — AgentKit infers reseller presets on start (see Agora Console / billing).
    const agent = new Agent({
      client,
      instructions: getScenarioPrompt(scenario.id, toolsEnabled),
      greeting,
      failureMessage: 'Please wait a moment.',
      maxHistory: 50,
      // VAD controls how the agent detects the start and end of a user's turn.
      turnDetection: {
        config: {
          speech_threshold: 0.5,
          start_of_speech: {
            mode: 'vad',
            vad_config: {
              interrupt_duration_ms: 160, // ms of speech before interruption triggers
              prefix_padding_ms: 300, // audio captured before speech is detected
            },
          },
          end_of_speech: {
            mode: 'vad',
            vad_config: {
              silence_duration_ms: 480, // ms of silence before turn ends
            },
          },
        },
      },
      // RTM is required for transcript events in the browser client.
      // Only scoped sessions with a configured hosted endpoint receive survey tools.
      advancedFeatures: { enable_rtm: true, enable_tools: toolsEnabled },
      // Required for browser RTM events:
      // - data_channel: 'rtm' enables RTM delivery path for state/metrics/errors
      // - enable_error_message emits AGENT_ERROR payloads
      // - enable_metrics emits AGENT_METRICS latency payloads
      parameters: {
        // web client → ultra-low-latency chorus profile
        audio_scenario: 'chorus',
        data_channel: 'rtm',
        enable_error_message: true,
        enable_metrics: true,
      },
    })
      .withStt(
        new DeepgramSTT({
          model: RUNTIME_PROFILE.recognition.model,
          language: RUNTIME_PROFILE.recognition.language,
        }),
        // BYOK: uncomment the following block and set NEXT_DEEPGRAM_API_KEY
        // new DeepgramSTT({
        //   apiKey: requireEnv('NEXT_DEEPGRAM_API_KEY'),
        //   model: 'nova-3',
        //   language: 'en',
        // }),
      )
      .withLlm(
        new OpenAI({
          model: RUNTIME_PROFILE.reasoning.model,
          greetingMessage: greeting,
          failureMessage: 'Please wait a moment.',
          maxHistory: 50,
          tools: scenarioTools.length > 0 ? scenarioTools : undefined,
          params: {
            max_tokens: 1024,
            temperature: toolsEnabled ? 0.2 : 0.7,
            ...(toolsEnabled ? { parallel_tool_calls: false } : {}),
            top_p: 0.95,
          },
        }),
        // BYOK: uncomment the following block and set NEXT_LLM_API_KEY and NEXT_LLM_URL
        // new OpenAI({
        //   apiKey: requireEnv('NEXT_LLM_API_KEY'),
        //   url: requireEnv('NEXT_LLM_URL'),
        //   model: 'gpt-4o-mini',
        //   greetingMessage: greeting,
        //   failureMessage: 'Please wait a moment.',
        //   maxHistory: 15,
        //   maxTokens: 1024,
        //   temperature: 0.7,
        //   topP: 0.95,
        // }),
      )
      .withTts(
        new MiniMaxTTS({
          model: RUNTIME_PROFILE.synthesis.model,
          voiceId: RUNTIME_PROFILE.synthesis.voice,
        }),
        // BYOK — ElevenLabs (set NEXT_ELEVENLABS_API_KEY; optional NEXT_ELEVENLABS_VOICE_ID)
        // new (await import('agora-agents')).ElevenLabsTTS({
        //   key: requireEnv('NEXT_ELEVENLABS_API_KEY'),
        //   modelId: 'eleven_flash_v2_5',
        //   voiceId: process.env.NEXT_ELEVENLABS_VOICE_ID ?? 'pNInz6obpgDQGcFmaJgB',
        //   sampleRate: 24000,
        // }),
      );

    // remoteUids restricts the agent to only process audio from this user
    const session = agent.createSession({
      channel: channel_name,
      token,
      agentUid,
      remoteUids: [requester_id],
      idleTimeout: 30,
      expiresIn: TOKEN_LIFETIME_SECONDS,
      debug: false, // enable debug to show restful API calls in the console
    });

    const agentId = await session.start();
    if (ticket) {
      try { await bindAgent(ticket, agentId); }
      catch (error) {
        await client.stopAgent(agentId).catch(() => {});
        throw error;
      }
    }

    return NextResponse.json({
      agent_id: agentId,
      agent_uid: agentUid,
      surveySync: toolsEnabled ? (canNotifySurvey() ? 'rtm' : localStream() ? 'stream' : 'turn') : undefined,
      create_ts: Math.floor(Date.now() / 1000),
      state: 'RUNNING',
    } as AgentResponse);
  } catch {
    if (ticket) await discardTicket(ticket).catch(() => {});
    // SDK errors may contain the serialized tool headers.
    return NextResponse.json({ error: 'Failed to start conversation' }, { status: 500 });
  }
}
