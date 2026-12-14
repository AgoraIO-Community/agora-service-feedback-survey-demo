'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, LockKeyhole } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { exportCsv, questionRows, type VersionReport } from '@/lib/survey-report';
import styles from './reports.module.css';

function download(versions: VersionReport[]) {
  const link = document.createElement('a');
  const file = new Blob([exportCsv(versions)], { type: 'text/csv;charset=utf-8' });
  link.href = URL.createObjectURL(file);
  link.download = 'survey-sandbox-' + versions.map(v => 'v' + v.version).join('-') + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Comparison({ versions }: { versions: VersionReport[] }) {
  const [baseId, setBase] = useState((versions[1] ?? versions[0]).version);
  const [targetId, setTarget] = useState(versions.length > 1 ? versions[0].version : undefined);
  const base = versions.find(v => v.version === baseId) ?? versions[0];
  const target = versions.find(v => v.version === targetId && v !== base);
  const selected = target ? [base, target] : [base];
  const rows = questionRows(selected);

  return <>
    <div className={styles.controls}>
      <label>Questionnaire
        <select value={base.version} onChange={e => {
          const next = versions.find(v => v.version === Number(e.target.value))!;
          if (target === next) setTarget(base.version);
          setBase(next.version);
        }}>
          {versions.map(v => <option key={v.version} value={v.version}>Version {v.version}</option>)}
        </select>
      </label>
      <label>Compare with
        <select disabled={versions.length === 1} value={target?.version ?? ''}
          onChange={e => setTarget(e.target.value === '' ? undefined : Number(e.target.value))}>
          <option value="">No comparison</option>
          {versions.filter(v => v !== base).map(v =>
            <option key={v.version} value={v.version}>Version {v.version}</option>)}
        </select>
      </label>
      <Button onClick={() => download(selected)}><Download size={16} />Export CSV</Button>
    </div>
    {versions.length === 1 && <p>Publish a second questionnaire version to compare results.</p>}
    <div className={styles.grid}>
      {selected.map(v => {
        const scale = v.questions.find(q => q.id === 'rating' && q.kind === 'rating')?.choices?.length;
        return <section className={styles.card} key={v.version}>
          <h2>Version {v.version}</h2>
          {v.samples && <p>{v.samples} samples · {v.responses - v.samples} from you</p>}
          <dl className={styles.stats}>
            <div><dt>Submissions</dt><dd>{v.responses}</dd></div>
            <div><dt>Mean rating</dt><dd>{v.average === null ? '—' : v.average}
              {scale && <small> / {scale}</small>}</dd></div>
          </dl>
          {v.responses === 0 ? <p>No responses submitted yet.</p> :
            <p>{v.rated} rated · Follow-up permission<br />
              {v.granted} allowed · {v.declined} declined · {v.responses - v.granted - v.declined} unanswered</p>}
        </section>;
      })}
    </div>
    <h2>Questions</h2>
    {rows.some(r => r.change === 'Changed') && <p>Check wording and scales before comparing changed questions.</p>}
    {rows.map(({ id, change, cells }) => <section key={id} className={styles.question}>
      <h3>{(cells[0] ?? cells[1])!.label} {change && <span>{change}</span>}</h3>
      <div className={styles.grid}>
        {cells.map((q, i) => <div key={selected[i].version}>
          <strong>Version {selected[i].version}</strong>
          {q ? <>
            {change === 'Changed' && <p>{q.label} · {q.optional ? 'Optional' : 'Required'}
              {q.choices && ' · ' + q.choices.join(' / ')}
              {q.branches && ' · ' + Object.values(q.branches).join(' / ')}</p>}
            <p>{q.answered} answered · {q.skipped} skipped · {q.unanswered} unanswered</p>
          </> : <p>Not in this version</p>}
        </div>)}
      </div>
    </section>)}
    <p>The CSV includes one row per question and version. Submission totals repeat on each row.</p>
  </>;
}

export default function Reports({ live }: { live: boolean }) {
  const [versions, setVersions] = useState<VersionReport[]>();
  const [busy, setBusy] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [tabCalling, setTabCalling] = useState(false);
  const resetBlocked = voiceActive || tabCalling;
  const [error, setError] = useState('');
  const load = useCallback(async (key = '') => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/survey/reports', {
        method: 'POST', headers: key ? { Authorization: 'Bearer ' + key } : {}, cache: 'no-store',
      });
      const data = await response.json();
      if (!response.ok) { setError(data.error); return; }

      setVoiceActive(Boolean(data.voiceActive));
      setVersions(data.versions);
    } catch { setError('Could not load the report. Please try again.'); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => {
    if (!live) return;
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('survey-call') : null;
    const check = () => {
      setTabCalling(false);
      channel?.postMessage('check');
      void load();
    };
    if (channel) channel.onmessage = ({ data }) => {
      if (data === 'active') setTabCalling(true);
      if (data === 'finished') check();
    };
    check();
    window.addEventListener('focus', check);
    return () => {
      channel?.close();
      window.removeEventListener('focus', check);
    };
  }, [live, load]);

  async function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const key = String(new FormData(form).get('key')).trim();
    form.reset();
    await load(key);
  }

  async function reset() {
    if (resetBlocked || busy) return;
    if (!window.confirm('Delete your demo answers and drafts in this browser? Sample data will remain.')) return;
    setBusy(true);
    try {
      const response = await fetch('/api/survey/reports', { method: 'DELETE', headers: { 'x-survey-reset': 'confirm' } });
      if (response.status === 409) {
        setVoiceActive(true);
        return;
      }
      if (!response.ok) throw new Error();
      sessionStorage.removeItem('service-feedback-draft');
      if (typeof BroadcastChannel !== 'undefined') {
        const resets = new BroadcastChannel('survey-reset');
        resets.postMessage('reset');
        resets.close();
      }
      await load();
    } catch { setError('Could not reset the demo. Please reload.'); }
    finally { setBusy(false); }
  }

  return <main className={styles.page}>
    <div className={styles.top}>
      <Link href="/"><ArrowLeft size={16} />Survey</Link>
      {live && versions && <Button variant="outline" size="sm" disabled={busy || resetBlocked} onClick={reset}>Reset demo</Button>}
      {!live && versions && <Button variant="outline" size="sm" onClick={() => setVersions(undefined)}>
        <LockKeyhole size={14} />Lock report</Button>}
    </div>
    <p className={styles.eyebrow}>Sandbox · Service Feedback Survey</p>
    <h1>Survey reports</h1>
    {live ? <p>Only your submissions and sample data appear here. Your demo session expires after 24 hours.</p>
      : <p>Totals include submitted responses only. Comments, transcripts and personal identifiers stay out of reports.</p>}
    {live && resetBlocked && <p className={styles.notice} role="status">
      End the voice session before resetting this demo.
    </p>}
    {live && error && <p role="alert">{error}</p>}
    {live && !versions && !error && <p>Loading report…</p>}
    {!versions ? live ? null : <form onSubmit={open} className={styles.card}>
      <label>Report key<input type="password" name="key" autoComplete="off" required /></label>
      {error && <p role="alert">{error}</p>}
      <Button disabled={busy} type="submit">{busy ? 'Loading…' : 'View report'}</Button>
    </form> : versions.length ? <Comparison versions={versions} /> : <p>No questionnaire versions available.</p>}
  </main>;
}
