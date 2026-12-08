import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { NextRequest } from 'next/server';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'survey-domain-verify-'));
const tempDbPath = path.join(tempDir, 'survey-test.sqlite');
process.env.SCENARIO_DB_PATH = tempDbPath;
process.env.NEXT_AGORA_APP_CERTIFICATE = 'fedcba9876543210fedcba9876543210';

async function main() {
  const {
    DEFAULT_SURVEY_ID,
    SURVEY_VERSION,
    SurveyStoreError,
    getSurveyDefinition,
    getWorkspaceState,
    saveSurveyAnswer,
    setFollowUpPreference,
    submitSurveyResponse,
  } = await import('../lib/survey-store');
  const { getScenarioTools } = await import('../lib/agent-tools');
  const { DEMO_SESSION_HEADER, signDemoSessionToken } = await import(
    '../lib/session-auth'
  );
  const { POST: toolRoute } = await import('../app/api/tools/[tool]/route');
  const { GET: workspaceGet, POST: workspacePost } = await import(
    '../app/api/workspace/route'
  );

  // 1. Versioned survey definition derived from SCENARIO_KNOWLEDGE.
  const def = getSurveyDefinition({ surveyId: DEFAULT_SURVEY_ID });
  assert.equal(def.surveyId, 'srv-post-support-v1');
  assert.equal(def.version, SURVEY_VERSION);
  assert.equal(def.ratingScale.minimum, 1);
  assert.equal(def.ratingScale.maximum, 5);
  assert.equal(def.ratingScale.anchors['1'], 'Very dissatisfied');
  assert.equal(def.ratingScale.anchors['5'], 'Very satisfied');
  assert.equal(def.items.length, 5);
  assert.deepEqual(
    def.items.map((i) => i.questionId),
    ['q1', 'q2', 'q3', 'q4', 'q5'],
  );

  const browserStart = await workspaceGet(new NextRequest('http://localhost/api/workspace'));
  const cookie = browserStart.headers.get('set-cookie')!.split(';')[0];
  const { draft: browserDraft } = await browserStart.json();
  const participantId = browserDraft.participantId as string;
  const channelName = 'survey-verify-chan';

  // 2. Reject out-of-range ratings (0, 6, 3.5) with 400 validation error at store & HTTP boundary.
  for (const invalidRating of [0, 6, 3.5]) {
    assert.throws(
      () =>
        saveSurveyAnswer({
          participantId,
          channelName,
          questionId: 'q1',
          status: 'answered',
          ratingValue: invalidRating,
        }),
      (err: unknown) =>
        err instanceof SurveyStoreError && err.status === 400,
    );

    const sessionToken = signDemoSessionToken({
      channelName,
      requesterId: participantId,
    });
    const toolRes = await toolRoute(
      new NextRequest('http://localhost/api/tools/save_survey_answer', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [DEMO_SESSION_HEADER]: sessionToken,
        },
        body: JSON.stringify({
          expected_revision: 1,
          question_id: 'q1',
          status: 'answered',
          rating_value: invalidRating,
        }),
      }),
      { params: Promise.resolve({ tool: 'save_survey_answer' }) },
    );
    assert.equal(
      toolRes.status,
      400,
      `Expected HTTP 400 for out-of-range rating ${invalidRating}`,
    );
  }

  // Unauthorized tool request must fail with 401.
  const unauthRes = await toolRoute(
    new NextRequest('http://localhost/api/tools/get_survey_definition', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }),
    { params: Promise.resolve({ tool: 'get_survey_definition' }) },
  );
  assert.equal(unauthRes.status, 401);

  // 3. Record initial rating (2), correct it (4), explicitly skip q2, answer q3, leave q4/q5 unanswered,
  //    decline follow-up (followUpOptIn: false), reject stale revision, then submit twice with same confirmationId.
  const initialDraft = saveSurveyAnswer({
    participantId,
    channelName,
    questionId: 'q1',
    status: 'answered',
    ratingValue: 2,
  });
  assert.equal(initialDraft.answers.q1.ratingValue, 2);

  const correctedDraft = saveSurveyAnswer({
    participantId,
    channelName,
    questionId: 'q1',
    status: 'answered',
    ratingValue: 4,
  });
  assert.equal(correctedDraft.answers.q1.ratingValue, 4);
  assert.ok(correctedDraft.draftRevision > initialDraft.draftRevision);

  const skippedDraft = saveSurveyAnswer({
    participantId,
    channelName,
    questionId: 'q2',
    status: 'skipped',
  });
  assert.equal(skippedDraft.answers.q2.status, 'skipped');
  assert.equal(skippedDraft.answers.q2.ratingValue, null);
  assert.equal(skippedDraft.answers.q4.status, 'unanswered');
  assert.equal(skippedDraft.answers.q5.status, 'unanswered');

  const textDraft = saveSurveyAnswer({
    participantId,
    channelName,
    questionId: 'q3',
    status: 'answered',
    textValue: 'Clear step-by-step troubleshooting',
  });
  assert.equal(textDraft.answers.q3.status, 'answered');

  const finalDraft = setFollowUpPreference({
    participantId,
    channelName,
    followUpOptIn: false,
    contactMethod: 'email@example.com', // must be ignored/cleared when followUpOptIn === false
  });
  assert.equal(finalDraft.followUpOptIn, false);
  assert.equal(finalDraft.followUpContactNote, null);

  // Stale revision must be rejected with 409.
  assert.throws(
    () =>
      submitSurveyResponse({
        participantId,
        draftId: finalDraft.draftId,
        approvedRevision: initialDraft.draftRevision,
        followUpOptIn: false,
        confirmationId: 'CONF-STALE',
      }),
    (err: unknown) =>
      err instanceof SurveyStoreError && err.status === 409,
  );

  // Cross-participant submission must be rejected with 403.
  assert.throws(
    () =>
      submitSurveyResponse({
        participantId: 'other-participant',
        draftId: finalDraft.draftId,
        approvedRevision: finalDraft.draftRevision,
        followUpOptIn: false,
        confirmationId: 'CONF-HIJACK',
      }),
    (err: unknown) =>
      err instanceof SurveyStoreError && err.status === 403,
  );

  assert.throws(() => submitSurveyResponse({ participantId, draftId: finalDraft.draftId,
    approvedRevision: finalDraft.draftRevision, followUpOptIn: true, confirmationId: 'CONF-CONSENT' }),
    (err: unknown) => err instanceof SurveyStoreError && err.status === 409);

  // Submit twice with identical confirmationId -> idempotent replay returns same SRV-... receipt.
  const confirmationId = 'CONF-VERIFY-001';
  const firstReceipt = submitSurveyResponse({
    participantId,
    draftId: finalDraft.draftId,
    approvedRevision: finalDraft.draftRevision,
    followUpOptIn: false,
    confirmationId,
  });
  assert.throws(() => submitSurveyResponse({ participantId, draftId: finalDraft.draftId,
    approvedRevision: finalDraft.draftRevision, followUpOptIn: true, confirmationId }),
    (err: unknown) => err instanceof SurveyStoreError && err.status === 409);
  assert.match(firstReceipt.responseId, /^SRV-/);
  assert.equal(firstReceipt.idempotentReplay, false);
  assert.equal(firstReceipt.followUpOptIn, false);
  assert.equal(firstReceipt.followUpContactNote, null);
  assert.equal(firstReceipt.metrics.averageRating, 4.0);
  assert.equal(firstReceipt.metrics.answeredRatingCount, 1);
  assert.equal(firstReceipt.metrics.skippedRatingCount, 1);
  assert.equal(firstReceipt.progress.answered, 2); // q1, q3
  assert.equal(firstReceipt.progress.skipped, 1); // q2
  assert.equal(firstReceipt.progress.unanswered, 2); // q4, q5
  assert.equal(firstReceipt.sandboxLabel, 'Sandbox — simulated survey response');

  const tools = getScenarioTools({
    baseUrl: 'https://survey-tools.example.test',
    channelName,
    requesterId: participantId,
  });
  const submitTool = tools.find(
    (t) => t.function.name === 'submit_survey_response',
  );
  assert.ok(submitTool);
  const replayRes = await toolRoute(
    new NextRequest('http://localhost/api/tools/submit_survey_response', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [DEMO_SESSION_HEADER]:
          submitTool.server.headers?.[DEMO_SESSION_HEADER] ?? '',
      },
      body: JSON.stringify({
        draft_id: finalDraft.draftId,
        approved_revision: finalDraft.draftRevision,
        follow_up_opt_in: false,
        confirmation_id: confirmationId,
      }),
    }),
    { params: Promise.resolve({ tool: 'submit_survey_response' }) },
  );
  assert.equal(replayRes.status, 200);
  const replayBody = (await replayRes.json()) as {
    receipt: typeof firstReceipt;
  };
  assert.equal(replayBody.receipt.responseId, firstReceipt.responseId);
  assert.equal(replayBody.receipt.idempotentReplay, true);

  // Verify SQLite holds exactly 1 response record with corrected rating 4, explicit skipped vs unanswered.
  const inspectDb = new DatabaseSync(tempDbPath);
  const rows = inspectDb
    .prepare(`SELECT * FROM survey_responses WHERE participant_id = ?`)
    .all(participantId) as Array<{
    response_id: string;
    follow_up_opt_in: number;
    items_json: string;
    summary_json: string;
  }>;
  assert.equal(rows.length, 1, 'Expected exactly 1 persisted SQLite response');
  assert.equal(rows[0].response_id, firstReceipt.responseId);
  assert.equal(rows[0].follow_up_opt_in, 0);

  const storedItems = JSON.parse(rows[0].items_json) as Array<{
    questionId: string;
    status: string;
    ratingValue: number | null;
  }>;
  const q1 = storedItems.find((i) => i.questionId === 'q1');
  const q2 = storedItems.find((i) => i.questionId === 'q2');
  const q4 = storedItems.find((i) => i.questionId === 'q4');
  assert.equal(q1?.status, 'answered');
  assert.equal(q1?.ratingValue, 4);
  assert.equal(q2?.status, 'skipped');
  assert.equal(q2?.ratingValue, null);
  assert.equal(q4?.status, 'unanswered');

  const storedSummary = JSON.parse(rows[0].summary_json) as {
    metrics: { averageRating: number; answeredRatingCount: number };
  };
  assert.equal(storedSummary.metrics.averageRating, 4.0);
  assert.equal(storedSummary.metrics.answeredRatingCount, 1);

  // 4. Verify workspace HTTP GET & POST integration matches stored receipt.
  const wsGetRes = await workspaceGet(
    new NextRequest(
      `http://localhost/api/workspace?participantId=ignored`,
      { headers: { cookie } },
    ),
  );
  assert.equal(wsGetRes.status, 200);
  const wsGetBody = (await wsGetRes.json()) as {
    receipt: typeof firstReceipt | null;
  };
  assert.equal(wsGetBody.receipt?.responseId, firstReceipt.responseId);

  const isolated = await workspaceGet(new NextRequest(
    `http://localhost/api/workspace?participantId=${participantId}`,
  ));
  assert.equal((await isolated.json()).receipt, null);
  const otherCookie = isolated.headers.get('set-cookie')!.split(';')[0];
  const wsPostInvalid = await workspacePost(
    new NextRequest('http://localhost/api/workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: otherCookie },
      body: JSON.stringify({
        participantId: 'resp-verify-02',
        action: 'save_answer',
        questionId: 'q1',
        expectedRevision: 1,
        status: 'answered',
        ratingValue: 6,
      }),
    }),
  );
  assert.equal(wsPostInvalid.status, 400);

  const staleAnswer = await workspacePost(new NextRequest('http://localhost/api/workspace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: otherCookie },
    body: JSON.stringify({
      action: 'save_answer',
      questionId: 'q1',
      status: 'answered',
      expectedRevision: 2,
      ratingValue: 4,
    }),
  }));
  assert.equal(staleAnswer.status, 409);
  assert.equal((await staleAnswer.json()).code, 'STALE_REVISION');

  const stateCheck = getWorkspaceState({ participantId });
  assert.equal(stateCheck.receipt?.responseId, firstReceipt.responseId);

  console.log(
    'Domain verification passed: validation, skipped vs unanswered, separate follow-up opt-in, and idempotent SQLite submission.',
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
