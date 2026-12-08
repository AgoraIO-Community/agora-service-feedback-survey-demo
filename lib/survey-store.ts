import type { DatabaseSync } from 'node:sqlite';
import { SCENARIO_KNOWLEDGE } from './scenario-knowledge';
import {
  createSandboxId,
  getSandboxDb,
  withImmediateTransaction,
} from './sandbox-db';

export const DEFAULT_SURVEY_ID = 'srv-post-support-v1';
export const SURVEY_VERSION = '2026.12';
export const SANDBOX_SOURCE = 'sandbox' as const;
export const SANDBOX_DRAFT_LABEL = 'Sandbox — simulated survey draft' as const;
export const SANDBOX_RESPONSE_LABEL =
  'Sandbox — simulated survey response' as const;

export type SurveyQuestionId = 'q1' | 'q2' | 'q3' | 'q4' | 'q5';
export type SurveyQuestionKind = 'rating' | 'text';
export type AnswerStatus = 'answered' | 'skipped' | 'unanswered';

export interface SurveyQuestionDefinition {
  questionId: SurveyQuestionId;
  order: number;
  kind: SurveyQuestionKind;
  label: string;
  prompt: string;
  optional: boolean;
  scale?: {
    minimum: number;
    maximum: number;
    anchors: Record<string, string>;
  };
  branchingNote?: string;
}

export interface SurveyDefinition {
  surveyId: string;
  version: string;
  timeZone: string;
  ratingScale: {
    minimum: number;
    maximum: number;
    anchors: Record<string, string>;
  };
  branchingRules: {
    ratingQuestionId: 'q1';
    probeTargetQuestionId: 'q3';
    lowScoreMax: number;
    highScoreMin: number;
    lowScoreNote: string;
    highScoreNote: string;
    neutralNote: string;
  };
  summaryFields: readonly string[];
  followUpBoundary: string;
  items: SurveyQuestionDefinition[];
  source: typeof SANDBOX_SOURCE;
  sandboxLabel: string;
  updatedAt: string;
}

export interface SurveyAnswerRecord {
  questionId: SurveyQuestionId;
  kind: SurveyQuestionKind;
  status: AnswerStatus;
  ratingValue: number | null;
  textValue: string | null;
  updatedAt: string;
}

export interface SurveyProgressCounts {
  total: number;
  answered: number;
  skipped: number;
  unanswered: number;
}

export interface SurveySummaryMetrics {
  answeredRatingCount: number;
  skippedRatingCount: number;
  unansweredRatingCount: number;
  averageRating: number | null;
  answeredCount: number;
  skippedCount: number;
  unansweredCount: number;
}

export interface SurveyDraft {
  draftId: string;
  participantId: string;
  channelName: string;
  surveyId: string;
  version: string;
  draftRevision: number;
  answers: Record<SurveyQuestionId, SurveyAnswerRecord>;
  progress: SurveyProgressCounts;
  metrics: SurveySummaryMetrics;
  followUpOptIn: boolean;
  followUpContactNote: string | null;
  pendingConfirmationId: string | null;
  submittedResponseId: string | null;
  source: typeof SANDBOX_SOURCE;
  sandboxLabel: typeof SANDBOX_DRAFT_LABEL;
  createdAt: string;
  updatedAt: string;
}

export interface SurveyResponseReceipt {
  responseId: string;
  draftId: string;
  participantId: string;
  channelName: string;
  surveyId: string;
  version: string;
  approvedRevision: number;
  confirmationId: string;
  idempotentReplay: boolean;
  items: SurveyAnswerRecord[];
  progress: SurveyProgressCounts;
  metrics: SurveySummaryMetrics;
  followUpOptIn: boolean;
  followUpContactNote: string | null;
  source: typeof SANDBOX_SOURCE;
  sandboxLabel: typeof SANDBOX_RESPONSE_LABEL;
  submittedAt: string;
  updatedAt: string;
}

export interface SurveyWorkspaceState {
  definition: SurveyDefinition;
  draft: SurveyDraft;
  receipt: SurveyResponseReceipt | null;
}

export class SurveyStoreError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'SurveyStoreError';
    this.status = status;
    this.code = code;
  }
}

const QUESTION_IDS: readonly SurveyQuestionId[] = [
  'q1',
  'q2',
  'q3',
  'q4',
  'q5',
];
const VALID_STATUSES: readonly AnswerStatus[] = [
  'answered',
  'skipped',
  'unanswered',
];

function buildSurveyDefinition(updatedAt = new Date().toISOString()): SurveyDefinition {
  const scale = {
    minimum: SCENARIO_KNOWLEDGE.ratingScale.minimum,
    maximum: SCENARIO_KNOWLEDGE.ratingScale.maximum,
    anchors: { ...SCENARIO_KNOWLEDGE.ratingScale.anchors },
  };

  const items: SurveyQuestionDefinition[] = [
    {
      questionId: 'q1',
      order: 1,
      kind: 'rating',
      label: 'Overall support satisfaction',
      prompt: SCENARIO_KNOWLEDGE.questions[1],
      optional: true,
      scale,
    },
    {
      questionId: 'q2',
      order: 2,
      kind: 'rating',
      label: 'Ease of resolving or advancing your issue',
      prompt: `${SCENARIO_KNOWLEDGE.questions[0]} Rate how easy it was to resolve or advance your issue (1 to 5).`,
      optional: true,
      scale,
    },
    {
      questionId: 'q3',
      order: 3,
      kind: 'text',
      label: 'What stood out most about the service experience?',
      prompt: SCENARIO_KNOWLEDGE.questions[2],
      optional: true,
      branchingNote: `If q1 <= 3, probe root cause (${SCENARIO_KNOWLEDGE.followUpGuide.unresolved}); if q1 >= 4, capture positive highlight (${SCENARIO_KNOWLEDGE.followUpGuide.positive}).`,
    },
    {
      questionId: 'q4',
      order: 4,
      kind: 'text',
      label: 'Any unresolved issue or improvement suggestion?',
      prompt: SCENARIO_KNOWLEDGE.questions[4],
      optional: true,
      branchingNote: SCENARIO_KNOWLEDGE.questions[3],
    },
    {
      questionId: 'q5',
      order: 5,
      kind: 'text',
      label: 'Additional verbatim comments',
      prompt: 'Share any additional verbatim comments for the feedback recap.',
      optional: true,
      branchingNote: SCENARIO_KNOWLEDGE.followUpGuide.limit,
    },
  ];

  return {
    surveyId: DEFAULT_SURVEY_ID,
    version: SURVEY_VERSION,
    timeZone: SCENARIO_KNOWLEDGE.timeZone,
    ratingScale: scale,
    branchingRules: {
      ratingQuestionId: 'q1',
      probeTargetQuestionId: 'q3',
      lowScoreMax: 3,
      highScoreMin: 4,
      lowScoreNote: `Probe root cause or unresolved friction (${SCENARIO_KNOWLEDGE.followUpGuide.unresolved})`,
      highScoreNote: `Capture what worked well (${SCENARIO_KNOWLEDGE.followUpGuide.positive})`,
      neutralNote: SCENARIO_KNOWLEDGE.questions[2],
    },
    summaryFields: [...SCENARIO_KNOWLEDGE.summaryFields],
    followUpBoundary: SCENARIO_KNOWLEDGE.followUpBoundary,
    items,
    source: SANDBOX_SOURCE,
    sandboxLabel: 'Sandbox — simulated survey definition',
    updatedAt,
  };
}

function ensureDefinitionSeeded(db: DatabaseSync, surveyId: string): SurveyDefinition {
  if (surveyId !== DEFAULT_SURVEY_ID) {
    throw new SurveyStoreError(
      404,
      'SURVEY_NOT_FOUND',
      `Unknown survey definition: ${surveyId}`,
    );
  }

  const now = new Date().toISOString();
  const definition = buildSurveyDefinition(now);

  db.prepare(
    `INSERT INTO survey_definitions (survey_id, version, definition_json, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(survey_id) DO UPDATE SET
       version = excluded.version,
       definition_json = excluded.definition_json,
       updated_at = excluded.updated_at
     WHERE survey_definitions.version != excluded.version`,
  ).run(
    definition.surveyId,
    definition.version,
    JSON.stringify(definition),
    now,
  );

  const row = db
    .prepare(
      `SELECT definition_json FROM survey_definitions WHERE survey_id = ?`,
    )
    .get(surveyId) as { definition_json: string } | undefined;

  if (!row) {
    return definition;
  }
  return JSON.parse(row.definition_json) as SurveyDefinition;
}

function createInitialAnswers(
  definition: SurveyDefinition,
  timestamp: string,
): Record<SurveyQuestionId, SurveyAnswerRecord> {
  const answers = {} as Record<SurveyQuestionId, SurveyAnswerRecord>;
  for (const item of definition.items) {
    answers[item.questionId] = {
      questionId: item.questionId,
      kind: item.kind,
      status: 'unanswered',
      ratingValue: null,
      textValue: null,
      updatedAt: timestamp,
    };
  }
  return answers;
}

function normalizeAnswers(
  definition: SurveyDefinition,
  raw: Record<string, SurveyAnswerRecord>,
  fallbackTimestamp: string,
): Record<SurveyQuestionId, SurveyAnswerRecord> {
  const normalized = {} as Record<SurveyQuestionId, SurveyAnswerRecord>;
  for (const item of definition.items) {
    const existing = raw[item.questionId];
    if (existing && VALID_STATUSES.includes(existing.status)) {
      normalized[item.questionId] = {
        questionId: item.questionId,
        kind: item.kind,
        status: existing.status,
        ratingValue:
          existing.status === 'answered' && item.kind === 'rating'
            ? existing.ratingValue
            : null,
        textValue:
          existing.status === 'answered' && item.kind === 'text'
            ? existing.textValue
            : null,
        updatedAt: existing.updatedAt || fallbackTimestamp,
      };
    } else {
      normalized[item.questionId] = {
        questionId: item.questionId,
        kind: item.kind,
        status: 'unanswered',
        ratingValue: null,
        textValue: null,
        updatedAt: fallbackTimestamp,
      };
    }
  }
  return normalized;
}

export function computeSummaryMetrics(
  definition: SurveyDefinition,
  answers: Record<SurveyQuestionId, SurveyAnswerRecord>,
): { progress: SurveyProgressCounts; metrics: SurveySummaryMetrics } {
  let answeredCount = 0;
  let skippedCount = 0;
  let unansweredCount = 0;

  let answeredRatingCount = 0;
  let skippedRatingCount = 0;
  let unansweredRatingCount = 0;
  let ratingSum = 0;

  for (const item of definition.items) {
    const entry = answers[item.questionId];
    const status: AnswerStatus = entry?.status ?? 'unanswered';
    if (status === 'answered') {
      answeredCount += 1;
      if (
        item.kind === 'rating' &&
        typeof entry.ratingValue === 'number' &&
        Number.isInteger(entry.ratingValue)
      ) {
        answeredRatingCount += 1;
        ratingSum += entry.ratingValue;
      }
    } else if (status === 'skipped') {
      skippedCount += 1;
      if (item.kind === 'rating') {
        skippedRatingCount += 1;
      }
    } else {
      unansweredCount += 1;
      if (item.kind === 'rating') {
        unansweredRatingCount += 1;
      }
    }
  }

  // Strictly exclude skipped and unanswered rating items from the average.
  const averageRating =
    answeredRatingCount > 0
      ? Number((ratingSum / answeredRatingCount).toFixed(2))
      : null;

  return {
    progress: {
      total: definition.items.length,
      answered: answeredCount,
      skipped: skippedCount,
      unanswered: unansweredCount,
    },
    metrics: {
      answeredRatingCount,
      skippedRatingCount,
      unansweredRatingCount,
      averageRating,
      answeredCount,
      skippedCount,
      unansweredCount,
    },
  };
}

interface DraftRow {
  draft_id: string;
  participant_id: string;
  channel_name: string;
  survey_id: string;
  version: string;
  revision: number;
  answers_json: string;
  follow_up_opt_in: number;
  follow_up_contact_note: string | null;
  pending_confirmation_id: string | null;
  submitted_response_id: string | null;
  created_at: string;
  updated_at: string;
}

interface ResponseRow {
  response_id: string;
  draft_id: string;
  participant_id: string;
  channel_name: string;
  survey_id: string;
  version: string;
  approved_revision: number;
  confirmation_id: string;
  items_json: string;
  summary_json: string;
  follow_up_opt_in: number;
  follow_up_contact_note: string | null;
  source: string;
  sandbox_label: string;
  submitted_at: string;
}

function hydrateDraft(
  definition: SurveyDefinition,
  row: DraftRow,
): SurveyDraft {
  const parsedAnswers = JSON.parse(row.answers_json) as Record<
    string,
    SurveyAnswerRecord
  >;
  const answers = normalizeAnswers(definition, parsedAnswers, row.updated_at);
  const { progress, metrics } = computeSummaryMetrics(definition, answers);

  return {
    draftId: row.draft_id,
    participantId: row.participant_id,
    channelName: row.channel_name,
    surveyId: row.survey_id,
    version: row.version,
    draftRevision: row.revision,
    answers,
    progress,
    metrics,
    followUpOptIn: Boolean(row.follow_up_opt_in),
    followUpContactNote: row.follow_up_opt_in
      ? row.follow_up_contact_note
      : null,
    pendingConfirmationId: row.pending_confirmation_id,
    submittedResponseId: row.submitted_response_id,
    source: SANDBOX_SOURCE,
    sandboxLabel: SANDBOX_DRAFT_LABEL,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function hydrateReceipt(
  row: ResponseRow,
  idempotentReplay: boolean,
): SurveyResponseReceipt {
  const items = JSON.parse(row.items_json) as SurveyAnswerRecord[];
  const summary = JSON.parse(row.summary_json) as {
    progress: SurveyProgressCounts;
    metrics: SurveySummaryMetrics;
  };
  return {
    responseId: row.response_id,
    draftId: row.draft_id,
    participantId: row.participant_id,
    channelName: row.channel_name,
    surveyId: row.survey_id,
    version: row.version,
    approvedRevision: row.approved_revision,
    confirmationId: row.confirmation_id,
    idempotentReplay,
    items,
    progress: summary.progress,
    metrics: summary.metrics,
    followUpOptIn: Boolean(row.follow_up_opt_in),
    followUpContactNote: row.follow_up_opt_in
      ? row.follow_up_contact_note
      : null,
    source: SANDBOX_SOURCE,
    sandboxLabel: SANDBOX_RESPONSE_LABEL,
    submittedAt: row.submitted_at,
    updatedAt: row.submitted_at,
  };
}

function requireParticipantId(participantId: string | undefined): string {
  const cleaned = typeof participantId === 'string' ? participantId.trim() : '';
  if (!cleaned) {
    throw new SurveyStoreError(
      400,
      'INVALID_PARTICIPANT',
      'participantId is required.',
    );
  }
  return cleaned;
}

function getOrCreateDraftRow(
  db: DatabaseSync,
  definition: SurveyDefinition,
  participantId: string,
  channelName = '',
): DraftRow {
  const existing = db
    .prepare(
      `SELECT * FROM survey_drafts WHERE participant_id = ? AND survey_id = ?`,
    )
    .get(participantId, definition.surveyId) as DraftRow | undefined;

  if (existing) {
    if (channelName && existing.channel_name !== channelName) {
      db.prepare(
        `UPDATE survey_drafts SET channel_name = ? WHERE draft_id = ?`,
      ).run(channelName, existing.draft_id);
      return { ...existing, channel_name: channelName };
    }
    return existing;
  }

  const now = new Date().toISOString();
  const draftId = createSandboxId('DRF');
  const initialAnswers = createInitialAnswers(definition, now);

  db.prepare(
    `INSERT INTO survey_drafts (
      draft_id, participant_id, channel_name, survey_id, version,
      revision, answers_json, follow_up_opt_in, follow_up_contact_note,
      pending_confirmation_id, submitted_response_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 1, ?, 0, NULL, NULL, NULL, ?, ?)`,
  ).run(
    draftId,
    participantId,
    channelName,
    definition.surveyId,
    definition.version,
    JSON.stringify(initialAnswers),
    now,
    now,
  );

  return db
    .prepare(`SELECT * FROM survey_drafts WHERE draft_id = ?`)
    .get(draftId) as unknown as DraftRow;
}

export function getSurveyDefinition(options?: {
  surveyId?: string;
}): SurveyDefinition {
  const surveyId = options?.surveyId?.trim() || DEFAULT_SURVEY_ID;
  const db = getSandboxDb();
  return ensureDefinitionSeeded(db, surveyId);
}

export function getWorkspaceState(options: {
  participantId: string;
  channelName?: string;
  surveyId?: string;
}): SurveyWorkspaceState {
  const participantId = requireParticipantId(options.participantId);
  const surveyId = options.surveyId?.trim() || DEFAULT_SURVEY_ID;
  const db = getSandboxDb();

  return withImmediateTransaction(db, () => {
    const definition = ensureDefinitionSeeded(db, surveyId);
    const draftRow = getOrCreateDraftRow(
      db,
      definition,
      participantId,
      options.channelName?.trim() || '',
    );
    const draft = hydrateDraft(definition, draftRow);

    let receipt: SurveyResponseReceipt | null = null;
    if (draftRow.submitted_response_id) {
      const responseRow = db
        .prepare(`SELECT * FROM survey_responses WHERE response_id = ?`)
        .get(draftRow.submitted_response_id) as ResponseRow | undefined;
      if (responseRow) {
        receipt = hydrateReceipt(responseRow, false);
      }
    }

    return { definition, draft, receipt };
  });
}

export function saveSurveyAnswer(input: {
  participantId: string;
  expectedRevision?: unknown;
  channelName?: string;
  surveyId?: string;
  questionId: string;
  status: string;
  ratingValue?: unknown;
  textValue?: unknown;
}): SurveyDraft {
  const participantId = requireParticipantId(input.participantId);
  const surveyId = input.surveyId?.trim() || DEFAULT_SURVEY_ID;
  const questionId = input.questionId as SurveyQuestionId;
  const status = input.status as AnswerStatus;

  if (!QUESTION_IDS.includes(questionId)) {
    throw new SurveyStoreError(
      400,
      'INVALID_QUESTION',
      `Unknown questionId "${String(input.questionId)}". Expected one of ${QUESTION_IDS.join(', ')}.`,
    );
  }
  if (!VALID_STATUSES.includes(status)) {
    throw new SurveyStoreError(
      400,
      'INVALID_STATUS',
      `Invalid status "${String(input.status)}". Expected "answered", "skipped", or "unanswered".`,
    );
  }

  const db = getSandboxDb();
  return withImmediateTransaction(db, () => {
    const definition = ensureDefinitionSeeded(db, surveyId);
    const item = definition.items.find((q) => q.questionId === questionId);
    if (!item) {
      throw new SurveyStoreError(
        400,
        'INVALID_QUESTION',
        `Unknown questionId "${questionId}".`,
      );
    }

    let nextRating: number | null = null;
    let nextText: string | null = null;

    if (status === 'answered') {
      if (item.kind === 'rating') {
        const min = definition.ratingScale.minimum;
        const max = definition.ratingScale.maximum;
        if (
          typeof input.ratingValue !== 'number' ||
          !Number.isInteger(input.ratingValue) ||
          input.ratingValue < min ||
          input.ratingValue > max
        ) {
          throw new SurveyStoreError(
            400,
            'INVALID_RATING',
            `Rating for ${questionId} must be an integer from ${min} to ${max}.`,
          );
        }
        nextRating = input.ratingValue;
      } else {
        const trimmed =
          typeof input.textValue === 'string' ? input.textValue.trim() : '';
        if (!trimmed) {
          throw new SurveyStoreError(
            400,
            'EMPTY_TEXT_ANSWER',
            `Text response for ${questionId} cannot be empty when status is "answered". Use "skipped" or "unanswered" instead.`,
          );
        }
        nextText = trimmed;
      }
    }

    const draftRow = getOrCreateDraftRow(
      db,
      definition,
      participantId,
      input.channelName?.trim() || '',
    );

    if (draftRow.submitted_response_id) {
      throw new SurveyStoreError(
        409,
        'ALREADY_SUBMITTED',
        'This survey draft has already been submitted.',
      );
    }

    if (input.expectedRevision !== undefined && input.expectedRevision !== draftRow.revision) {
      throw new SurveyStoreError(
        409,
        'STALE_REVISION',
        'The draft changed. Review the latest answers before saving your edit.',
      );
    }

    const now = new Date().toISOString();
    const currentAnswers = normalizeAnswers(
      definition,
      JSON.parse(draftRow.answers_json) as Record<string, SurveyAnswerRecord>,
      draftRow.updated_at,
    );

    currentAnswers[questionId] = {
      questionId,
      kind: item.kind,
      status,
      ratingValue: status === 'answered' ? nextRating : null,
      textValue: status === 'answered' ? nextText : null,
      updatedAt: now,
    };

    const nextRevision = draftRow.revision + 1;

    db.prepare(
      `UPDATE survey_drafts
       SET answers_json = ?,
           revision = ?,
           pending_confirmation_id = NULL,
           updated_at = ?
       WHERE draft_id = ?`,
    ).run(JSON.stringify(currentAnswers), nextRevision, now, draftRow.draft_id);

    const updated = db
      .prepare(`SELECT * FROM survey_drafts WHERE draft_id = ?`)
      .get(draftRow.draft_id) as unknown as DraftRow;

    return hydrateDraft(definition, updated);
  });
}

export function setFollowUpPreference(input: {
  participantId: string;
  expectedRevision?: unknown;
  channelName?: string;
  surveyId?: string;
  followUpOptIn: boolean;
  contactMethod?: string | null;
  followUpContactNote?: string | null;
}): SurveyDraft {
  const participantId = requireParticipantId(input.participantId);
  const surveyId = input.surveyId?.trim() || DEFAULT_SURVEY_ID;
  if (typeof input.followUpOptIn !== 'boolean') {
    throw new SurveyStoreError(
      400,
      'INVALID_FOLLOW_UP_PREFERENCE',
      'followUpOptIn must be a boolean.',
    );
  }

  const db = getSandboxDb();
  return withImmediateTransaction(db, () => {
    const definition = ensureDefinitionSeeded(db, surveyId);
    const draftRow = getOrCreateDraftRow(
      db,
      definition,
      participantId,
      input.channelName?.trim() || '',
    );

    if (draftRow.submitted_response_id) {
      throw new SurveyStoreError(
        409,
        'ALREADY_SUBMITTED',
        'This survey draft has already been submitted.',
      );
    }

    if (input.expectedRevision !== undefined && input.expectedRevision !== draftRow.revision) {
      throw new SurveyStoreError(
        409,
        'STALE_REVISION',
        'The draft changed. Review the latest answers before saving your edit.',
      );
    }

    const rawNote = input.followUpContactNote ?? input.contactMethod;
    const contactNote =
      input.followUpOptIn && typeof rawNote === 'string' && rawNote.trim()
        ? rawNote.trim()
        : null;

    const now = new Date().toISOString();
    const nextRevision = draftRow.revision + 1;

    db.prepare(
      `UPDATE survey_drafts
       SET follow_up_opt_in = ?,
           follow_up_contact_note = ?,
           revision = ?,
           pending_confirmation_id = NULL,
           updated_at = ?
       WHERE draft_id = ?`,
    ).run(
      input.followUpOptIn ? 1 : 0,
      contactNote,
      nextRevision,
      now,
      draftRow.draft_id,
    );

    const updated = db
      .prepare(`SELECT * FROM survey_drafts WHERE draft_id = ?`)
      .get(draftRow.draft_id) as unknown as DraftRow;

    return hydrateDraft(definition, updated);
  });
}

export function submitSurveyResponse(input: {
  participantId: string;
  surveyId?: string;
  draftId?: string;
  approvedRevision: number;
  followUpOptIn?: boolean;
  followUpContactNote?: string | null;
  confirmationId: string;
}): SurveyResponseReceipt {
  const participantId = requireParticipantId(input.participantId);
  const surveyId = input.surveyId?.trim() || DEFAULT_SURVEY_ID;
  const confirmationId =
    typeof input.confirmationId === 'string' ? input.confirmationId.trim() : '';

  if (!confirmationId) {
    throw new SurveyStoreError(
      400,
      'MISSING_CONFIRMATION_ID',
      'confirmationId is required for idempotent submission.',
    );
  }
  if (
    typeof input.approvedRevision !== 'number' ||
    !Number.isInteger(input.approvedRevision) ||
    input.approvedRevision < 1
  ) {
    throw new SurveyStoreError(
      400,
      'INVALID_APPROVED_REVISION',
      'approvedRevision must be a positive integer.',
    );
  }
  if (
    input.followUpOptIn !== undefined &&
    typeof input.followUpOptIn !== 'boolean'
  ) {
    throw new SurveyStoreError(
      400,
      'INVALID_FOLLOW_UP_PREFERENCE',
      'followUpOptIn must be a boolean when provided.',
    );
  }

  const db = getSandboxDb();
  return withImmediateTransaction(db, () => {
    const definition = ensureDefinitionSeeded(db, surveyId);

    // 1. Check idempotent replay by (participantId, confirmationId) or (draftId, confirmationId).
    const existingByParticipant = db
      .prepare(
        `SELECT * FROM survey_responses WHERE participant_id = ? AND confirmation_id = ?`,
      )
      .get(participantId, confirmationId) as ResponseRow | undefined;

    if (existingByParticipant) {
      if (existingByParticipant.survey_id !== surveyId ||
          (input.draftId?.trim() && existingByParticipant.draft_id !== input.draftId.trim()) ||
          existingByParticipant.approved_revision !== input.approvedRevision ||
          (input.followUpOptIn !== undefined && Boolean(existingByParticipant.follow_up_opt_in) !== input.followUpOptIn) ||
          (input.followUpContactNote !== undefined && (existingByParticipant.follow_up_contact_note ?? null) !== (input.followUpContactNote?.trim() || null))) {
        throw new SurveyStoreError(409, 'IDEMPOTENCY_MISMATCH', 'This confirmation was already used for different reviewed details.');
      }
      return hydrateReceipt(existingByParticipant, true);
    }

    if (input.draftId?.trim()) {
      const existingByDraft = db
        .prepare(
          `SELECT * FROM survey_responses WHERE draft_id = ? AND confirmation_id = ?`,
        )
        .get(input.draftId.trim(), confirmationId) as ResponseRow | undefined;

      if (existingByDraft) {
        if (existingByDraft.participant_id !== participantId) {
          throw new SurveyStoreError(
            403,
            'FORBIDDEN_DRAFT',
            'Draft does not belong to this participant.',
          );
        }
        return hydrateReceipt(existingByDraft, true);
      }
    }

    // 2. Load and verify draft ownership.
    const draftRow = input.draftId?.trim()
      ? (db
          .prepare(`SELECT * FROM survey_drafts WHERE draft_id = ?`)
          .get(input.draftId.trim()) as DraftRow | undefined)
      : (db
          .prepare(
            `SELECT * FROM survey_drafts WHERE participant_id = ? AND survey_id = ?`,
          )
          .get(participantId, surveyId) as DraftRow | undefined);

    if (!draftRow) {
      throw new SurveyStoreError(
        404,
        'DRAFT_NOT_FOUND',
        'Survey draft was not found.',
      );
    }
    if (draftRow.participant_id !== participantId) {
      throw new SurveyStoreError(
        403,
        'FORBIDDEN_DRAFT',
        'Draft does not belong to this participant.',
      );
    }
    if (draftRow.survey_id !== surveyId) {
      throw new SurveyStoreError(
        400,
        'SURVEY_MISMATCH',
        'Draft surveyId does not match requested surveyId.',
      );
    }
    if (draftRow.submitted_response_id) {
      throw new SurveyStoreError(
        409,
        'ALREADY_SUBMITTED',
        'This survey draft has already been submitted with a different confirmationId.',
      );
    }

    // 3. Reject stale revisions when answers or follow-up preference were corrected.
    if (input.approvedRevision !== draftRow.revision) {
      throw new SurveyStoreError(
        409,
        'STALE_REVISION',
        `Draft revision is ${draftRow.revision}, but approvedRevision was ${input.approvedRevision}. Please review the latest draft before submitting.`,
      );
    }

    const draft = hydrateDraft(definition, draftRow);
    const items = definition.items.map((item) => draft.answers[item.questionId]);
    const { progress, metrics } = computeSummaryMetrics(definition, draft.answers);

    // The approved revision covers the follow-up preference too. A submit
    // must never introduce a different consent decision after review.
    if ((input.followUpOptIn !== undefined && input.followUpOptIn !== draft.followUpOptIn) ||
        (input.followUpContactNote !== undefined && (input.followUpContactNote?.trim() || null) !== (draft.followUpContactNote?.trim() || null))) {
      throw new SurveyStoreError(409, 'STALE_CONSENT', 'Update and review the follow-up preference before submitting.');
    }
    const followUpOptIn = Boolean(draft.followUpOptIn);
    const followUpContactNote = followUpOptIn ? (draft.followUpContactNote?.trim() || null) : null;

    const now = new Date().toISOString();
    const responseId = createSandboxId('SRV');

    db.prepare(
      `INSERT INTO survey_responses (
        response_id, draft_id, participant_id, channel_name, survey_id, version,
        approved_revision, confirmation_id, items_json, summary_json,
        follow_up_opt_in, follow_up_contact_note, source, sandbox_label, submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      responseId,
      draft.draftId,
      participantId,
      draft.channelName,
      draft.surveyId,
      draft.version,
      draft.draftRevision,
      confirmationId,
      JSON.stringify(items),
      JSON.stringify({ progress, metrics }),
      followUpOptIn ? 1 : 0,
      followUpContactNote,
      SANDBOX_SOURCE,
      SANDBOX_RESPONSE_LABEL,
      now,
    );

    db.prepare(
      `UPDATE survey_drafts
       SET follow_up_opt_in = ?,
           follow_up_contact_note = ?,
           pending_confirmation_id = ?,
           submitted_response_id = ?,
           updated_at = ?
       WHERE draft_id = ?`,
    ).run(
      followUpOptIn ? 1 : 0,
      followUpContactNote,
      confirmationId,
      responseId,
      now,
      draft.draftId,
    );

    const createdRow = db
      .prepare(`SELECT * FROM survey_responses WHERE response_id = ?`)
      .get(responseId) as unknown as ResponseRow;

    return hydrateReceipt(createdRow, false);
  });
}
