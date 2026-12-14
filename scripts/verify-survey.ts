import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { EventEmitter } from 'node:events';
import type { RTMClient } from 'agora-rtm';
import { listenForSurvey, surveyOrder } from '../lib/survey-sync';
import { Agent } from 'agora-agents';
import type { LlmTool } from 'agora-agents';
import { NextRequest } from 'next/server';
import { POST as browser } from '../app/api/survey/route';
import { POST as voice } from '../app/api/survey/voice/route';
import { POST as invite } from '../app/api/invite-agent/route';
import { GET as token } from '../app/api/generate-agora-token/route';
import { questionLabel, type SurveyState } from '../lib/survey';

async function main() {
  const temp = mkdtempSync(join(tmpdir(), 'survey-test-'));
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_AUTH_TOKEN;
  delete process.env.VERCEL;
  process.env.SURVEY_MODE = 'managed';
  process.env.SURVEY_DB_PATH = join(temp, 'survey.sqlite');
  process.env.NEXT_PUBLIC_AGORA_APP_ID = '0123456789abcdef0123456789abcdef';
  process.env.NEXT_AGORA_APP_CERTIFICATE = 'fedcba9876543210fedcba9876543210';
  process.env.SURVEY_TOOL_ORIGIN = 'https://survey.example.test';
  const owner = randomUUID();
  const headers = { Authorization: 'Bearer ' + owner, 'Content-Type': 'application/json' };
  const endpoint = 'http://localhost/api/survey';
  let tools: LlmTool[] = [];
  const original = Agent.prototype.createSession;
  const originalFetch = globalThis.fetch;
  const notices: { channel_name: string; payload: string }[] = [];
  delete process.env.AGORA_CUSTOMER_ID;
  delete process.env.AGORA_CUSTOMER_SECRET;
  let failPublish = false;
  globalThis.fetch = async (url, init) => {
    assert.match(String(url), /rtm\/users\/survey-server\/channel_messages$/);
    notices.push(JSON.parse(String(init?.body)));
    if (failPublish) throw new Error('RTM offline');
    return Response.json({ result: 'success' });
  };
  Agent.prototype.createSession = function (this: Agent) {
    tools = this.llm?.tools ?? [];
    assert.equal(this.advancedFeatures?.enable_tools, tools.length > 0);
    return { start: async () => 'offline-agent' };
  } as unknown as typeof original;
  let db: DatabaseSync | undefined;
  try {
    const bootstrap = await (await token(new NextRequest('http://localhost/api/generate-agora-token', { headers }))).json();
    const binding = { requester_id: bootstrap.uid, channel_name: bootstrap.channel, surveyInvite: bootstrap.surveyInvite };
    async function start(data: object, authorized = true) {
      return invite(new NextRequest('http://localhost/api/invite-agent', { method: 'POST', headers: authorized ? headers : {}, body: JSON.stringify(data) }));
    }
    assert.equal((await start({ ...binding, channel_name: 'different-channel' })).status, 403);
    assert.equal((await start(binding, false)).status, 200);
    assert.equal(tools.length, 0);
    assert.equal((await (await start(binding)).json()).surveySync, 'stream');
    const previousHeaders = tools[0].server!.headers!;
    process.env.AGORA_CUSTOMER_ID = 'test-only';
    process.env.AGORA_CUSTOMER_SECRET = 'test-only';
    assert.equal((await (await start(binding)).json()).surveySync, 'rtm');
    assert.deepEqual(tools.map(t => t.function.name), [
      'get_survey_definition', 'save_survey_turn', 'review_survey_response', 'submit_survey_response',
    ]);
    const template = tools[1].server!.body!;
    assert.equal(template.action, 'save_survey_turn');
    const delivery = tools[0].server!;
    assert.equal(delivery.url, process.env.SURVEY_TOOL_ORIGIN + '/api/survey/voice');
    const voiceHeaders = delivery.headers!;
    async function call(body: object, fromVoice = false, status = 200, credentials = fromVoice ? voiceHeaders : headers) {
      const response = await (fromVoice ? voice : browser)(new Request(endpoint, {
        method: 'POST', headers: credentials, body: JSON.stringify(body),
      }));
      const json = await response.json();
      assert.equal(response.status, status, JSON.stringify(json));
      return json as SurveyState;
    }
    const events = new EventEmitter();
    const rtm = {
      addEventListener: events.on.bind(events),
      removeEventListener: events.off.bind(events),
    } as unknown as RTMClient;
    const changes: (number | undefined)[] = [];
    const stop = listenForSurvey(rtm, binding.channel_name, order => changes.push(order));
    const load = { action: 'get_survey_definition', survey_id: 'service-feedback' };
    await call(load, true, 401, previousHeaders);
    let state = await call(load, true);
    const id = state.draft_id;
    assert.equal((await call({ action: 'open' })).draft_id, id);
    assert.equal(state.followUp, 'unanswered');
    assert.equal(state.definition.version, 1);
    await call({ ...load, survey_id: 'absent' }, true, 404);
    await call(load, true, 401, headers);
    await call(load, false, 401, { Authorization: 'Bearer ' + randomUUID() });
    const write = (action: string, fields: object = {}) => ({ action, draft_id: id, revision: state.revision, ...fields });
    const answer = (question_id: string, value: unknown, status = 'answered') => write('save_survey_answer', { question_id, value, status });
    await call({ ...answer('rating', 2), draft_id: randomUUID() }, true, 403);
    assert.equal(notices.length, 0);
    state = await call(answer('rating', '3'), true);
    assert.equal(notices[0].channel_name, binding.channel_name);
    assert.deepEqual(JSON.parse(notices[0].payload), { type: 'survey.changed', revision: 1, stage: 'draft' });
    const message = { channelName: binding.channel_name, publisher: 'survey-server', message: notices[0].payload };
    events.emit('message', { ...message, channelName: 'another-call' });
    events.emit('message', { ...message, publisher: 'someone-else' });
    events.emit('message', { ...message, message: 'invalid' });
    events.emit('linkState', { currentState: 'DISCONNECTED' });
    assert.deepEqual(changes, []);
    events.emit('message', message);
    events.emit('message', { ...message, message: new TextEncoder().encode(message.message) });
    events.emit('linkState', { previousState: 'CONNECTING', currentState: 'CONNECTED' });
    assert.deepEqual(changes, [surveyOrder(state), surveyOrder(state), undefined]);
    stop();
    assert.equal(events.listenerCount('message') + events.listenerCount('linkState'), 0);
    for (const value of ['3 to 4', 7, null]) await call(answer('rating', value), true, 400);
    state = await call(write('review_survey_response'));
    const oldConfirmation = state.confirmation_id;
    const staleAnswer = answer('rating', '2');
    state = await call(answer('rating', 4));
    assert.equal(state.confirmation_id, null);
    await call(staleAnswer, true, 409);
    await call(write('submit_survey_response', { confirmation_id: oldConfirmation, confirmed: true }), true, 409);
    await call(write('review_survey_response', {
      resolution: 'unanswered', rating: '4', detail_status: 'unanswered',
      improvement_status: 'skipped', follow_up: 'declined',
    }), true, 409);
    assert.equal((await call(load)).confirmation_id, null);
    state = await call(answer('rating', '3'));
    state = await call(write('review_survey_response'));
    const turn = write('save_survey_turn', {
      resolution: 'keep', rating: '4', improvement_status: 'skipped', improvement_value: '',
      detail_status: 'keep', detail_value: '', follow_up: 'declined',
    });
    await call({ ...turn, follow_up: 'maybe' }, true, 400);
    await call({ ...turn, improvement_value: 'conflicting input' }, true, 400);
    assert.deepEqual(await call(load), state);
    assert.equal(notices.length, 1, 'Rejected, manual and read-only calls must not publish');
    const previous = state.revision;
    failPublish = true;
    // Simulate the hosted string substitutions using the tool sent to the Agent.
    const payload = JSON.parse(JSON.stringify(template).replace(/\{\{args\.(\w+)\}\}/g,
      (_, name) => String(turn[name as keyof typeof turn])));
    assert.deepEqual({ ...payload, revision: turn.revision }, turn);
    assert.ok(!Object.hasOwn(payload, 'revision'));
    await call(payload, true, 409);
    await call(load, true);
    state = await call(payload, true);
    failPublish = false;
    assert.equal(notices.length, 2, 'A failed delivery must not undo the save');
    assert.equal(state.revision, previous + 1);
    assert.equal(state.confirmation_id, null);
    assert.equal(state.answers.rating.value, 4);
    assert.equal(state.answers.improvement.status, 'skipped');
    assert.equal(state.followUp, 'declined');
    assert.deepEqual(await call(load), state);
    await call(turn, true, 409);
    state = await call({ ...turn, revision: state.revision, resolution: 'Unresolved', rating: 'keep',
      detail_status: 'answered', detail_value: 'Still waiting', improvement_status: 'keep', follow_up: 'keep' }, true);
    assert.equal(state.answers.detail.value, 'Still waiting');
    assert.equal(state.answers.improvement.status, 'skipped');
    assert.equal(state.followUp, 'declined');
    assert.equal(state.answers.rating.value, 4);
    state = await call(answer('resolution', 'Resolved'));
    state = await call(answer('detail', 'The replacement arrived on time.'));
    state = await call(answer('resolution', 'Resolved'), true);
    assert.equal(state.answers.detail.value, 'The replacement arrived on time.');
    state = await call(write('review_survey_response'));
    state = await call(answer('resolution', 'Unresolved'), true);
    assert.deepEqual(state.answers.detail, { status: 'unanswered', value: null });
    assert.equal(state.confirmation_id, null);
    await call(write('review_survey_response'), true, 409);
    state = await call(answer('detail', '', 'skipped'));
    state = await call(answer('resolution', 'Partly resolved'));
    assert.equal(state.answers.detail.status, 'skipped');
    state = await call(answer('resolution', 'Unresolved'));
    assert.equal(questionLabel(state.definition.questions.find(q => q.id === 'detail')!, state), 'What still needs attention?');
    state = await call(answer('detail', 'PRIVATE_COMMENT'));
    state = await call(write('set_follow_up_consent', { choice: 'granted' }));
    state = await call(write('set_follow_up_consent', { choice: 'declined' }), true);
    const expected = {
      resolution: 'Unresolved', rating: '4', detail_status: 'answered',
      improvement_status: 'skipped', follow_up: 'declined',
    };
    const review = write('review_survey_response', expected);
    await call({ ...review, follow_up: 'unanswered' }, true, 409);
    await call({ ...review, improvement_status: 'unanswered' }, true, 409);
    await call({ ...review, rating: '3' }, true, 409);
    assert.equal((await call(load)).confirmation_id, null);
    state = await call(review, true);
    assert.ok(state.confirmation_id);
    const staleReview = state;
    const oldSubmit = write('submit_survey_response', { confirmation_id: state.confirmation_id, confirmed: true });
    await call({ ...review, rating: '2' }, true, 409);
    state = await call(load, true);
    assert.equal(state.confirmation_id, null, 'Failed readback must revoke the prior confirmation');
    assert.ok(surveyOrder(state) > surveyOrder(staleReview));
    assert.deepEqual(state.answers, staleReview.answers);
    assert.equal(state.followUp, staleReview.followUp);
    assert.equal(JSON.parse(notices.at(-1)!.payload).stage, 'draft');
    await call({ action: 'submit_survey_response', draft_id: id, confirmed: 'true' }, true, 409);
    await call(oldSubmit, false, 409);
    state = await call(write('review_survey_response', expected), true);
    assert.ok(state.confirmation_id && state.confirmation_id !== staleReview.confirmation_id);
    const submit = write('submit_survey_response', { confirmation_id: state.confirmation_id, confirmed: true });
    await call({ ...submit, confirmed: false }, true, 409);
    const spokenSubmit = { action: 'submit_survey_response', draft_id: id, confirmed: 'true' };
    const [first, second] = await Promise.all([call(submit), call(spokenSubmit, true)]);
    assert.ok(first.receipt?.recordId);
    assert.deepEqual(second, first);
    assert.ok(surveyOrder(first) > surveyOrder(state));
    assert.ok(notices.some(n => JSON.parse(n.payload).stage === 'review'));
    assert.ok(notices.some(n => JSON.parse(n.payload).stage === 'submitted'));
    assert.deepEqual(await call(submit), first);
    assert.deepEqual(await call(load, true), first);
    await call(answer('rating', '5'), true, 409);
    db = new DatabaseSync(process.env.SURVEY_DB_PATH!);
    const rows = db.prepare('SELECT record_id,document FROM responses WHERE draft_id=?').all(id);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].record_id, first.receipt.recordId);
    const saved = JSON.parse(String(rows[0].document));
    assert.deepEqual(saved, first);
    assert.equal(saved.answers.rating.value, 4);
    assert.deepEqual(saved.answers.improvement, { status: 'skipped', value: null });
    assert.equal(saved.answers.detail.status, 'answered');
    assert.equal(saved.followUp, 'declined');
    const next = structuredClone({ ...state.definition, version: 2 });
    next.questions = next.questions.filter(q => q.id !== 'improvement');
    next.questions.find(q => q.id === 'rating')!.choices!.push('Excellent');
    next.questions.push({ id: 'extra', kind: 'text', label: '=Example,"quoted"', optional: true });
    db.prepare('INSERT INTO definitions VALUES (?,?,1,?)').run(next.id, 2, JSON.stringify(next));
    const fresh = () => call({ action: 'open' }, false, 200, { Authorization: 'Bearer ' + randomUUID() });
    assert.equal((await fresh()).definition.version, 2);
    assert.equal((await call(load)).definition.version, 1);
    const { POST: reports } = await import('../app/api/survey/reports/route');
    const requestReport = (key = '') => reports(new Request(endpoint + '/reports', {
      method: 'POST', headers: key ? { Authorization: 'Bearer ' + key } : {},
    }));
    delete process.env.SURVEY_REPORT_TOKEN;
    assert.equal((await requestReport()).status, 503);
    const key = randomUUID();
    process.env.SURVEY_REPORT_TOKEN = key;
    assert.equal((await requestReport()).status, 401);
    assert.equal((await requestReport(owner)).status, 401);
    const report = await requestReport(key);
    assert.equal(report.status, 200);
    assert.match(report.headers.get('Cache-Control')!, /no-store/);
    const data = await report.json();
    assert.equal(data.source, 'Sandbox');
    const [v2, v1] = data.versions;
    assert.equal(v2.version, 2);
    assert.equal(v2.responses, 0);
    assert.equal(v2.average, null);
    assert.equal(v1.responses, 1);
    assert.equal(v1.average, 4);
    assert.equal(v1.declined, 1);
    assert.equal(v1.questions.find((q: { id: string }) => q.id === 'improvement').skipped, 1);
    assert.ok(saved.receipt && saved.confirmation_id);
    for (const secret of [owner, id, saved.receipt.recordId, saved.confirmation_id, key, 'PRIVATE_COMMENT']) {
      assert.ok(!JSON.stringify(data).includes(secret));
    }
    const { questionRows, exportCsv } = await import('../lib/survey-report');
    const rowsForVersions = questionRows([v1, v2]);
    assert.equal(rowsForVersions.find(q => q.id === 'rating')!.change, 'Changed');
    assert.equal(rowsForVersions.find(q => q.id === 'improvement')!.change, 'Removed');
    assert.equal(rowsForVersions.find(q => q.id === 'extra')!.change, 'Added');
    assert.equal(rowsForVersions.find(q => q.id === 'detail')!.change, '');
    const csv = exportCsv([v1, v2]);
    assert.match(csv, /Sandbox/);
    assert.match(csv, /'=Example,""quoted""/);
    assert.ok(!csv.includes('PRIVATE_COMMENT') && !csv.includes(id));
    assert.ok(!exportCsv([v1]).includes('Example'));
    db.exec('UPDATE definitions SET published=0');
    const historical = await (await requestReport(key)).json();
    assert.deepEqual(historical.versions, [v1]);
    await call({ action: 'open' }, false, 404, { Authorization: 'Bearer ' + randomUUID() });
    db.exec('UPDATE voice_sessions SET expires=0');
    await call(load, true, 401);
    console.log('Survey passed: scoped RTM notifications, turn fallback, reconnect, atomic voice edits, branch invalidation, private reports, CSV and version comparison, scoped mock invite, shared voice/browser handlers, version pinning, corrections, skips, consent, replay and SQLite readback.');
  } finally {
    globalThis.fetch = originalFetch;
    Agent.prototype.createSession = original;
    db?.close();
    rmSync(temp, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
