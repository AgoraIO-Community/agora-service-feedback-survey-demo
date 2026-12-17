import assert from 'node:assert/strict';
import { AgoraClient } from 'agora-agents';
import { POST as hangup } from '../app/api/stop-conversation/route';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { POST as submit } from '../app/api/survey/route';
import { POST as reports, DELETE as reset } from '../app/api/survey/reports/route';
import { POST as voice } from '../app/api/survey/voice/route';
import { bindAgent, cleanupExpired, endVoice, issueVoiceTicket } from '../lib/survey-store';
import { database } from '../lib/survey-database';
import { newVisitor, visitorCookie } from '../lib/survey-visitor';

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'survey-live-'));
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_AUTH_TOKEN;
  delete process.env.VERCEL;
  delete process.env.AGORA_CUSTOMER_ID;
  process.env.SURVEY_DB_PATH = join(dir, 'test.sqlite');
  process.env.SURVEY_MODE = 'live';
  process.env.SURVEY_COOKIE_SECRET = randomUUID();
  const owner = randomUUID();
  const a = newVisitor(), b = newVisitor();
  const db = await database();
  const request = (cookie: string, body: object = {}, token: string = owner) =>
    new Request('http://localhost/api/survey', {
      method: 'POST', body: JSON.stringify(body),
      headers: { authorization: 'Bearer ' + token, cookie: visitorCookie + '=' + cookie, 'x-survey-reset': 'confirm' },
    });
  async function answer(cookie: string, rating: number) {
    const call = async (body: object) => {
      const response = await submit(request(cookie, body));
      assert.equal(response.status, 200);
      return response.json();
    };
    const { draft_id } = await call({ action: 'open' });
    const { revision } = await call({ action: 'save_survey_answer', draft_id, revision: 0, question_id: 'rating', status: 'answered', value: rating });
    const { confirmation_id } = await call({ action: 'review_survey_response', draft_id, revision });
    await call({ action: 'submit_survey_response', draft_id, revision, confirmation_id, confirmed: true });
    return draft_id;
  }
  try {
    assert.equal((await reports(request(a + 'tampered'))).status, 401);
    const stats = async (cookie: string) => {
      const data = await (await reports(request(cookie))).json();
      assert.equal(data.currentVersion, 1);
      assert.equal(data.visitorVersions.length, 1);
      const [browser] = data.visitorVersions;
      assert.equal(browser.responses, data.versions[0].responses - 10);
      assert.equal(browser.questions.find((q: { id: string }) => q.id === 'rating').answered, browser.rated);
      assert.equal(data.versions[1].average, 3.5, 'The sample-only comparison must stay constant');
      return data.versions[0];
    };
    const initial = await stats(a);
    const [one, two] = await Promise.all([answer(a, 5), answer(b, 1)]);
    assert.notEqual(one, two);
    const report = await (await reports(request(a))).json();
    assert.equal(report.visitorVersions[0].average, 5);
    assert.equal(report.visitorVersions[0].granted, 0);
    assert.equal(report.visitorVersions[0].declined, 0);
    assert.equal(report.versions[0].samples, 10);
    assert.equal(report.versions[0].average, 4.18);
    assert.ok(!JSON.stringify(report).includes(one));
    const { questionRows, exportCsv } = await import('../lib/survey-report');
    assert.equal(questionRows(report.versions).find(q => q.id === 'improvement')?.change, 'Added');
    assert.match(exportCsv(report.visitorVersions), /"Sandbox","1","1","1","5","5"/);
    assert.ok(!exportCsv(report.visitorVersions).includes('"Sandbox","0"'));
    assert.equal((await stats(a)).responses, initial.responses + 1);
    const other = await stats(b);
    assert.ok((await stats(a)).average > other.average);
    const activeDraft = (await (await submit(request(b, { action: 'open' }, randomUUID()))).json()).draft_id;
    const activeTicket = await issueVoiceTicket(activeDraft, 'starting');
    const canReset = async (cookie: string) => !(await (await reports(request(cookie))).json()).voiceActive;
    assert.equal(await canReset(b), false);
    assert.equal((await reset(request(b))).status, 409, 'Starting calls also protect this visitor');
    await bindAgent(activeTicket, 'in-call');
    assert.equal((await reset(request(b))).status, 409);
    assert.deepEqual(await stats(b), other);
    assert.equal(await canReset(a), true);
    assert.equal((await reset(request(a))).status, 200);
    await assert.rejects(issueVoiceTicket(one, 'late'), /draft/i);
    await endVoice('in-call');
    assert.equal(await canReset(b), true);
    assert.deepEqual(await stats(a), initial);
    assert.deepEqual(await stats(b), other);
    const read = (ticket: string) => voice(request('', { action: 'get_survey_definition', survey_id: 'service-feedback' }, ticket));
    const old = await issueVoiceTicket(two, 'previous');
    await bindAgent(old, 'old');
    const fresh = await issueVoiceTicket(two, 'next');
    await bindAgent(fresh, 'new');
    await endVoice('old');
    assert.equal((await read(old)).status, 401);
    assert.equal((await read(fresh)).status, 200);
    process.env.NEXT_PUBLIC_AGORA_APP_ID = '0123456789abcdef0123456789abcdef';
    process.env.NEXT_AGORA_APP_CERTIFICATE = 'fedcba9876543210fedcba9876543210';
    process.env.SURVEY_TOOL_ORIGIN = 'https://survey.example.test';
    const realStop = AgoraClient.prototype.stopAgent;
    const stopped: string[] = [];
    AgoraClient.prototype.stopAgent = (async (agent: string) => {
      stopped.push(agent);
      if (agent === 'unreachable') throw new Error('Test provider unavailable');
    }) as typeof realStop;
    const stop = (agent_id: string) => hangup(request(b, { agent_id }));
    try {
      await db.execute("CREATE TRIGGER reject_ticket_delete BEFORE DELETE ON voice_sessions BEGIN SELECT RAISE(ABORT,'Test cleanup failure'); END");
      const response = await stop('new');
      assert.deepEqual(stopped, ['new'], 'Cleanup must never block the provider stop');
      assert.equal(response.status, 200);
      assert.equal((await read(fresh)).status, 401, 'Deletion failure must fall back to expiring the ticket');
      await db.execute('DROP TRIGGER reject_ticket_delete');
      const offline = await issueVoiceTicket(two, 'cleanup-offline');
      await bindAgent(offline, 'cleanup-offline');
      await db.execute("CREATE TRIGGER reject_ticket_delete BEFORE DELETE ON voice_sessions BEGIN SELECT RAISE(ABORT,'Test cleanup failure'); END");
      await db.execute("CREATE TRIGGER reject_ticket_update BEFORE UPDATE ON voice_sessions BEGIN SELECT RAISE(ABORT,'Test update failure'); END");
      const pending = await stop('cleanup-offline');
      assert.deepEqual(await pending.json(), { success: true, cleanupPending: true });
      assert.equal(stopped.at(-1), 'cleanup-offline');
      await db.execute('DROP TRIGGER reject_ticket_update');
      await db.execute('DROP TRIGGER reject_ticket_delete');
      assert.equal((await stop('cleanup-offline')).status, 200);
      assert.equal((await read(offline)).status, 401);
      const last = await issueVoiceTicket(two, 'outage');
      await bindAgent(last, 'unreachable');
      assert.equal((await stop('unreachable')).status, 500);
      assert.equal((await read(last)).status, 401);
    } finally {
      AgoraClient.prototype.stopAgent = realStop;
      delete process.env.SURVEY_TOOL_ORIGIN;
    }
    await issueVoiceTicket(two, 'expired-call');
    await db.execute('UPDATE voice_sessions SET expires=1');
    assert.equal(await canReset(b), true);
    assert.equal((await reset(request(b))).status, 200);
    await answer(b, 3);
    const afterReset = (await (await submit(request(b, { action: 'open' }))).json()).draft_id;
    await issueVoiceTicket(afterReset, 'another');
    await db.execute('UPDATE drafts SET expires=1');
    assert.deepEqual(await stats(b), initial);
    await cleanupExpired();
    for (const table of ['drafts', 'responses', 'voice_sessions']) {
      assert.equal((await db.execute('SELECT COUNT(*) AS n FROM ' + table)).rows[0].n, 0);
    }
    console.log('Live Survey passed: concurrent visitors, reset isolation, expiry, ticket replacement, stop, cascaded deletion.');
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
