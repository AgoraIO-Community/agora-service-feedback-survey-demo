import { handleSurvey } from '@/lib/survey-http';
export const runtime = 'nodejs';
export function POST(request: Request) { return handleSurvey(request, true); }
