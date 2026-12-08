import { NextRequest, NextResponse } from 'next/server';
import { getWorkspaceSession } from '@/lib/workspace-session';
import {
  DEFAULT_SURVEY_ID,
  SurveyStoreError,
  getWorkspaceState,
  saveSurveyAnswer,
  setFollowUpPreference,
  submitSurveyResponse,
} from '@/lib/survey-store';

export function HEAD(request: NextRequest) {
  return getWorkspaceSession(request).apply(new NextResponse(null, { status: 204 }));
}

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const session = getWorkspaceSession(request);
    const { participantId } = session;
    const surveyId =
      searchParams.get('surveyId')?.trim() || DEFAULT_SURVEY_ID;

    const state = getWorkspaceState({
      participantId,
      surveyId,
    });

    return session.apply(NextResponse.json({
      ...state,
      source: 'sandbox',
      sandboxLabel: state.receipt
        ? state.receipt.sandboxLabel
        : state.draft.sandboxLabel,
      updatedAt: state.receipt
        ? state.receipt.submittedAt
        : state.draft.updatedAt,
    }));
  } catch (error) {
    if (error instanceof SurveyStoreError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status },
      );
    }
    console.error('Workspace GET error:', error);
    return NextResponse.json(
      { error: 'Failed to load survey workspace' },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const action = typeof body.action === 'string' ? body.action.trim() : '';
    const session = getWorkspaceSession(request);
    if (!session.hasCookie) {
      return NextResponse.json({ error: 'Load the workspace before sending an update.' }, { status: 401 });
    }
    const { participantId } = session;
    const surveyId =
      typeof body.surveyId === 'string' && body.surveyId.trim()
        ? body.surveyId.trim()
        : DEFAULT_SURVEY_ID;

    if ((action === 'save_answer' || action === 'set_follow_up') &&
        (typeof body.expectedRevision !== 'number' || !Number.isInteger(body.expectedRevision))) {
      return NextResponse.json(
        { error: 'A current draft revision is required.', code: 'INVALID_REVISION' },
        { status: 400 },
      );
    }

    if (action === 'save_answer') {
      saveSurveyAnswer({
        participantId,
        surveyId,
        expectedRevision: body.expectedRevision,
        questionId: String(body.questionId ?? ''),
        status: String(body.status ?? ''),
        ratingValue: body.ratingValue,
        textValue: body.textValue,
      });
    } else if (action === 'set_follow_up') {
      setFollowUpPreference({
        participantId,
        surveyId,
        expectedRevision: body.expectedRevision,
        followUpOptIn: body.followUpOptIn as boolean,
        contactMethod:
          typeof body.contactMethod === 'string' ? body.contactMethod : null,
        followUpContactNote:
          typeof body.followUpContactNote === 'string'
            ? body.followUpContactNote
            : null,
      });
    } else if (action === 'submit') {
      submitSurveyResponse({
        participantId,
        surveyId,
        draftId:
          typeof body.draftId === 'string' ? body.draftId : undefined,
        approvedRevision: body.approvedRevision as number,
        followUpOptIn: body.followUpOptIn as boolean | undefined,
        followUpContactNote:
          typeof body.followUpContactNote === 'string'
            ? body.followUpContactNote
            : null,
        confirmationId: String(body.confirmationId ?? ''),
      });
    } else {
      return NextResponse.json(
        {
          error:
            'action must be one of "save_answer", "set_follow_up", or "submit".',
          code: 'INVALID_ACTION',
        },
        { status: 400 },
      );
    }

    const state = getWorkspaceState({
      participantId,
      surveyId,
    });

    return NextResponse.json({
      ...state,
      source: 'sandbox',
      sandboxLabel: state.receipt
        ? state.receipt.sandboxLabel
        : state.draft.sandboxLabel,
      updatedAt: state.receipt
        ? state.receipt.submittedAt
        : state.draft.updatedAt,
    });
  } catch (error) {
    if (error instanceof SurveyStoreError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status },
      );
    }
    console.error('Workspace POST error:', error);
    return NextResponse.json(
      { error: 'Failed to update survey workspace' },
      { status: 500 },
    );
  }
}
