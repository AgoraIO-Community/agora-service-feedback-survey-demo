export type Answer = { status: 'answered' | 'skipped' | 'unanswered'; value: string | number | null };
export type Question = {
  id: string;
  label: string;
  kind: 'choice' | 'rating' | 'text';
  optional: boolean;
  choices?: string[];
};
export type Definition = {
  id: string;
  version: number;
  publishedAt: string;
  questions: Question[];
  detailBranches: Record<string, string>;
};
export type Consent = 'granted' | 'declined' | 'unanswered';
export type SurveyState = {
  source: 'Sandbox';
  definition: Definition;
  draft_id: string;
  revision: number;
  answers: Record<string, Answer>;
  followUp: Consent;
  detailNeedsReview?: boolean;
  updatedAt: string;
  confirmation_id: string | null;
  receipt: { recordId: string; submittedAt: string } | null;
};

export function questionLabel(question: Question, state: SurveyState) {
  if (question.id === 'detail') {
    return state.definition.detailBranches[String(state.answers.resolution?.value)] ?? question.label;
  }
  return question.label;
}
