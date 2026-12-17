import type { VersionReport } from './survey-report';
import { createHash, randomUUID } from 'node:crypto';
import seed from './survey-definition.json';
import { questionLabel, type Answer, type Definition, type SurveyState } from './survey';

import { database, transaction } from './survey-database';
import type { Visitor } from './survey-visitor';
import type { Transaction, Client } from '@libsql/client/web';

export class SurveyError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export async function cleanupExpired() {
  const now = Date.now();
  const db = await database();
  await db.batch([
    { sql: 'DELETE FROM voice_sessions WHERE expires<=?', args: [now] },
    { sql: 'DELETE FROM drafts WHERE expires<=?', args: [now] },
  ], 'write');
}

let lastCleanup = 0;
export async function cleanupIfDue() {
  if (Date.now() - lastCleanup < 3600000) return;
  await cleanupExpired();
  lastCleanup = Date.now();
}

export async function hasActiveVoice(visitor: Visitor, tx?: Transaction) {
  const db = tx ?? await database();
  const active = await db.execute({
    sql: `SELECT 1 FROM drafts d JOIN voice_sessions v ON v.draft_id=d.id
      WHERE d.visitor=? AND v.expires>? LIMIT 1`,
    args: [visitor.id, Date.now()],
  });
  return active.rows.length > 0;
}

export async function resetVisitor(visitor: Visitor) {
  return transaction(async tx => {
    if (await hasActiveVoice(visitor, tx)) return false;
    await tx.execute({ sql: 'DELETE FROM drafts WHERE visitor=?', args: [visitor.id] });
    return true;
  });
}

export async function ownerDraft(token: string, create = false, visitor?: Visitor): Promise<string> {
  if (!/^[0-9a-f-]{36}$/i.test(token)) throw new SurveyError(401, 'Open your survey first.');
  const owner = digest(visitor ? visitor.id + ':' + token : token);
  const db = await database();
  if (create) await cleanupIfDue();
  const lookup = { sql: 'SELECT id FROM drafts WHERE owner=? AND (expires IS NULL OR expires>?)', args: [owner, Date.now()] };
  const existing = (await db.execute(lookup)).rows[0];
  if (existing) return String(existing.id);
  if (!create) throw new SurveyError(401, 'Open your survey first.');
  return transaction(async tx => {
    const row = (await tx.execute({ sql: 'SELECT document FROM definitions WHERE id=? AND published=1 ORDER BY version DESC LIMIT 1', args: [seed.id] })).rows[0];
    if (!row) throw new SurveyError(404, 'No published questionnaire is available.');
    const definition: Definition = JSON.parse(String(row.document));
    const state: SurveyState = {
      source: 'Sandbox', draft_id: randomUUID(), definition, revision: 0,
      updatedAt: new Date().toISOString(), followUp: 'unanswered', confirmation_id: null, receipt: null,
      answers: Object.fromEntries(definition.questions.map(q => [q.id, { status: 'unanswered', value: null }])),
    };
    await tx.execute({ sql: 'INSERT OR IGNORE INTO drafts (id,owner,state,visitor,expires) VALUES (?,?,?,?,?)',
      args: [state.draft_id, owner, JSON.stringify(state), visitor?.id ?? '', visitor?.expires ?? null] });
    return String((await tx.execute(lookup)).rows[0].id);
  });
}

export async function issueVoiceTicket(draft: string, channel: string) {
  const ticket = randomUUID();
  return transaction(async tx => {
    const [, inserted] = await tx.batch([
      { sql: 'DELETE FROM voice_sessions WHERE draft_id=?', args: [draft] },
      { sql: "INSERT INTO voice_sessions (ticket,draft_id,expires,channel,observed) SELECT ?,id,?,?,json_extract(state,'$.revision') FROM drafts WHERE id=?",
        args: [digest(ticket), Date.now() + 600_000, channel, draft] },
    ]);
    if (!inserted.rowsAffected) throw new SurveyError(409, 'Draft was reset. Open your survey again.');
    return ticket;
  });
}

export async function bindAgent(ticket: string, agent: string) {
  const result = await transaction(tx => tx.execute({
    sql: 'UPDATE voice_sessions SET agent=? WHERE ticket=?', args: [agent, digest(ticket)],
  }));
  if (!result.rowsAffected) throw new SurveyError(409, 'Voice session replaced.');
}

export async function endVoice(agent: string) {
  try {
    await transaction(tx => tx.execute({ sql: 'DELETE FROM voice_sessions WHERE agent=?', args: [agent] }));
  } catch {
    // A rejected delete must not leave a usable ticket. Expired rows are swept later.
    await transaction(tx => tx.execute({
      sql: 'UPDATE voice_sessions SET expires=0, reviewed=NULL WHERE agent=?', args: [agent],
    }));
  }
}

export async function discardTicket(ticket: string) {
  await transaction(tx => tx.execute({ sql: 'DELETE FROM voice_sessions WHERE ticket=?', args: [digest(ticket)] }));
}

export async function voiceDraft(ticket: string, db: Client | Transaction) {
  const row = (await db.execute({
    sql: 'SELECT draft_id,channel,observed,reviewed FROM voice_sessions WHERE ticket=? AND expires>?', args: [digest(ticket), Date.now()],
  })).rows[0];
  if (!row) throw new SurveyError(401, 'Voice session expired or unavailable.');
  return { id: String(row.draft_id), channel: String(row.channel), reviewed: row.reviewed, observed: row.observed };
}

export async function readSurvey(id: string, db?: Client | Transaction): Promise<SurveyState> {
  const row = (await (db ?? await database()).execute({
    sql: 'SELECT coalesce(r.document,d.state) AS document FROM drafts d LEFT JOIN responses r ON r.draft_id=d.id WHERE d.id=? AND (d.expires IS NULL OR d.expires>?)',
    args: [id, Date.now()],
  })).rows[0];
  if (!row) throw new SurveyError(404, 'Survey draft unavailable.');
  return JSON.parse(String(row.document));
}

type Input = Record<string, unknown>;
function validateAnswer(state: SurveyState, input: Input): Answer {
  const question = state.definition.questions.find(q => q.id === input.question_id);
  if (!question) throw new SurveyError(400, 'Unknown question.');
  if (input.status === 'skipped' && question.optional && (input.value == null || input.value === ''))
    return { status: 'skipped', value: null };
  if (input.status !== 'answered') throw new SurveyError(400, 'Invalid answer status.');
  const value = input.value;
  if (question.kind === 'rating') {
    const maximum = question.choices?.length ?? 0;
    const rating = typeof value === 'number' || typeof value === 'string' && /^[1-9][0-9]*$/.test(value)
      ? Number(value) : NaN;
    if (!Number.isSafeInteger(rating) || rating < 1 || rating > maximum)
      throw new SurveyError(400, 'Choose one rating from 1 to ' + maximum + '.');
    return { status: 'answered', value: rating };
  }
  if (typeof value !== 'string' || !value.trim() || value.length > 1000 ||
      (question.kind === 'choice' && !question.choices?.includes(value)))
    throw new SurveyError(400, 'Enter a valid answer for this question.');
  return { status: 'answered', value: value.trim() };
}

function saveAnswer(state: SurveyState, input: Input) {
  const answer = validateAnswer(state, input);
  const detail = state.definition.questions.find(q => q.id === 'detail');
  const oldLabel = detail && questionLabel(detail, state);
  state.answers[String(input.question_id)] = answer;
  if (input.question_id === 'detail') delete state.detailNeedsReview;
  if (detail && oldLabel !== questionLabel(detail, state) && state.answers.detail.status === 'answered') {
    state.answers.detail = { status: 'unanswered', value: null };
    state.detailNeedsReview = true;
  }
}

function setConsent(state: SurveyState, choice: unknown) {
  if (choice !== 'granted' && choice !== 'declined')
    throw new SurveyError(400, 'Choose whether follow-up is allowed.');
  state.followUp = choice;
}

// Apply resolution before its dependent question, even if a version reorders them.
function saveTurn(state: SurveyState, input: Input) {
  const questions = [...state.definition.questions].sort((a, b) =>
    Number(b.id === 'resolution') - Number(a.id === 'resolution'));
  let changed = false;
  for (const q of questions) {
    const text = q.kind === 'text';
    const field = input[q.id];
    const status = text ? input[q.id + '_status']
      : field === 'keep' ? 'keep' : field === 'skip' ? 'skipped' : 'answered';
    const value = text ? input[q.id + '_value'] : status === 'answered' ? field : '';
    if (status === 'keep') {
      if (value !== '') throw new SurveyError(400, 'An unchanged answer cannot include new text.');
      continue;
    }
    saveAnswer(state, { question_id: q.id, value, status });
    changed = true;
  }
  if (input.follow_up !== 'keep') setConsent(state, input.follow_up);
  else if (!changed) throw new SurveyError(400, 'No changes were provided.');
}

function voiceReviewMismatch(state: SurveyState, input: Input) {
  const mismatches = state.definition.questions.filter(q => {
    const answer = state.answers[q.id];
    if (q.kind === 'text') return input[q.id + '_status'] !== answer.status;
    return input[q.id] !== (answer.status === 'answered' ? String(answer.value) : answer.status);
  }).map(q => q.id);
  if (input.follow_up !== state.followUp) mismatches.push('follow_up');
  if (mismatches.length) return new SurveyError(409,
    'Review does not match saved fields (' + mismatches.join(', ') + '). Reload and resolve these differences before asking to submit.');
}

export async function surveyAction(id: string, input: Input, ticket?: string) {
  const run = async (db: Transaction | Client) => {
    const voice = ticket ? await voiceDraft(ticket, db) : undefined;
    const state = await readSurvey(voice?.id ?? id, db);
    const result: { state: SurveyState; channel?: string; conflict?: SurveyError } = { state, channel: voice?.channel };
    const observe = async (reviewed: string | null) => {
      if (ticket) await db.execute({
        sql: 'UPDATE voice_sessions SET observed=?, reviewed=? WHERE ticket=?',
        args: [state.revision, reviewed, digest(ticket)],
      });
    };
    if (input.action === 'get_survey_definition') {
      if (input.survey_id !== state.definition.id) throw new SurveyError(404, 'Unknown questionnaire.');
      if (voice && voice.observed !== state.revision) await observe(null);
      return result;
    }
    if (input.draft_id !== state.draft_id) throw new SurveyError(403, 'Draft mismatch.');
    const submitting = input.action === 'submit_survey_response';
    // Each voice ticket tracks the revision it read and the review it verified.
    const revision = input.revision ?? voice?.observed;
    const confirmation = input.confirmation_id ?? voice?.reviewed;
    if (submitting && (input.confirmed !== true && input.confirmed !== 'true' ||
        !state.confirmation_id || confirmation !== state.confirmation_id || (voice && voice.reviewed !== state.confirmation_id)))
      throw new SurveyError(409, 'Review the latest answers and confirm submission.');
    if (String(revision) !== String(state.revision)) throw new SurveyError(409, 'Answers changed. Refresh and review again.');
    if (state.receipt) {
      if (submitting) return result;
      throw new SurveyError(409, 'This response has already been submitted.');
    }
    state.updatedAt = new Date().toISOString();
    switch (input.action) {
      case 'save_survey_answer':
        saveAnswer(state, input);
        break;
      case 'set_follow_up_consent':
        setConsent(state, input.choice);
        break;
      case 'save_survey_turn':
        saveTurn(state, input);
        break;
      case 'review_survey_response':
        if (state.detailNeedsReview)
          throw new SurveyError(409, 'The follow-up question changed. Answer it again or skip it before review.');
        if (!Object.values(state.answers).some(answer => answer.status !== 'unanswered'))
          throw new SurveyError(400, 'Answer or skip a question before reviewing.');
        if (state.definition.questions.some(q => !q.optional && state.answers[q.id].status !== 'answered'))
          throw new SurveyError(400, 'Complete the required questions first.');
        if (voice) result.conflict = voiceReviewMismatch(state, input);
        if (result.conflict) {
          if (!state.confirmation_id) throw result.conflict;
          // Commit revocation before returning 409. A new revision also invalidates
          // an open browser review, even though the saved answers did not change.
          state.confirmation_id = null;
          state.revision++;
        } else {
          state.confirmation_id ??= randomUUID();
        }
        break;
      case 'submit_survey_response':
        state.receipt = { recordId: randomUUID(), submittedAt: state.updatedAt };
        await db.execute({ sql: 'INSERT INTO responses VALUES (?,?,?)', args: [state.draft_id, state.receipt.recordId, JSON.stringify(state)] });
        return result;
      default: throw new SurveyError(400, 'Unknown survey action.');
    }
    if (input.action !== 'review_survey_response') {
      state.revision++;
      state.confirmation_id = null;
    }
    await db.execute({ sql: 'UPDATE drafts SET state=? WHERE id=?', args: [JSON.stringify(state), state.draft_id] });
    await observe(state.confirmation_id);
    return result;
  };
  return transaction(run);
}

// Only published question metadata and aggregate counts may leave the server.
export async function surveyReports(visitor?: Visitor) {
  const db = await database();
  await cleanupIfDue();
  const versions = new Map<number, VersionReport>();
  const totals = new Map<number, number>();
  function addVersion(definition: Definition): VersionReport {
    const report: VersionReport = {
      version: definition.version, responses: 0, rated: 0, average: null, granted: 0, declined: 0,
      questions: definition.questions.map(({ id, label, kind, optional, choices }) => ({
        id, label, kind, optional, choices, answered: 0, skipped: 0, unanswered: 0,
        branches: id === 'detail' ? definition.detailBranches : undefined,
      })),
    };
    versions.set(definition.version, report);
    return report;
  }
  for (const row of (await db.execute({sql:'SELECT document FROM definitions WHERE id=? AND published=1 ORDER BY version DESC', args:[seed.id]})).rows) {
    addVersion(JSON.parse(String(row.document)));
  }
  const currentVersion = versions.keys().next().value;
  // Submitted snapshots also preserve versions retired since submission.
  const submitted = await db.execute({
    sql: 'SELECT r.document FROM drafts d JOIN responses r ON r.draft_id=d.id WHERE d.visitor=? AND (d.expires IS NULL OR d.expires>?)',
    args: [visitor?.id ?? '', Date.now()],
  });
  for (const row of submitted.rows) {
    const state: SurveyState = JSON.parse(String(row.document));
    if (state.definition.id !== seed.id) continue;
    const report = versions.get(state.definition.version) ?? addVersion(state.definition);
    report.responses++;
    if (state.followUp === 'granted') report.granted++;
    if (state.followUp === 'declined') report.declined++;
    for (const q of report.questions) {
      const answer = state.answers[q.id];
      if (answer?.status === 'skipped') q.skipped++;
      else if (answer?.status === 'answered') {
        q.answered++;
        if (q.id === 'rating' && q.kind === 'rating' && typeof answer.value === 'number') {
          report.rated++;
          totals.set(report.version, (totals.get(report.version) ?? 0) + answer.value);
        }
      } else q.unanswered++;
    }
  }
  for (const report of versions.values()) {
    report.ratingTotal = totals.get(report.version) ?? 0;
    if (report.rated) report.average = Number((totals.get(report.version)! / report.rated).toFixed(2));
  }
  return { currentVersion, versions: [...versions.values()].sort((a, b) => b.version - a.version) };
}
