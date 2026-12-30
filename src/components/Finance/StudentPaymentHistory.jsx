import React, { useEffect, useState } from 'react';
import { api, canCorrectReceipt, getAuthUser } from '../../services/api';
import StudentReceiptModal from './StudentReceiptModal';

export default function StudentPaymentHistory({ fees, initialStudentId, reprint = false, onCorrected }) {
  const [editing, setEditing] = useState(null), [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(''), [failure, setFailure] = useState('');
  const allowed = row => canCorrectReceipt(row, getAuthUser()?.role);
  async function correct(event) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    setSaving(true); setFailure('');
    try {
      await api.correctReceipt(editing, form.get('payer'), form.get('reference'), form.get('reason'));
      onCorrected?.(editing.paymentId);
      setEditing(null); setRows([]); setFeedback('Receipt correction saved.'); setRefresh(n => n + 1);
    } catch (err) {
      setFailure(err.message + (err.status === 409 ? ' Cancel and refresh payment history.' : ''));
    } finally { setSaving(false); }
  }
  const students = [...new Map(fees.filter(fee => fee.studentId).map(fee => [String(fee.studentId), fee])).values()];
  const [studentId, setStudentId] = useState(initialStudentId || '');
  const [rows, setRows] = useState([]), [loading, setLoading] = useState(false), [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0), [receipt, setReceipt] = useState(null);
  const student = students.find(fee => String(fee.studentId) === String(studentId));
  useEffect(() => {
    let active = true;
    setRows([]); setError(''); setLoading(Boolean(studentId));
    if (studentId) api.getStudentLedger(studentId).then(ledger => {
      if (active) setRows(ledger.entries.filter(entry =>
        ['PAYMENT', 'RECEIPT', 'FEE_PAYMENT'].includes(String(entry.type).toUpperCase()) && Number(entry.credit || entry.amount) > 0
      ).sort((a, b) => String(b.date).localeCompare(String(a.date))));
    }).catch(err => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [studentId, refresh]);
  return <section aria-label="Payment history">
    <h2>{reprint ? 'Re-print Receipt' : 'Payment History'}</h2>
    {reprint && <p>Choose the student, locate the original payment, then open its receipt to print a replacement copy. This does not record another payment.</p>}
    <p>Select a student to view payments saved in the database, including payments for fully paid invoices.</p>
    <label>Student<select aria-label="History student" disabled={!!editing} value={studentId} onChange={event => { setRows([]); setFeedback(''); setStudentId(event.target.value); }}>
      <option value="">Select a student</option>
      {students.map(fee => <option key={fee.studentId} value={fee.studentId}>{fee.studentName} · {fee.studentId}</option>)}
    </select></label>
    <button type="button" className="btn btn-outline-green" disabled={!studentId || loading || !!editing} onClick={() => setRefresh(value => value + 1)}>Refresh payment history</button>
    {loading && <p role="status">Loading payment history…</p>}
    {error && <p role="alert" className="receive-payment-error">Payment history could not be loaded: {error}</p>}
    {studentId && !loading && !error && !rows.length && <p>No saved payments for this student.</p>}
    {feedback && <p role="status">{feedback}</p>}
    {editing && <form onSubmit={correct}>
      <h3>Correct receipt {editing.receiptNumber}</h3>
      <p>Transaction {editing.paymentId} · The original payment and amount stay unchanged.</p>
      <fieldset disabled={saving}>
        <label>Payer name<input name="payer" required maxLength={200} defaultValue={editing.payerName} /></label>
        <label>Transaction reference<input name="reference" maxLength={100} defaultValue={editing.transactionRef} /></label>
        <label>Reason for correction<input name="reason" required maxLength={250} /></label>
        {failure && <p role="alert">{failure}</p>}
        <button className="btn btn-green">Save correction</button>
        <button type="button" className="btn btn-outline-green" onClick={() => setEditing(null)}>Cancel</button>
      </fieldset>
    </form>}
    {!editing && !!rows.length && <div style={{ overflowX: 'auto', marginTop: 20 }}><table className="receive-payment-history"><thead><tr><th>Date</th><th>Receipt number</th><th>Transaction ID</th><th>Transaction reference</th><th>Description / accounts</th><th>Amount (GHS)</th><th>Receipt</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}><td>{row.date?.slice(0, 10)}</td><td>{row.reference || 'Not supplied'}{row.receiptStatus === 'voided' && ' · Voided'}</td><td>{row.paymentId || '—'}</td><td>{row.transactionRef || '—'}</td><td style={{ whiteSpace: 'pre-line' }}>{row.description}</td><td>{Number(row.credit || row.amount).toFixed(2)}</td><td><button type="button" className="btn btn-outline-green" disabled={!row.reference} onClick={() => setReceipt(row)}>Print receipt</button>
        {allowed(row) && <button type="button" className="btn btn-outline-green" onClick={() => {setFailure(''); setFeedback(''); setEditing(row);}}>Edit receipt</button>}</td></tr>)}</tbody></table></div>}
    {receipt && student && <StudentReceiptModal fee={student} confirmedReceipt={receipt} onClose={() => setReceipt(null)} />}
  </section>;
}
