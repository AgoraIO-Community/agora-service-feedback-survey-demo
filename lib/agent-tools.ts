import type { LlmTool } from 'agora-agents';
import type { Definition } from './survey';

// The hosted callback interpolates flat strings. Require an explicit choice for every field.
function turnFields(definition: Definition, review = false) {
  const fields: Record<string, object> = {};
  for (const q of definition.questions) {
    const choices = q.choices ?? [];
    if (q.kind === 'text') {
      if (review) {
        fields[q.id + '_status'] = { type: 'string', enum: ['answered', 'skipped', 'unanswered'] };
        continue;
      }
      fields[q.id + '_status'] = {
        type: 'string', description: q.label + ' Default keep. A missing answer is not a skip.', enum: ['keep', 'answered', ...(q.optional ? ['skipped'] : [])],
      };
      fields[q.id + '_value'] = { type: 'string', description: 'Caller wording if answered, otherwise an empty string.' };
    } else {
      fields[q.id] = {
        type: 'string', description: q.label,
        enum: [...(review ? ['unanswered', 'skipped'] : q.optional ? ['keep', 'skip'] : ['keep']),
          ...choices.map((c, i) => q.kind === 'rating' ? String(i + 1) : c)],
      };
    }
  }
  fields.follow_up = {
    type: 'string', enum: [review ? 'unanswered' : 'keep', 'granted', 'declined'],
    description: 'Only change for an explicit permission or refusal of follow-up contact.',
  };
  return fields;
}

export function getScenarioTools(delivery?: { origin: string; ticket: string; draftId: string; definition: Definition }): LlmTool[] {
  if (!delivery) return [];
  const server = {
    method: 'POST' as const, url: delivery.origin + '/api/survey/voice', timeout_ms: 10000,
    headers: { Authorization: 'Bearer ' + delivery.ticket, 'Content-Type': 'application/json' },
  };
  function tool(name: string, description: string, properties: Record<string, object>): LlmTool {
    const keys = Object.keys(properties);
    return {
      type: 'function',
      function: { name, description, parameters: { type: 'object', additionalProperties: false, properties, required: keys } },
      server: { ...server, body: { action: name, draft_id: delivery!.draftId, ...Object.fromEntries(keys.map(key => [key, '{{args.' + key + '}}'])) } },
    };
  }
  return [
    tool('get_survey_definition', 'Load the published questionnaire and current draft. Call first and again after conflicts.', { survey_id: { type: 'string', enum: [delivery.definition.id] } }),
    tool('save_survey_turn', 'Save ALL explicit answers, corrections, skips and contact choices in this turn together. Use keep for every unmentioned field. Check the returned draft before speaking.', {
      ...turnFields(delivery.definition),
    }),
    tool('review_survey_response', 'Check the intended recap against the saved draft. Include every answer status and contact decision. Only read back a successful review and then ask for submission confirmation.', {
      ...turnFields(delivery.definition, true),
    }),
    tool('submit_survey_response', 'Submit only after explicit agreement to submit this reviewed revision. The server checks the last successful review for this call.', {
      confirmed: { type: 'boolean', enum: [true] },
    }),
  ];
}
