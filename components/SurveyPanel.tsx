'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { questionLabel, type Answer, type Question, type SurveyState } from '@/lib/survey';
import type { RTMClient } from 'agora-rtm';
import { listenForSurvey, surveyOrder } from '@/lib/survey-sync';
import { Button } from './ui/button';
import { RatingFace } from './RatingFace';
import { Check, CircleCheck, PencilLine, PhoneOff, SkipForward } from 'lucide-react';

const storageKey = 'service-feedback-draft';
export function surveyOwner() {
  const key = existingSurveyOwner() || crypto.randomUUID();
  sessionStorage.setItem(storageKey, key);
  return key;
}

export function clearSurveyOwner() { sessionStorage.removeItem(storageKey); }

const consentLabels = { granted: 'Allowed', declined: 'Declined', unanswered: 'Not selected' };

function answerText(question: Question, answer: Answer) {
  if (answer.status === 'skipped') return 'Skipped';
  if (answer.status === 'unanswered') return 'Unanswered';
  if (question.kind === 'rating' && typeof answer.value === 'number' && question.choices) {
    return answer.value + ' / ' + question.choices.length + ' · ' + question.choices[answer.value - 1];
  }
  return answer.value;
}

function SurveyReceipt({ state, active }: { state: SurveyState; active: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // The submit button can be several screens below the start of the form.
    if (!active && heading.current && heading.current.getBoundingClientRect().top < 0) {
      window.scrollTo(0, 0);
    }
  }, [active]);
  const { definition, answers, followUp, receipt } = state;
  if (!receipt) return null;
  const rating = definition.questions.find(q => q.id === 'rating' && q.kind === 'rating');
  const score = answers.rating?.value;
  const submitted = new Date(receipt.submittedAt).toLocaleString('en-US', {
    timeZone: 'America/New_York', timeZoneName: 'short',
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
  return (
    <section className="survey-card survey-receipt" aria-label="Your submitted response">
      <header role="status">
        <h2 ref={heading}><CircleCheck aria-hidden="true" />Feedback submitted</h2>
        <p>Sandbox · Questionnaire v{definition.version} <time dateTime={receipt.submittedAt}>{submitted}</time></p>
        {active && <p className="survey-call-note">
          Call still active. Use <PhoneOff aria-label="End session" /> to hang up.
        </p>}
      </header>
      <dl className="survey-summary">
        {rating && <div>
          <dt>Your rating</dt>
          <dd data-status={answers.rating.status}>
            {rating.choices?.length === 5 && typeof score === 'number' &&
              <Image src={'/rating-' + score + '.webp'} alt="" width={32} height={32} />}
            {answerText(rating, answers.rating)}
          </dd>
        </div>}
        <div>
          <dt>Follow-up permission</dt>
          <dd>{consentLabels[followUp]}</dd>
          {followUp === 'unanswered' && <dd className="survey-source">No contact authorized</dd>}
          {followUp === 'granted' && <dd className="survey-source">No callback scheduled</dd>}
        </div>
      </dl>
      <dl className="survey-answers">
        {definition.questions.filter(q => q !== rating).map(question => {
          const answer = answers[question.id];
          return <div key={question.id}>
            <dt>{questionLabel(question, state)}</dt>
            <dd data-status={answer.status}>{answerText(question, answer)}</dd>
          </div>;
        })}
      </dl>
      <footer>Receipt ID <span>{receipt.recordId}</span></footer>
    </section>
  );
}

export type SurveyStage = 'draft' | 'submitted';

export function SurveyPanel({ owner, initialRating, active, onStage, rtm, channel, turn, speaking, stream }: {
  owner: string;
  initialRating?: number;
  active: boolean;
  onStage: (stage: SurveyStage) => void;
  rtm: RTMClient | null;
  channel?: string;
  turn?: number;
  speaking?: boolean;
  stream?: boolean;
}) {
  const [state, setState] = useState<SurveyState>();
  const [edit, setEdit] = useState<{ id: string; value: string; revision: number }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inflight = useRef(false);
  const [offline, setOffline] = useState('');
  const stage = state?.receipt ? 'submitted' : state || offline ? 'draft' : undefined;
  useEffect(() => {
    if (stage) onStage(stage);
  }, [stage, onStage]);
  const request = useCallback(async (body: Record<string, unknown>) => {
    const response = await fetch('/api/survey', {
      method: 'POST', cache: 'no-store',
      headers: { Authorization: 'Bearer ' + owner, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not update the questionnaire.');
    return result as SurveyState;
  }, [owner]);

  const current = useRef<SurveyState | undefined>(undefined);
  const loading = useRef(false);
  const queued = useRef<number | undefined>(undefined);
  const accept = useCallback((next: SurveyState) => {
    if (current.current && surveyOrder(next) <= surveyOrder(current.current)) return;
    // The landing-page choice opens an editor. Only Save answer writes the rating.
    if (!current.current && initialRating && !next.receipt && !next.confirmation_id &&
        next.answers.rating?.status === 'unanswered' &&
        next.definition.questions.some(q => q.id === 'rating' && q.kind === 'rating' && q.choices?.length === 5)) {
      setEdit({ id: 'rating', value: String(initialRating), revision: next.revision });
    }
    current.current = next;
    setState(next);
  }, [initialRating]);

  // Collapse events received during a read or write into one catch-up request.
  const refresh = useCallback(async function fetchLatest(order = Infinity) {
    const last = current.current;
    if (last?.receipt || (last && order <= surveyOrder(last))) return;
    if (loading.current || inflight.current) {
      queued.current = Math.max(queued.current ?? 0, order);
      return;
    }
    loading.current = true;
    try {
      accept(await request({ action: 'open' }));
      setOffline('');
    } catch (cause) {
      setOffline(cause instanceof Error ? cause.message : 'Survey storage unavailable.');
    } finally {
      loading.current = false;
      const next = queued.current;
      queued.current = undefined;
      if (next !== undefined) void fetchLatest(next);
    }
  }, [request, accept]);

  useEffect(() => {
    const recover = () => { void refresh(); };
    const visible = () => { if (!document.hidden) recover(); };
    const unsubscribe = rtm && channel ? listenForSurvey(rtm, channel, refresh) : undefined;
    window.addEventListener('online', recover);
    if (channel) document.addEventListener('visibilitychange', visible);
    // Initial open, after joining the channel, and once on hangup to catch missed updates.
    recover();
    return () => {
      unsubscribe?.();
      window.removeEventListener('online', recover);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [rtm, channel, refresh]);

  useEffect(() => {
    if (!stream || !channel || state?.receipt) return;
    const controller = new AbortController();
    async function subscribe() {
      const response = await fetch('/api/survey/changes', {
        headers: { Authorization: 'Bearer ' + owner }, signal: controller.signal, cache: 'no-store',
      });
      if (!response.ok || !response.body) return;
      const reader = response.body.getReader();
      while (!(await reader.read()).done) void refresh();
    }
    void subscribe().catch(() => {
      if (!controller.signal.aborted) void refresh();
    });
    return () => controller.abort();
  }, [stream, channel, owner, refresh, state?.receipt]);

  useEffect(() => {
    if (speaking) void refresh();
  }, [speaking, refresh]);

  useEffect(() => {
    if (turn !== undefined) void refresh();
  }, [turn, refresh]);

  async function change(action: string, fields: Record<string, unknown> = {}) {
    if (!state || inflight.current) return;
    inflight.current = true;
    setBusy(true);
    setError('');
    try {
      accept(await request({ action, draft_id: state.draft_id, revision: state.revision, ...fields }));
      setOffline('');
      setEdit(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save. Try again.');
      // Reconcile a stale edit or a write whose response was lost.
      queued.current = Infinity;
    } finally {
      inflight.current = false;
      setBusy(false);
      const next = queued.current;
      queued.current = undefined;
      if (next !== undefined) void refresh(next);
    }
  }
  const unavailable = offline ? <p role="alert">{offline}{' '}
    <Button size="sm" variant="outline" onClick={() => void refresh()}>Retry</Button></p> : null;
  if (!state) return <section className="survey-card" aria-live="polite">{unavailable || 'Loading questionnaire…'}</section>;
  if (state.receipt) return <SurveyReceipt state={state} active={active} />;
  const { questions } = state.definition;
  const reviewed = Boolean(state.confirmation_id);
  const answered = questions.filter(q => state.answers[q.id].status === 'answered').length;
  const skipped = questions.filter(q => state.answers[q.id].status === 'skipped').length;
  const completed = answered + skipped;
  return (
    <section className="survey-card" aria-label="Survey questionnaire">
      <header className="survey-heading"><div>
        <p className="survey-source">Sandbox · Questionnaire v{state.definition.version}</p>
        <h2>{reviewed ? 'Review your answers' : 'Your feedback'}</h2>
      </div><span aria-live="polite">{answered} answered · {skipped} skipped · {questions.length - completed} left</span></header>
      <progress aria-label="Survey progress" value={completed} max={questions.length} />
      {questions.map((q, index) => {
        const answer = state.answers[q.id];
        const editing = edit?.id === q.id;
        const faces = q.kind === 'rating' && q.choices?.length === 5;
        return <div className="survey-question" key={q.id}>
          <div className="survey-row">
            <span className="survey-marker" data-status={answer.status} aria-hidden="true">
              {answer.status === 'answered' ? <Check /> : answer.status === 'skipped' ? <SkipForward /> : index + 1}
            </span>
            <div className="survey-response"><h3>{questionLabel(q, state)}</h3>
            {!editing && <p data-status={answer.status}>{answerText(q, answer)}</p>}
            {q.id === 'detail' && state.detailNeedsReview && <p role="status">
              Your previous answer no longer applies. Please answer again or skip this question.
            </p>}</div>
            {!editing && <Button size="sm" variant="outline" disabled={busy || !!edit}
              aria-label={'Edit ' + q.id} onClick={() => setEdit({ id: q.id, value: String(answer.value ?? ''), revision: state.revision })}>
              {answer.status === 'unanswered' ? 'Answer' : <><PencilLine />Edit</>}
            </Button>}</div>
          {editing && edit && <fieldset className="survey-editor" disabled={busy}>
            <legend className="sr-only">{questionLabel(q, state)}</legend>
            {q.choices ? <div className={faces ? 'survey-scale' : 'survey-options'}>{q.choices.map((option, index) => {
              const value = q.kind === 'rating' ? String(index + 1) : option;
              return <label key={option}>
                <input type="radio" name={q.id} value={value} checked={edit.value === value}
                  className={faces ? 'sr-only' : undefined} aria-label={faces ? option : undefined}
                  onChange={() => setEdit({ ...edit, value })} />
                {faces ? <RatingFace score={index + 1} label={option} /> : q.kind === 'rating' ? value + ' · ' + option : option}
              </label>;
            })}</div> : <textarea aria-label={questionLabel(q, state)} maxLength={1000} rows={3} value={edit.value}
              onChange={e => setEdit({ ...edit, value: e.target.value })} />}
            <div className="survey-actions">
              <Button size="sm" disabled={!edit.value.trim() || !!offline || edit.revision !== state.revision}
                onClick={() => change('save_survey_answer', { question_id: q.id, status: 'answered', value: edit.value, revision: edit.revision })}>Save answer</Button>
              {q.optional && <Button size="sm" variant="outline" disabled={!!offline || edit.revision !== state.revision}
                onClick={() => change('save_survey_answer', { question_id: q.id, status: 'skipped', value: null, revision: edit.revision })}>Skip question</Button>}
              <Button size="sm" variant="ghost" onClick={() => setEdit(undefined)}>Cancel</Button>
            </div>
            {edit.revision !== state.revision && <p role="status">The draft changed. Cancel and reopen this answer to edit the latest version.</p>}
          </fieldset>}
        </div>;
      })}
      <div className="survey-question survey-consent"><h3>May we contact you about this feedback?</h3>
        <p>{consentLabels[state.followUp]}</p>
        <div className="survey-actions">{(['granted', 'declined'] as const).map(choice =>
          <Button size="sm" variant={choice === state.followUp ? 'default' : 'outline'} key={choice} aria-pressed={choice === state.followUp}
            disabled={busy || !!edit || !!offline} onClick={() => change('set_follow_up_consent', { choice })}>{choice === 'granted' ? 'Allow follow-up' : 'Decline follow-up'}</Button>)}</div>
      </div>
      {error && <p role="alert">{error}</p>}{unavailable}
      <div className="survey-actions">
        <Button disabled={!completed || !!edit || busy || !!offline || state.detailNeedsReview} onClick={() => reviewed
          ? change('submit_survey_response', { confirmation_id: state.confirmation_id, confirmed: true })
          : change('review_survey_response')}>{reviewed ? 'Confirm and submit' : 'Review response'}</Button></div>
    </section>
  );
}

export function existingSurveyOwner() { return sessionStorage.getItem(storageKey); }
