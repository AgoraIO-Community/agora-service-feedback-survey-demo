import type { LlmTool } from 'agora-agents';
import { DEMO_SESSION_HEADER, signDemoSessionToken } from './session-auth';

export interface GetScenarioToolsOptions {
  baseUrl?: string;
  channelName?: string;
  requesterId?: string;
  secret?: string;
}

export function getScenarioTools(
  options?: GetScenarioToolsOptions,
): LlmTool[] {
  const rawBaseUrl = options?.baseUrl?.trim();
  const channelName = options?.channelName?.trim();
  const requesterId = options?.requesterId?.trim();

  if (
    !rawBaseUrl ||
    !rawBaseUrl.startsWith('https://') ||
    !channelName ||
    !requesterId
  ) {
    return [];
  }

  const baseUrl = rawBaseUrl.replace(/\/+$/, '');
  const sessionToken = signDemoSessionToken({
    channelName,
    requesterId,
    secret: options?.secret,
  });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    [DEMO_SESSION_HEADER]: sessionToken,
  };

  return [
    {
      type: 'function',
      execution: { mode: 'sync' },
      function: {
        name: 'get_survey_definition',
        description:
          'Fetch the versioned post-support survey definition (1-5 rating scale anchors, 5 questions q1-q5, branching rules) and the respondent current draft state.',
        parameters: {
          type: 'object',
          additionalProperties: false,
          properties: {
            survey_id: {
              type: 'string',
              description:
                'Survey identifier. Defaults to "srv-post-support-v1".',
            },
          },
          required: [],
        },
      },
      server: {
        method: 'POST',
        url: `${baseUrl}/api/tools/get_survey_definition`,
        headers,
        timeout_ms: 10000,
        body: {
          tool_call_id: '{{tool_call_id}}',
          survey_id: '{{args.survey_id}}',
        },
      },
    },
    {
      type: 'function',
      execution: { mode: 'sync' },
      function: {
        name: 'save_survey_answer',
        description:
          'Save or update a single survey item (q1-q5) on the respondent draft. Supports explicit "answered", "skipped", or "unanswered" states. Ratings (q1, q2) must be integers 1 to 5.',
        parameters: {
          type: 'object',
          additionalProperties: false,
          properties: {
            survey_id: {
              type: 'string',
              description:
                'Survey identifier. Defaults to "srv-post-support-v1".',
            },
            question_id: {
              type: 'string',
              enum: ['q1', 'q2', 'q3', 'q4', 'q5'],
              description: 'Question identifier from get_survey_definition.',
            },
            status: {
              type: 'string',
              enum: ['answered', 'skipped', 'unanswered'],
              description:
                'Explicit item status: "answered" when answered, "skipped" when explicitly declined, "unanswered" to clear.',
            },
            expected_revision: {
              type: 'integer',
              minimum: 1,
              description: 'Latest draftRevision returned by get_survey_definition or save_survey_answer.',
            },
            rating_value: {
              type: 'integer',
              minimum: 1,
              maximum: 5,
              description:
                'Integer rating 1 to 5 when question_id is q1 or q2 and status is "answered".',
            },
            text_value: {
              type: 'string',
              description:
                'Verbatim text feedback when question_id is q3, q4, or q5 and status is "answered".',
            },
          },
          required: ['question_id', 'status', 'expected_revision'],
        },
      },
      server: {
        method: 'POST',
        url: `${baseUrl}/api/tools/save_survey_answer`,
        headers,
        timeout_ms: 10000,
        body: {
          tool_call_id: '{{tool_call_id}}',
          survey_id: '{{args.survey_id}}',
          question_id: '{{args.question_id}}',
          status: '{{args.status}}',
          expected_revision: '{{args.expected_revision}}',
          rating_value: '{{args.rating_value}}',
          text_value: '{{args.text_value}}',
        },
      },
    },
    {
      type: 'function',
      execution: { mode: 'sync' },
      function: {
        name: 'submit_survey_response',
        description:
          'Submit the confirmed survey draft idempotently and record separate follow-up permission. Only call after reading back a recap and receiving explicit respondent confirmation.',
        parameters: {
          type: 'object',
          additionalProperties: false,
          properties: {
            survey_id: {
              type: 'string',
              description:
                'Survey identifier. Defaults to "srv-post-support-v1".',
            },
            draft_id: {
              type: 'string',
              description: 'Draft identifier returned by save_survey_answer.',
            },
            approved_revision: {
              type: 'integer',
              minimum: 1,
              description:
                'Latest draftRevision confirmed by the respondent.',
            },
            follow_up_opt_in: {
              type: 'boolean',
              description:
                'Separate respondent consent for follow-up contact (true or false). Never infer from ratings or feedback.',
            },
            follow_up_contact_note: {
              type: 'string',
              description:
                'Optional contact preference note only when follow_up_opt_in is true.',
            },
            confirmation_id: {
              type: 'string',
              description:
                'Idempotency key for this confirmed submission attempt.',
            },
          },
          required: [
            'draft_id',
            'approved_revision',
            'follow_up_opt_in',
            'confirmation_id',
          ],
        },
      },
      server: {
        method: 'POST',
        url: `${baseUrl}/api/tools/submit_survey_response`,
        headers,
        timeout_ms: 10000,
        body: {
          tool_call_id: '{{tool_call_id}}',
          survey_id: '{{args.survey_id}}',
          draft_id: '{{args.draft_id}}',
          approved_revision: '{{args.approved_revision}}',
          follow_up_opt_in: '{{args.follow_up_opt_in}}',
          follow_up_contact_note: '{{args.follow_up_contact_note}}',
          confirmation_id: '{{args.confirmation_id}}',
        },
      },
    },
  ];
}
