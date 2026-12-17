'use client';

import { type ReactNode } from 'react';
import Image from 'next/image';
import { AudioLines } from 'lucide-react';
import { EMPTY_INSPECTION, type InspectionSnapshot } from '@/lib/inspection';
import type { AgentSignalSnapshot } from '@/lib/agent-signal';
import { getScenarioPresentation } from '@/lib/presentation';
import { FeedbackDrawer, PostCallFeedback } from './DemoFeedback';
import { SurveyPanel, clearSurveyOwner, existingSurveyOwner, surveyOwner, type SurveyStage } from './SurveyPanel';
import { ScenarioIdentity } from './ScenarioIdentity';
import { Dialog } from './ui/dialog';
import { ScenarioFaq } from './ScenarioFaq';
import { ConversationWorkspace } from './ConversationWorkspace';
import { PreCallBuildButton, QuickstartPreCallCard } from './QuickstartPreCallCard';
import { ScenarioInspector } from './ScenarioInspector';
import { DeveloperGuide } from './DeveloperGuide';
import { ConversationPanel } from './agent-ui/conversation-panel';
import { Button } from './ui/button';

import { useState, useRef, Suspense, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import type { RTMClient } from 'agora-rtm';
import type {
  AgoraTokenData,
  ClientStartRequest,
  AgentResponse,
  AgoraRenewalTokens,
} from '../types/conversation';
import { ErrorBoundary } from './ErrorBoundary';
import { LoadingSkeleton } from './LoadingSkeleton';

// Dynamically import the ConversationComponent with ssr disabled
const ConversationComponent = dynamic(() => import('./ConversationComponent'), {
  ssr: false,
});

// Dynamically import AgoraRTCProvider (browser-only).
// The AgoraVoiceAI toolkit is initialized inside ConversationComponent after
// the RTC join succeeds, so this wrapper only needs to provide the RTC client.
const AgoraProvider = dynamic(
  async () => {
    const { AgoraRTCProvider, default: AgoraRTC } =
      await import('agora-rtc-react');
    return {
      default: function AgoraProviders({
        children,
      }: {
        children: React.ReactNode;
      }) {
        // useRef persists across StrictMode's simulated unmount/remount, so only
        // one RTC client is ever created per session (useMemo creates two in StrictMode).
        const clientRef = useRef<ReturnType<
          typeof AgoraRTC.createClient
        > | null>(null);
        if (!clientRef.current) {
          clientRef.current = AgoraRTC.createClient({
            mode: 'rtc',
            codec: 'vp8',
          });
        }
        return (
          <AgoraRTCProvider client={clientRef.current}>
            {children}
          </AgoraRTCProvider>
        );
      },
    };
  },
  { ssr: false },
);

const SESSION_LIMIT_MS = 10 * 60 * 1000;

export default function LandingPage() {
  const [showConversation, setShowConversation] = useState(false);
  const [owner, setOwner] = useState('');
  const [initialRating, setInitialRating] = useState<number>();
  const [surveyStage, setSurveyStage] = useState<SurveyStage>();
  const [error, setError] = useState<string | null>(null);
  const [endedByTimeout, setEndedByTimeout] = useState(false);
  const ui = useScenarioUi();
  const resetSession = ui.reset;
  const startOver = useCallback(() => {
    clearSurveyOwner();
    setOwner('');
    setSurveyStage(undefined);
    setInitialRating(undefined);
    setError(null);
    setEndedByTimeout(false);
    resetSession();
    window.scrollTo(0, 0);
  }, [resetSession]);
  useEffect(() => {
    setOwner(existingSurveyOwner() ?? '');
    if (typeof BroadcastChannel === 'undefined') return;
    const resets = new BroadcastChannel('survey-reset');
    resets.onmessage = startOver;
    return () => resets.close();
  }, [startOver]);
  const openSurvey = (rating?: number) => {
    const key = surveyOwner();
    setInitialRating(rating);
    setOwner(key);
    return key;
  };
  const [buildOpen, setBuildOpen] = useState(false);
  const buildTrigger = useRef<HTMLButtonElement>(null);

  const openBuild: React.MouseEventHandler<HTMLButtonElement> = (event) => {
    buildTrigger.current = event.currentTarget;
    setBuildOpen(true);
  };

  const restoreBuildFocus = (event: Event) => {
    if (buildTrigger.current?.isConnected) {
      event.preventDefault();
      buildTrigger.current.focus();
    }
  };
  const endSession = ui.end;
  const [sessionTimeRemaining, setSessionTimeRemaining] = useState(SESSION_LIMIT_MS / 1000);
  const [ending, setEnding] = useState(false);
  const stopInFlight = useRef(false);
  const [pendingStop, setPendingStop] = useState<string>();

  // Preload heavy modules on mount so they're already cached when the user
  // clicks "Try it Now" — eliminates the ~1.8s dynamic-import delay.
  useEffect(() => {
    import('agora-rtc-react').catch(() => {});
    import('agora-rtm').catch(() => {});
  }, []);
  const [isLoading, setIsLoading] = useState(false);
  const [agoraData, setAgoraData] = useState<AgoraTokenData | null>(null);
  const [rtmClient, setRtmClient] = useState<RTMClient | null>(null);
  const [agentJoinError, setAgentJoinError] = useState(false);
  const callBusy = showConversation || isLoading || ending;
  useEffect(() => {
    if (!callBusy || typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('survey-call');
    const announce = () => channel.postMessage('active');
    channel.onmessage = event => { if (event.data === 'check') announce(); };
    announce();
    return () => {
      channel.postMessage('finished');
      channel.close();
    };
  }, [callBusy]);

  const handleStartConversation = async () => {
    if (stopInFlight.current) return;
    if (isLoading || showConversation) return;
    setEndedByTimeout(false);
    setSessionTimeRemaining(SESSION_LIMIT_MS / 1000);
    setIsLoading(true);
    ui.start();
    setError(null);
    setAgentJoinError(false);

    try {
      // 1. Fetch RTC token + channel
      // console.log('Fetching Agora token...');
      const authorization = 'Bearer ' + openSurvey();
      const agoraResponse = await fetch('/api/generate-agora-token', { headers: { Authorization: authorization }, cache: 'no-store' });
      const responseData = await agoraResponse.json();
      // console.log('Agora token response: uid =', responseData.uid, 'channel =', responseData.channel);

      if (!agoraResponse.ok) {
        throw new Error(
          `Failed to generate Agora token: ${JSON.stringify(responseData)}`,
        );
      }

      // 2. Run agent invite and RTM setup in parallel — both only need the token response.
      //    RTM must be ready before ConversationComponent mounts so AgoraVoiceAI
      //    can subscribe immediately. Agent invite is non-fatal.
      const [agentData, rtm] = await Promise.all([
        // 2a. Start the AI agent
        fetch('/api/invite-agent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: authorization },
          body: JSON.stringify({
            surveyInvite: responseData.surveyInvite,
            requester_id: responseData.uid,
            channel_name: responseData.channel,
          } as ClientStartRequest),
        })
          .then(async (res) => {
            if (!res.ok) {
              setAgentJoinError(true);
              return null;
            }
            const agent = (await res.json()) as AgentResponse;
            if (!agent.agent_uid) setAgentJoinError(true);
            return agent;
          })
          .catch((err) => {
            console.error('Failed to start conversation with agent:', err);
            setAgentJoinError(true);
            return null;
          }),

        // 2b. Set up RTM (dynamically imported to keep it client-only)
        (async () => {
          const { default: AgoraRTM } = await import('agora-rtm');
          const rtm: RTMClient = new AgoraRTM.RTM(
            process.env.NEXT_PUBLIC_AGORA_APP_ID!,
            responseData.uid,
          );
          await rtm.login({ token: responseData.token });
          await rtm.subscribe(responseData.channel);
          // console.log('RTM ready, channel:', responseData.channel);
          return rtm;
        })(),
      ]);

      // 3. All dependencies ready — store state and show conversation
      setRtmClient(rtm);
      setAgoraData({
        ...responseData,
        agentId: agentData?.agent_id,
        agentUid: agentData?.agent_uid,
        surveySync: agentData?.surveySync,
        startedAt: Date.now(),
      });
      setShowConversation(true);
    } catch (err) {
      setError('Could not start the voice survey. Try again or continue in writing.')
      console.error('Error starting conversation:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleTokenWillExpire = useCallback(
    async (uid: string): Promise<AgoraRenewalTokens> => {
      try {
        const channel = agoraData?.channel;
        if (!channel) {
          throw new Error('Missing channel for token renewal');
        }

        // RTC and RTM tokens are renewed independently:
        //   - RTC uses the browser client's assigned UID (passed in from ConversationComponent).
        //   - RTM uses the same UID that was used during RTM login (agoraData.uid).
        // Both are fetched in parallel to stay within the token-expiry grace-period window.
        const [rtcResponse, rtmResponse] = await Promise.all([
          fetch(`/api/generate-agora-token?channel=${channel}&uid=${uid}`),
          fetch(`/api/generate-agora-token?channel=${channel}&uid=${agoraData.uid}`),
        ]);
        const [rtcData, rtmData] = await Promise.all([
          rtcResponse.json(),
          rtmResponse.json(),
        ]);

        if (!rtcResponse.ok || !rtmResponse.ok) {
          throw new Error('Failed to generate renewal tokens');
        }

        return {
          rtcToken: rtcData.token,
          rtmToken: rtmData.token,
        };
      } catch (error) {
        console.error('Error renewing token:', error);
        throw error;
      }
    },
    [agoraData],
  );

  const handleEndConversation = useCallback(async () => {
    if (stopInFlight.current) return;
    stopInFlight.current = true;
    setEnding(true);
    setError(null);
    setPendingStop(undefined);
    if (showConversation) {
      // Disconnect once, before the first network request. A cleanup retry only stops the original agent.
      setShowConversation(false);
      setRtmClient(null);
      setAgoraData(null);
      setEndedByTimeout(agoraData?.startedAt != null &&
        Date.now() - agoraData.startedAt >= SESSION_LIMIT_MS);
      endSession();
      void rtmClient?.logout().catch(() => console.warn('RTM logout failed.'));
    }
    const agent = agoraData?.agentId ?? pendingStop;
    let stopped = false;
    try {
      if (!agent) return;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const response = await fetch('/api/stop-conversation', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ agent_id: agent }), keepalive: true,
            signal: AbortSignal.timeout(8000),
          });
          const result = await response.json();
          if (response.ok && result.success) {
            stopped = true;
            if (!result.cleanupPending) return;
          }
        } catch { /* Retry the original agent only, including after a lost response. */ }
        if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 1000));
      }
      setPendingStop(agent);
      setError(stopped ? 'Call ended. Survey access cleanup is still pending.'
        : 'You disconnected. The server could not confirm that the assistant stopped.');
    } finally {
      setEnding(false);
      stopInFlight.current = false;
    }
  }, [agoraData, rtmClient, endSession, pendingStop, showConversation]);

  useEffect(() => {
    if (!showConversation || agoraData?.startedAt == null) return;

    const deadline = agoraData.startedAt + SESSION_LIMIT_MS;
    const checkDeadline = () => {
      const now = Date.now();
      setSessionTimeRemaining(Math.max(0, Math.ceil((deadline - now) / 1000)));
      if (now < deadline || stopInFlight.current) return;
      void handleEndConversation();
    };
    const timer = window.setInterval(checkDeadline, 1000);
    document.addEventListener('visibilitychange', checkDeadline);
    window.addEventListener('focus', checkDeadline);
    checkDeadline();
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', checkDeadline);
      window.removeEventListener('focus', checkDeadline);
    };
  }, [showConversation, agoraData, handleEndConversation]);

  return (
    <ScenarioShell ui={ui} active={showConversation} loading={isLoading} error={error} disabled={ending} onStart={handleStartConversation} endedByTimeout={endedByTimeout}
      onRetryStop={pendingStop ? handleEndConversation : undefined}
      onBuild={openBuild} buildOpen={buildOpen} onBuildOpenChange={setBuildOpen} onCloseBuildAutoFocus={restoreBuildFocus}
      onText={openSurvey} onNew={startOver} surveyStage={surveyStage}
      business={owner ? <SurveyPanel key={owner} owner={owner} initialRating={initialRating}
        rtm={agoraData?.surveySync ? rtmClient : null}
        channel={agoraData?.surveySync ? agoraData.channel : undefined}
        stream={agoraData?.surveySync === 'stream'}
        speaking={agoraData?.surveySync === 'turn' && ui.activity.state === 'speaking'}
        turn={agoraData?.surveySync ? ui.inspection.turns.at(-1)?.turnId : undefined}
        active={showConversation} onStage={setSurveyStage} /> : null}
    >
      {agentJoinError && <p role="alert">The assistant could not connect. End this session and try again.</p>}
      {error && <p className="demo-workspace-fallback" role="alert">{error}</p>}
      {showConversation && agoraData && rtmClient && <Suspense fallback={<LoadingSkeleton />}><ErrorBoundary><AgoraProvider>
        <ConversationComponent agoraData={agoraData} rtmClient={rtmClient} onTokenWillExpire={handleTokenWillExpire} onEndConversation={handleEndConversation}
          onBuild={openBuild}
          onActivityChange={ui.setActivity} onInspectionChange={ui.setInspection} ending={ending} sessionTimeRemaining={sessionTimeRemaining}
          startupError={agentJoinError ? "The assistant could not connect. End this session and try again." : undefined} />
      </AgoraProvider></ErrorBoundary></Suspense>}
    </ScenarioShell>
  );
}


function useScenarioUi() {
  const [activity, setActivity] = useState<AgentSignalSnapshot>({ state: 'idle', micEnabled: false });
  const [inspection, setInspection] = useState<InspectionSnapshot>(EMPTY_INSPECTION);
  const [outcome, setOutcome] = useState('');
  const start = useCallback(() => {
    setActivity({ state: 'connecting', micEnabled: false });
    setInspection({ ...EMPTY_INSPECTION, lifecycle: 'starting', startedAt: Date.now() });
    setOutcome('');
  }, []);
  const end = useCallback(() => {
    setActivity({ state: 'ended', micEnabled: false });
    setInspection(previous => ({ ...previous, lifecycle: 'ended', endedAt: Date.now(), agentState: 'ended', microphoneState: null, transport: 'DISCONNECTED' }));
  }, []);
  const reset = useCallback(() => {
    setActivity({ state: 'idle', micEnabled: false });
    setInspection(EMPTY_INSPECTION);
    setOutcome('');
  }, []);
  return { activity, setActivity, inspection, setInspection, outcome, setOutcome, start, end, reset };
}

type ScenarioUi = ReturnType<typeof useScenarioUi>;

function ScenarioShell({ ui, active, loading, error, disabled = false, onStart, onRetryStop, onBuild, buildOpen, onBuildOpenChange, onCloseBuildAutoFocus, children, business, onText, onNew, surveyStage, endedByTimeout = false }: {
  ui: ScenarioUi;
  active: boolean;
  loading: boolean;
  error: string | null;
  disabled?: boolean;
  onStart: () => void;
  onRetryStop?: () => void;
  onBuild: React.MouseEventHandler<HTMLButtonElement>;
  buildOpen: boolean;
  onBuildOpenChange: (open: boolean) => void;
  onCloseBuildAutoFocus: (event: Event) => void;
  children: ReactNode;
  business?: ReactNode;
  onText: (rating?: number) => void;
  onNew: () => void;
  surveyStage?: SurveyStage;
  endedByTimeout?: boolean;
}) {
  const scenario = getScenarioPresentation();
  const [feedbackPlacement, setFeedbackPlacement] = useState<'pre_call' | 'header' | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const submitted = surveyStage === 'submitted';
  const activity: AgentSignalSnapshot = !active && error && !onRetryStop
    ? { state: 'error', micEnabled: false }
    : loading ? { state: 'connecting', micEnabled: false } : ui.activity;
  const inspection: InspectionSnapshot = !active && error && !onRetryStop
    ? { ...ui.inspection, lifecycle: 'error', agentState: 'error', events: [...ui.inspection.events, { id: 'session-error', time: ui.inspection.startedAt ?? 0, kind: 'error', label: 'Session needs attention', detail: error }] }
    : ui.inspection;
  return (
    <div className="demo-shell">
      <Dialog>
        <ScenarioIdentity
          scenario={scenario}
          onInspect={() => setInspectorOpen(true)}
          onFeedback={() => setFeedbackPlacement('header')}
        />
        <ScenarioFaq />
      </Dialog>
      <Dialog open={feedbackPlacement !== null} onOpenChange={open => { if (!open) setFeedbackPlacement(null); }}>
        {feedbackPlacement ? <FeedbackDrawer placement={feedbackPlacement} hadSession={active || inspection.lifecycle === 'ended'} /> : null}
      </Dialog>
      <ConversationWorkspace scenario={scenario} activity={activity} inspection={inspection}>
        {business}
        {business && !active && !submitted && inspection.lifecycle !== 'ended' &&
          <div className="survey-start">
            <Image src="/survey-guide.webp" alt="" width={224} height={224} />
            <Button disabled={!surveyStage || loading || disabled} aria-busy={loading} onClick={onStart}>
              <AudioLines />{loading ? 'Connecting…' : scenario.startLabel}
            </Button>
            <PreCallBuildButton onBuild={onBuild} />
            {error && <p role="alert">{error}</p>}
          </div>}
        {active ? children : inspection.lifecycle === 'ended' ? (
          <section className="demo-session demo-session-ended">
            <div className="demo-session-heading">
              <div>
                <h2>Session ended.</h2>
                {endedByTimeout && (
                  <p className="demo-note" role="status">
                    Your 10-minute session has ended.{!submitted && ' Start again to continue.'}
                  </p>
                )}
              </div>
            </div>
            {onRetryStop && <p role="alert">{error}</p>}
            <div className="demo-ended-actions">
              {onRetryStop && <Button onClick={onRetryStop}>Retry cleanup</Button>}
              <Button variant="outline" disabled={disabled || loading || !!onRetryStop} onClick={submitted ? onNew : onStart}>Start again</Button>
              <Button onClick={onBuild}>Build Now</Button>
            </div>
            <ConversationPanel id="last-session-transcript" name={scenario.name} messages={inspection.messages} pending={false} voiceState="ended" className="demo-conversation" />
            <PostCallFeedback />
          </section>
        ) : submitted ? (
          <div className="survey-actions">
            <Button variant="outline" disabled={loading || disabled} onClick={onNew}>Start a new response</Button>
            <PreCallBuildButton onBuild={onBuild} />
          </div>
        ) : business ? null : (
          <QuickstartPreCallCard onText={onText} scenario={scenario} isLoading={loading} disabled={disabled} error={error} onStart={onStart} onBuild={onBuild} onRequestUseCase={() => setFeedbackPlacement('pre_call')} />
        )}
      </ConversationWorkspace>
      <ScenarioInspector scenario={scenario} snapshot={inspection} outcome={ui.outcome} onOutcomeChange={ui.setOutcome} open={inspectorOpen} onOpenChange={setInspectorOpen} />
      <DeveloperGuide scenario={scenario} open={buildOpen} onOpenChange={onBuildOpenChange} onCloseAutoFocus={onCloseBuildAutoFocus} />
    </div>
  );
}
