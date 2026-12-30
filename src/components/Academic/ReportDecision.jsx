import React, { useState } from 'react';
import { request, getAuthUser, downloadIssuedReport } from '../../services/api';
import { reportAccess, reportActions, reportDecision, reportIdentity } from '../../lib/reportLifecycle';
import { displayGrade } from '../../lib/schoolGrading';
import './ReportDecision.css';

const labels = { submit: 'Submit report for review', approve: 'Approve report',
  return: 'Return for correction', issue: 'Issue final report' };

export default function ReportDecision({ reports, scope, reviewer = false }) {
  const [index, setIndex] = useState(0);
  const [record, setRecord] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const learner = reports[index];
  const access = reportAccess(getAuthUser());
  if (!learner || !(reviewer ? access.reviewer : access.teacher)) return null;
  const identity = reportIdentity(learner, scope);
  if (/^cr[eè]che/i.test(identity.class_level)) return null;
  const enabled = import.meta.env.VITE_TERMINAL_REPORT_DECISIONS === 'true';
  const actions = enabled ? reportActions(record?.status, access) : [];
  async function run(action) {
    if (busy || (action && !actions.includes(action))) return;
    if (action === 'issue' && !window.confirm('Release the final report to the family of ' + learner.student_name + '?')) return;
    setBusy(true);
    setError('');
    try {
      const result = await reportDecision(request, identity, record, action, access, reason);
      setRecord(result);
      setReason('');
    } catch (err) {
      setRecord(null);
      setError(err.status === 409 ? 'Report changed. Reload and review the new version.' : err.status === 404 ? 'Report review is unavailable for this learner or the service is not installed.'
        : err.payload?.detail?.message || err.message);
    } finally {
      setBusy(false);
    }
  }
  return <section className="report-decision no-print">
    <h3>{reviewer ? 'Review and issue terminal reports' : 'Submit terminal report'}</h3>
    {reports.length > 1 && <select aria-label="Report for review" disabled={busy} value={index}
      onChange={e => { setIndex(Number(e.target.value)); setRecord(null); setReason(''); setError(''); }}>
      {reports.map((item, i) => <option key={item.student_id} value={i}>{item.student_name} · {item.student_code || item.student_id}</option>)}
    </select>}
    <button type="button" disabled={busy} onClick={() => run()}>{record ? 'Refresh report' : 'Preview full report'}</button>
    {!enabled && <p>Report decisions are disabled for this environment.</p>}
    {busy && <p role="status">Checking report…</p>}
    {error && <p role="alert">{error}</p>}
    {record && <>
      <p role="status"><strong>{learner.student_name} · {record.status}</strong> · Version {record.version}</p>
      <p>{record.sub_class || record.class_level} · {record.academic_year} · {record.term}</p>
      {record.reason && <p>Correction requested — {record.reason}</p>}
      <table><thead><tr>{['Subject','CA points','Exam points','Total','Grade','Remark'].map(title =>
        <th key={title}>{title}</th>)}</tr></thead>
        <tbody>{record.rows.map(row => <tr key={row.subject}>
          <td>{row.subject}</td><td>{row.class_score}</td><td>{row.exam_score}</td>
          <td>{row.total}</td><td>{displayGrade(row.grade,row.total,row.letter_grade)}</td><td>{row.remark}</td>
        </tr>)}</tbody>
      </table>
      <p>Class teacher — {record.teacher_comment || 'Pending'}</p>
      <p>Headteacher — {record.head_comment || 'Pending'}</p>
      {record.status === 'issued' && <p>Issue reference — {record.issuance_id}</p>}
      {record.status === 'issued' && <button type="button" disabled={busy} onClick={async () => {
        setBusy(true);
        setError('');
        try { await downloadIssuedReport(record.id); }
        catch (err) { setError(err.message); }
        finally { setBusy(false); }
      }}>Download issued PDF</button>}
      {actions.includes('return') && <input aria-label="Reason for correction" placeholder="Reason if returning for correction"
        value={reason} onChange={e => setReason(e.target.value)} />}
      {actions.map(action => <button key={action} type="button" disabled={busy || (action === 'return' && !reason.trim())}
        onClick={() => run(action)}>{labels[action]}</button>)}
    </>}
  </section>;
}
