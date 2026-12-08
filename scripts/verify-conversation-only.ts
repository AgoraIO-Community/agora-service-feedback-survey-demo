import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Agent } from 'agora-agents';
import { NextRequest } from 'next/server';
import { getScenarioTools } from '../lib/agent-tools';
import { getScenarioConfig, getScenarioPrompt } from '../lib/agent-config';
import { getScenarioPresentation } from '../lib/presentation';
import { DEMO_SESSION_HEADER } from '../lib/session-auth';

async function main() {
  const config = getScenarioConfig();
  assert.equal(getScenarioPresentation().id, config.id);
  assert.deepEqual(getScenarioTools(), []);
  assert.match(getScenarioPrompt(), /conversation-only|No external tools/);
  const landing = fs.readFileSync('components/LandingPage.tsx', 'utf8');
  assert.doesNotMatch(
    landing,
    /api\/scenarios|shopping_session_id|event_session_id|followUpApi|useShopping|useFollowUps/,
  );

  process.env.NEXT_PUBLIC_AGORA_APP_ID = '0123456789abcdef0123456789abcdef';
  process.env.NEXT_AGORA_APP_CERTIFICATE = 'fedcba9876543210fedcba9876543210';
  const { POST } = await import('../app/api/invite-agent/route');
  const originalCreate = Agent.prototype.createSession;
  const originalLegacyOrigin = process.env.TOP_TEN_SCENARIO_TOOL_BASE_URL;
  const originalToolBaseUrl = process.env.SCENARIO_TOOL_BASE_URL;
  let captured: Agent | null = null;
  let sessionOptions: unknown;
  let starts = 0;

  Agent.prototype.createSession = (function (this: Agent, options: unknown) {
    captured = this;
    sessionOptions = options;
    return {
      start: async () => {
        starts += 1;
        return 'survey-agent-' + starts;
      },
    };
  }) as unknown as typeof Agent.prototype.createSession;

  try {
    delete process.env.SCENARIO_TOOL_BASE_URL;
    // 1. Localhost fallback (with or without legacy env var): tools stay disabled so voice works locally.
    for (const origin of [undefined, 'https://legacy-tools.example.test']) {
      if (origin) process.env.TOP_TEN_SCENARIO_TOOL_BASE_URL = origin;
      else delete process.env.TOP_TEN_SCENARIO_TOOL_BASE_URL;
      const response = await POST(
        new NextRequest('http://localhost/api/invite-agent', {
          method: 'POST',
          body: JSON.stringify({
            requester_id: 'voice-user',
            channel_name: 'voice-only-channel',
          }),
        }),
      );
      const result = await response.json();
      assert.equal(
        response.status,
        200,
        'A voice conversation must start cleanly on http://localhost: ' +
          JSON.stringify(result),
      );
      const actual = captured as unknown as Agent;
      assert.equal(actual.advancedFeatures?.enable_rtm, true);
      assert.equal(actual.advancedFeatures?.enable_tools, false);
      assert.deepEqual(actual.llm?.tools ?? [], []);
      assert.equal(actual.fillerWords, undefined);
      assert.deepEqual((sessionOptions as { remoteUids: string[] }).remoteUids, [
        'voice-user',
      ]);
      assert.equal(actual.instructions, getScenarioPrompt(config.id));
    }

    // 2. HTTPS tool activation via SCENARIO_TOOL_BASE_URL.
    process.env.SCENARIO_TOOL_BASE_URL = 'https://survey-tools.example.test';
    const httpsEnvRes = await POST(
      new NextRequest('http://localhost/api/invite-agent', {
        method: 'POST',
        headers: { cookie: 'agora-workspace-09=' + 'A'.repeat(43) },
        body: JSON.stringify({
          requester_id: 'survey-user-1',
          channel_name: 'survey-chan-1',
        }),
      }),
    );
    assert.equal(httpsEnvRes.status, 200);
    const httpsEnvAgent = captured as unknown as Agent;
    assert.equal(httpsEnvAgent.advancedFeatures?.enable_rtm, true);
    assert.equal(httpsEnvAgent.advancedFeatures?.enable_tools, true);
    assert.equal(httpsEnvAgent.fillerWords?.enable, true);
    assert.equal(
      httpsEnvAgent.fillerWords?.trigger?.fixed_time_config?.response_wait_ms,
      1500,
    );
    const envTools = httpsEnvAgent.llm?.tools ?? [];
    assert.deepEqual(
      envTools.map((t) => t.function.name),
      ['get_survey_definition', 'save_survey_answer', 'submit_survey_response'],
    );
    for (const tool of envTools) {
      assert.ok(
        tool.server.url.startsWith('https://survey-tools.example.test/api/tools/'),
      );
      assert.ok(tool.server.headers?.[DEMO_SESSION_HEADER]);
      assert.doesNotMatch(
        tool.server.headers?.[DEMO_SESSION_HEADER] ?? '',
        /\{\{args\./,
      );
    }
    assert.equal(
      httpsEnvAgent.instructions,
      getScenarioPrompt(config.id, { toolsEnabled: true }),
    );

    // 3. An HTTPS request origin cannot activate tools without configured origin.
    delete process.env.SCENARIO_TOOL_BASE_URL;
    const httpsOriginRes = await POST(
      new NextRequest('https://survey-app.example.test/api/invite-agent', {
        method: 'POST',
        body: JSON.stringify({
          requester_id: 'survey-user-2',
          channel_name: 'survey-chan-2',
        }),
      }),
    );
    assert.equal(httpsOriginRes.status, 200);
    const httpsOriginAgent = captured as unknown as Agent;
    assert.equal(httpsOriginAgent.advancedFeatures?.enable_tools, false);
    assert.deepEqual(httpsOriginAgent.llm?.tools ?? [], []);
    assert.equal(starts, 4);
  } finally {
    Agent.prototype.createSession = originalCreate;
    if (originalLegacyOrigin === undefined) {
      delete process.env.TOP_TEN_SCENARIO_TOOL_BASE_URL;
    } else {
      process.env.TOP_TEN_SCENARIO_TOOL_BASE_URL = originalLegacyOrigin;
    }
    if (originalToolBaseUrl === undefined) {
      delete process.env.SCENARIO_TOOL_BASE_URL;
    } else {
      process.env.SCENARIO_TOOL_BASE_URL = originalToolBaseUrl;
    }
  }
  console.log(
    'Conversation-only localhost fallback & HTTPS tool activation passed: ' +
      config.id,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
