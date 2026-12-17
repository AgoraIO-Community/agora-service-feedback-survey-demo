import samples from './survey-samples.json';
import type { VersionReport } from './survey-report';

// Synthetic aggregates never create a response or a draft.
export function addSamples(versions: VersionReport[]) {
  const original = versions.find(v => v.version === 1);
  if (!original) return versions;
  // Keep the visitor-only counts intact for the default view and its CSV.
  const current = structuredClone(original);
  const earlier = structuredClone(current);
  earlier.version = 0;
  earlier.ratingTotal = 0;
  earlier.rated = earlier.responses = earlier.declined = earlier.granted = 0;
  earlier.questions = earlier.questions.filter(q => q.id !== 'improvement');
  for (const q of earlier.questions) {
    q.skipped = q.unanswered = q.answered = 0;
    if (q.id === 'rating') q.label = 'How would you rate your support experience?';
  }
  for (const sample of samples) {
    const v = sample.version === 0 ? earlier : current;
    const total = (v.ratingTotal ?? 0) + sample.ratings.reduce((sum, n) => sum + n, 0);
    v.ratingTotal = total;
    v.responses += 10;
    v.rated += sample.ratings.length;
    v.average = Number((total / v.rated).toFixed(2));
    v.granted += sample.granted;
    v.declined += sample.declined;
    v.samples = 10;
    for (const q of v.questions) {
      const answered = q.id === 'rating' ? sample.ratings.length : q.kind === 'text' ? sample.detail : 10;
      const skipped = q.kind === 'text' ? sample.skipped : 0;
      q.answered += answered;
      q.skipped += skipped;
      q.unanswered += 10 - answered - skipped;
    }
  }
  return [...versions.map(v => v === original ? current : v), earlier];
}
