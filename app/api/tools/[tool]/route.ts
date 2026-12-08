import { NextRequest, NextResponse } from 'next/server';
import {
  DEMO_SESSION_HEADER,
  verifyDemoSessionToken,
} from '@/lib/session-auth';
import {
  DEFAULT_SURVEY_ID,
  SurveyStoreError,
  getSurveyDefinition,
  getWorkspaceState,
  saveSurveyAnswer,
  submitSurveyResponse,
} from '@/lib/survey-store';

function cleanTemplateString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || /^\{\{[^}]+\}\}$/.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

function cleanTemplateNumber(value: unknown): unknown {
  if (typeof value === 'string' && /^\{\{[^}]+\}\}$/.test(value.trim())) {
    return undefined;
  }
  return value;
}

function cleanTemplateBoolean(value: unknown): unknown {
  if (typeof value === 'string' && /^\{\{[^}]+\}\}$/.test(value.trim())) {
    return undefined;
  }
  return value;
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ tool: string }> },
) {
  try {
    const session = verifyDemoSessionToken(
      request.headers.get(DEMO_SESSION_HEADER),
    );
    if (!session) {
      return NextResponse.json(
        {
          error: 'Unauthorized: invalid or missing X-Demo-Session header',
          code: 'UNAUTHORIZED',
        },
        { status: 401 },
      );
    }

    const { tool } = await context.params;
    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const surveyId =
      cleanTemplateString(body.survey_id) ||
      cleanTemplateString(body.surveyId) ||
      DEFAULT_SURVEY_ID;

    if (tool === 'get_survey_definition') {
      const definition = getSurveyDefinition({ surveyId });
      const state = getWorkspaceState({
        participantId: session.requesterId,
        channelName: session.channelName,
        surveyId,
      });
      return NextResponse.json({
        definition,
        draft: state.draft,
        receipt: state.receipt,
        source: 'sandbox',
        sandboxLabel: definition.sandboxLabel,
        updatedAt: new Date().toISOString(),
      });
    }

    if (tool === 'save_survey_answer') {
      const expectedRevision = cleanTemplateNumber(body.expected_revision);
      if (typeof expectedRevision !== 'number' || !Number.isInteger(expectedRevision)) {
        return NextResponse.json(
          { error: 'A current draft revision is required.', code: 'INVALID_REVISION' },
          { status: 400 },
        );
      }
      const questionId =
        cleanTemplateString(body.question_id) ??
        cleanTemplateString(body.questionId) ??
        '';
      const status = cleanTemplateString(body.status) ?? '';
      const ratingValue = cleanTemplateNumber(
        body.rating_value !== undefined ? body.rating_value : body.ratingValue,
      );
      const textValue = cleanTemplateString(
        body.text_value !== undefined ? body.text_value : body.textValue,
      );

      const draft = saveSurveyAnswer({
        participantId: session.requesterId,
        channelName: session.channelName,
        surveyId,
        expectedRevision,
        questionId,
        status,
        ratingValue,
        textValue,
      });
      return NextResponse.json({
        draft,
        source: 'sandbox',
        sandboxLabel: draft.sandboxLabel,
        updatedAt: draft.updatedAt,
      });
    }

    if (tool === 'submit_survey_response') {
      const draftId =
        cleanTemplateString(body.draft_id) ?? cleanTemplateString(body.draftId);
      const approvedRevision = cleanTemplateNumber(
        body.approved_revision !== undefined
          ? body.approved_revision
          : body.approvedRevision,
      ) as number;
      const followUpOptIn = cleanTemplateBoolean(
        body.follow_up_opt_in !== undefined
          ? body.follow_up_opt_in
          : body.followUpOptIn,
      ) as boolean | undefined;
      const followUpContactNote =
        cleanTemplateString(body.follow_up_contact_note) ??
        cleanTemplateString(body.followUpContactNote) ??
        null;
      const confirmationId =
        cleanTemplateString(body.confirmation_id) ??
        cleanTemplateString(body.confirmationId) ??
        cleanTemplateString(body.tool_call_id) ??
        '';

      const receipt = submitSurveyResponse({
        participantId: session.requesterId,
        surveyId,
        draftId,
        approvedRevision,
        followUpOptIn,
        followUpContactNote,
        confirmationId,
      });

      return NextResponse.json({
        receipt,
        source: 'sandbox',
        sandboxLabel: receipt.sandboxLabel,
        updatedAt: receipt.submittedAt,
      });
    }

    return NextResponse.json(
      { error: `Unknown tool: ${tool}`, code: 'UNKNOWN_TOOL' },
      { status: 404 },
    );
  } catch (error) {
    if (error instanceof SurveyStoreError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status },
      );
    }
    console.error('Tool route error:', error);
    return NextResponse.json(
      { error: 'Failed to execute survey tool' },
      { status: 500 },
    );
  }
}
