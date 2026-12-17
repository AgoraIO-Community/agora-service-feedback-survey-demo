import type { Definition, Question } from './survey';

export type QuestionReport = Question & {
  answered: number;
  skipped: number;
  unanswered: number;
  branches?: Definition['detailBranches'];
};

export type VersionReport = {
  version: number;
  responses: number;
  samples?: number;
  ratingTotal?: number;
  rated: number;
  average: number | null;
  granted: number;
  declined: number;
  questions: QuestionReport[];
};

function signature(q: QuestionReport) {
  return JSON.stringify([q.kind, q.label, q.optional, q.choices, Object.entries(q.branches ?? {}).sort()]);
}

// Preserve display order and match stable IDs, even when questions move.
export function questionRows(versions: VersionReport[]) {
  const ids = new Set(versions.flatMap(v => v.questions.map(q => q.id)));
  return Array.from(ids, id => {
    const cells = versions.map(v => v.questions.find(q => q.id === id));
    // A new question stays "Added" when the current version is shown first.
    const [earlier, later] = versions.length > 1 && versions[0].version > versions[1].version
      ? [cells[1], cells[0]] : cells;
    const change = versions.length < 2 ? '' : !earlier ? 'Added' : !later ? 'Removed'
      : signature(earlier) !== signature(later) ? 'Changed' : '';
    return { id, cells, change };
  });
}

function csvCell(value: string | number | null) {
  const text = String(value ?? '');
  const safe = /^\s*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function exportCsv(versions: VersionReport[]) {
  const rows: (string | number | null)[][] = [[
    'Source', 'Version', 'Responses', 'Rated', 'Mean rating', 'Rating scale max',
    'Follow-up allowed', 'Follow-up declined', 'Follow-up unanswered',
    'Question ID', 'Question', 'Change', 'Answered', 'Skipped', 'Unanswered', 'Sample submissions',
  ]];
  const questions = questionRows(versions);
  versions.forEach((v, i) => {
    const scale = v.questions.find(q => q.id === 'rating' && q.kind === 'rating')?.choices?.length;
    for (const { cells, change } of questions) {
      const q = cells[i];
      if (q) rows.push(['Sandbox', v.version, v.responses, v.rated, v.average, scale ?? null,
        v.granted, v.declined, v.responses - v.granted - v.declined,
        q.id, q.label, change, q.answered, q.skipped, q.unanswered, v.samples ?? 0]);
    }
  });
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
