'use client';

import { ensureWorkspaceSession } from '@/lib/browser-workspace';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { Button } from './ui/button';
import { Alert, AlertDescription } from './ui/alert';
import type {
  AnswerStatus,
  SurveyDefinition,
  SurveyDraft,
  SurveyQuestionId,
  SurveyResponseReceipt,
} from '@/lib/survey-store';

interface WorkspacePayload {
  definition: SurveyDefinition;
  draft: SurveyDraft;
  receipt: SurveyResponseReceipt | null;
  error?: string;
}

export interface SurveyWorkspaceProps {
  active: boolean;
}

const STATUS_LABELS: Record<AnswerStatus, string> = {
  answered: 'Answered',
  skipped: 'Skipped',
  unanswered: 'Unanswered',
};

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function SurveyWorkspace({
  active,
}: SurveyWorkspaceProps) {
  const latestRead = useRef(0);
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [textInputs, setTextInputs] = useState<Record<string, string>>({});
  const [dirtyText, setDirtyText] = useState<Record<string, boolean>>({});
  const [contactNote, setContactNote] = useState('');
  const [dirtyContactNote, setDirtyContactNote] = useState(false);

  const syncFromWorkspace = useCallback((payload: WorkspacePayload) => {
    setWorkspace(payload);
    setTextInputs((prev) => {
      const next = { ...prev };
      for (const item of payload.definition.items) {
        if (item.kind === 'text' && !dirtyText[item.questionId]) {
          next[item.questionId] =
            payload.draft.answers[item.questionId]?.textValue ?? '';
        }
      }
      return next;
    });
    if (!dirtyContactNote) {
      setContactNote(payload.draft.followUpContactNote ?? '');
    }
  }, [dirtyContactNote, dirtyText]);

  const fetchWorkspace = useCallback(
    async (silent = false) => {
      const requestId = ++latestRead.current;
      if (!silent) setLoading(true);
      try {
        await ensureWorkspaceSession();
        const response = await fetch('/api/workspace', {
          cache: 'no-store',
        });
        const data = (await response.json()) as WorkspacePayload;
        if (!response.ok) {
          throw new Error(data.error || 'Failed to load survey workspace.');
        }
        if (requestId !== latestRead.current) return;
        syncFromWorkspace(data);
        setError(null);
      } catch (err) {
        if (!silent && requestId === latestRead.current) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load survey workspace.',
          );
        }
      } finally {
        if (!silent && requestId === latestRead.current) setLoading(false);
      }
    },
    [syncFromWorkspace],
  );

  useEffect(() => {
    void fetchWorkspace(false);
  }, [fetchWorkspace]);

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      if (!savingKey) {
        void fetchWorkspace(true);
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [active, savingKey, fetchWorkspace]);

  const postWorkspace = async (
    key: string,
    payload: Record<string, unknown>,
  ): Promise<WorkspacePayload | null> => {
    latestRead.current += 1;
    setSavingKey(key);
    setError(null);
    try {
      const response = await fetch('/api/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedRevision: workspace?.draft.draftRevision,
          ...payload,
        }),
      });
      const data = (await response.json()) as WorkspacePayload;
      if (!response.ok) {
        if (response.status === 409) await fetchWorkspace(true);
        throw new Error(data.error || 'Could not update survey.');
      }
      syncFromWorkspace(data);
      return data;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not update survey.',
      );
      return null;
    } finally {
      setSavingKey(null);
    }
  };

  const handleSaveRating = async (
    questionId: SurveyQuestionId,
    ratingValue: number,
  ) => {
    await postWorkspace(`q-${questionId}`, {
      action: 'save_answer',
      questionId,
      status: 'answered',
      ratingValue,
    });
  };

  const handleSaveText = async (questionId: SurveyQuestionId) => {
    const value = (textInputs[questionId] ?? '').trim();
    if (!value) {
      setError(
        'Enter feedback before saving, or choose "Skip item" or "Clear (Unanswered)".',
      );
      return;
    }
    setDirtyText((prev) => ({ ...prev, [questionId]: false }));
    await postWorkspace(`q-${questionId}`, {
      action: 'save_answer',
      questionId,
      status: 'answered',
      textValue: value,
    });
  };

  const handleSetItemStatus = async (
    questionId: SurveyQuestionId,
    status: 'skipped' | 'unanswered',
  ) => {
    setDirtyText((prev) => ({ ...prev, [questionId]: false }));
    setTextInputs((prev) => ({ ...prev, [questionId]: '' }));
    await postWorkspace(`q-${questionId}`, {
      action: 'save_answer',
      questionId,
      status,
    });
  };

  const handleSetFollowUp = async (
    followUpOptIn: boolean,
    noteOverride?: string,
  ) => {
    setDirtyContactNote(false);
    await postWorkspace('follow-up', {
      action: 'set_follow_up',
      followUpOptIn,
      followUpContactNote: followUpOptIn
        ? (noteOverride ?? contactNote).trim() || null
        : null,
    });
  };

  const handleSubmit = async () => {
    if (!workspace) return;
    const { draft } = workspace;
    const confirmationId = `CONF-${draft.draftId}-R${draft.draftRevision}`;

    await postWorkspace('submit', {
      action: 'submit',
      draftId: draft.draftId,
      approvedRevision: draft.draftRevision,
      followUpOptIn: draft.followUpOptIn,
      followUpContactNote: draft.followUpContactNote,
      confirmationId,
    });
  };

  if (loading && !workspace) {
    return (
      <section className="survey-workspace" aria-label="Survey workspace">
        <div className="survey-loading">
          <Loader2 className="animate-spin" size={18} />
          <span>Loading survey workspace…</span>
        </div>
      </section>
    );
  }

  if (!workspace) {
    return (
      <section className="survey-workspace" aria-label="Survey workspace">
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </section>
    );
  }

  const { definition, draft, receipt } = workspace;
  const isSubmitted = Boolean(receipt);
  const progress = receipt ? receipt.progress : draft.progress;
  const metrics = receipt ? receipt.metrics : draft.metrics;
  const q1Answer = draft.answers.q1;

  const answeredPct = (progress.answered / progress.total) * 100;
  const skippedPct = (progress.skipped / progress.total) * 100;

  return (
    <section className="survey-workspace" aria-label="Service feedback survey">
      <header className="survey-header">
        <div>
          <div className="survey-eyebrow-row">
            <span className="survey-sandbox-badge">
              {receipt ? receipt.sandboxLabel : draft.sandboxLabel}
            </span>
            <span className="survey-version-meta">
              {definition.surveyId} · v{definition.version}
            </span>
          </div>
          <h2>Structured Feedback Record</h2>
          <p className="survey-subtitle">
            {active
              ? 'Voice answers sync live here, or edit any rating, skip, or text item directly.'
              : 'Review or complete each item directly. Skipped items remain explicitly marked and never count as 0.'}
          </p>
        </div>
        <div className="survey-header-status">
          <span
            className={`survey-submission-pill ${isSubmitted ? 'is-submitted' : 'is-draft'}`}
          >
            {isSubmitted ? `Submitted · ${receipt?.responseId}` : 'Not submitted'}
          </span>
          <span className="survey-revision-note">
            Draft rev {draft.draftRevision}
          </span>
        </div>
      </header>

      <div className="survey-progress-card">
        <div className="survey-progress-counts">
          <div className="survey-count-chip" data-status="answered">
            <span>Answered</span>
            <strong>{progress.answered}</strong>
          </div>
          <div className="survey-count-chip" data-status="skipped">
            <span>Skipped</span>
            <strong>{progress.skipped}</strong>
          </div>
          <div className="survey-count-chip" data-status="unanswered">
            <span>Unanswered</span>
            <strong>{progress.unanswered}</strong>
          </div>
          <div className="survey-count-chip" data-status="average">
            <span>Avg Rating (answered only)</span>
            <strong>
              {metrics.averageRating !== null
                ? `${metrics.averageRating.toFixed(1)} / 5`
                : '—'}
            </strong>
          </div>
        </div>
        <div
          className="survey-progress-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.answered + progress.skipped}
          aria-label="Survey completion progress"
        >
          <span
            className="survey-progress-segment is-answered"
            style={{ width: `${answeredPct}%` }}
          />
          <span
            className="survey-progress-segment is-skipped"
            style={{ width: `${skippedPct}%` }}
          />
        </div>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="survey-items">
        {definition.items.map((item) => {
          const answer = draft.answers[item.questionId];
          const isSaving = savingKey === `q-${item.questionId}`;
          let dynamicHint = item.branchingNote;

          if (item.questionId === 'q3' && q1Answer?.status === 'answered') {
            if (
              q1Answer.ratingValue !== null &&
              q1Answer.ratingValue <= definition.branchingRules.lowScoreMax
            ) {
              dynamicHint = `Branching focus (score ${q1Answer.ratingValue} ≤ 3): ${definition.branchingRules.lowScoreNote}`;
            } else if (
              q1Answer.ratingValue !== null &&
              q1Answer.ratingValue >= definition.branchingRules.highScoreMin
            ) {
              dynamicHint = `Branching focus (score ${q1Answer.ratingValue} ≥ 4): ${definition.branchingRules.highScoreNote}`;
            }
          }

          return (
            <article key={item.questionId} className="survey-item-card">
              <div className="survey-item-head">
                <div className="survey-item-title-group">
                  <span className="survey-item-number">Q{item.order}</span>
                  <div>
                    <h3>{item.label}</h3>
                    <p className="survey-item-prompt">{item.prompt}</p>
                  </div>
                </div>
                <span
                  className="survey-status-badge"
                  data-status={answer.status}
                >
                  {STATUS_LABELS[answer.status]}
                </span>
              </div>

              {dynamicHint ? (
                <p className="survey-branch-hint">{dynamicHint}</p>
              ) : null}

              {item.kind === 'rating' && item.scale ? (
                <div
                  className="survey-rating-grid"
                  role="group"
                  aria-label={`${item.label} 1 to 5 rating`}
                >
                  {[1, 2, 3, 4, 5].map((score) => {
                    const anchor =
                      item.scale?.anchors[String(score)] ?? String(score);
                    const selected =
                      answer.status === 'answered' &&
                      answer.ratingValue === score;
                    return (
                      <button
                        key={score}
                        type="button"
                        disabled={isSubmitted || isSaving}
                        aria-pressed={selected}
                        className={`survey-rating-option ${selected ? 'is-selected' : ''}`}
                        onClick={() => handleSaveRating(item.questionId, score)}
                      >
                        <span className="survey-rating-num">{score}</span>
                        <span className="survey-rating-anchor">{anchor}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="survey-text-editor">
                  <textarea
                    rows={2}
                    disabled={isSubmitted || isSaving}
                    aria-label={item.label}
                    placeholder="Share specific details, or skip this item…"
                    value={textInputs[item.questionId] ?? ''}
                    onChange={(event) => {
                      const nextValue = event.target.value;
                      setDirtyText((prev) => ({
                        ...prev,
                        [item.questionId]: true,
                      }));
                      setTextInputs((prev) => ({
                        ...prev,
                        [item.questionId]: nextValue,
                      }));
                    }}
                  />
                  {!isSubmitted ? (
                    <div className="survey-text-actions">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={isSaving}
                        onClick={() => handleSaveText(item.questionId)}
                      >
                        {isSaving ? 'Saving…' : 'Save feedback'}
                      </Button>
                    </div>
                  ) : null}
                </div>
              )}

              {!isSubmitted ? (
                <div className="survey-item-footer">
                  <Button
                    type="button"
                    size="sm"
                    variant={answer.status === 'skipped' ? 'secondary' : 'outline'}
                    disabled={isSaving}
                    onClick={() =>
                      handleSetItemStatus(item.questionId, 'skipped')
                    }
                  >
                    Skip item
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={isSaving || answer.status === 'unanswered'}
                    onClick={() =>
                      handleSetItemStatus(item.questionId, 'unanswered')
                    }
                  >
                    Clear (Unanswered)
                  </Button>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      <section
        className="survey-followup-card"
        aria-label="Follow-up permission"
      >
        <div className="survey-followup-head">
          <div>
            <h3>Follow-up Permission</h3>
            <p>
              Requesting follow-up is strictly separate from your survey ratings
              and feedback.
            </p>
          </div>
          <span
            className="survey-status-badge"
            data-status={draft.followUpOptIn ? 'answered' : 'unanswered'}
          >
            {draft.followUpOptIn ? 'Follow-up allowed' : 'No follow-up'}
          </span>
        </div>

        <div
          className="survey-followup-toggle"
          role="group"
          aria-label="Allow a team member to contact me about my feedback"
        >
          <Button
            type="button"
            size="sm"
            variant={!draft.followUpOptIn ? 'default' : 'outline'}
            disabled={isSubmitted || savingKey === 'follow-up'}
            aria-pressed={!draft.followUpOptIn}
            onClick={() => handleSetFollowUp(false)}
          >
            No (Default)
          </Button>
          <Button
            type="button"
            size="sm"
            variant={draft.followUpOptIn ? 'default' : 'outline'}
            disabled={isSubmitted || savingKey === 'follow-up'}
            aria-pressed={draft.followUpOptIn}
            onClick={() => handleSetFollowUp(true)}
          >
            Allow a team member to contact me about my feedback
          </Button>
        </div>

        {draft.followUpOptIn ? (
          <div className="survey-followup-note">
            <label htmlFor="survey-followup-contact-note">
              Preferred contact method or note (optional, sandbox only)
            </label>
            <div className="survey-followup-note-row">
              <input
                id="survey-followup-contact-note"
                type="text"
                disabled={isSubmitted || savingKey === 'follow-up'}
                placeholder="e.g., Email after 2 PM ET"
                value={contactNote}
                onChange={(event) => {
                  setDirtyContactNote(true);
                  setContactNote(event.target.value);
                }}
              />
              {!isSubmitted ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={savingKey === 'follow-up'}
                  onClick={() => handleSetFollowUp(true, contactNote)}
                >
                  Save note
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      {receipt ? (
        <section
          className="survey-receipt-card"
          aria-label="Submitted survey receipt"
        >
          <div className="survey-receipt-head">
            <div className="survey-receipt-title">
              <CheckCircle2 size={20} />
              <div>
                <span className="survey-sandbox-badge">
                  {receipt.sandboxLabel}
                </span>
                <h3>Submitted Receipt · {receipt.responseId}</h3>
              </div>
            </div>
            <span className="survey-revision-note">
              Submitted {formatDateTime(receipt.submittedAt)}
            </span>
          </div>

          <dl className="survey-receipt-summary">
            <div>
              <dt>Survey version</dt>
              <dd>
                {receipt.surveyId} ({receipt.version}) · rev{' '}
                {receipt.approvedRevision}
              </dd>
            </div>
            <div>
              <dt>Answered rating average</dt>
              <dd>
                {receipt.metrics.averageRating !== null
                  ? `${receipt.metrics.averageRating.toFixed(1)} / 5 (${receipt.metrics.answeredRatingCount} answered)`
                  : 'No ratings answered'}
              </dd>
            </div>
            <div>
              <dt>Item breakdown</dt>
              <dd>
                {receipt.progress.answered} answered ·{' '}
                {receipt.progress.skipped} skipped ·{' '}
                {receipt.progress.unanswered} unanswered
              </dd>
            </div>
            <div>
              <dt>Follow-up permission</dt>
              <dd>
                {receipt.followUpOptIn
                  ? receipt.followUpContactNote
                    ? `Allowed (${receipt.followUpContactNote})`
                    : 'Allowed'
                  : 'Declined (No contact)'}
              </dd>
            </div>
          </dl>
        </section>
      ) : (
        <section
          className="survey-review-card"
          aria-label="Review and submit survey"
        >
          <div className="survey-review-copy">
            <h3>Review &amp; Submit</h3>
            <p>
              Status: <strong>Not submitted</strong>. {progress.answered}{' '}
              answered, {progress.skipped} skipped, {progress.unanswered}{' '}
              unanswered. Follow-up:{' '}
              <strong>{draft.followUpOptIn ? 'Allowed' : 'Declined'}</strong>.
            </p>
          </div>
          <Button
            type="button"
            size="lg"
            disabled={savingKey === 'submit'}
            onClick={handleSubmit}
          >
            {savingKey === 'submit' ? (
              <>
                <Loader2 className="animate-spin" data-icon="inline-start" />
                Submitting…
              </>
            ) : (
              'Submit Survey Response (Sandbox)'
            )}
          </Button>
        </section>
      )}
    </section>
  );
}
