import React, { useEffect, useRef, useState } from 'react';
import { canApproveScore, scoreReviewKey } from '../../lib/scoreScope';
import { getAuthToken } from '../../services/api';

export function useScoreSelection(rows, filterKey) {
  const [selection, setSelection] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const clear = () => setSelection(new Set());
  useEffect(clear, [filterKey]);
  const pending = rows.filter(row => row.id && canApproveScore(row));
  const checked = row => canApproveScore(row) && selection.has(scoreReviewKey(row));
  const selected = pending.filter(checked);
  const toggle = row => {
    const next = new Set(selection);
    const key = scoreReviewKey(row);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelection(next);
  };
  const selectAll = () => setSelection(new Set(pending.map(scoreReviewKey)));
  return { pending, selected, busy, setBusy, checked, toggle, selectAll, clear };
}

export default function BulkScoreReview({ selection, approve, decline, refresh, disabled }) {
  const { selected, pending, busy, setBusy, selectAll, clear } = selection;
  const [operation, setOperation] = useState(null);
  const [note, setNote] = useState('');
  const [feedback, setFeedback] = useState(null);
  const dialog = useRef(null);
  const session = useRef(null);
  const locked = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const all = pending.length > 0 && selected.length === pending.length;
  const open = declining => {
    setNote('');
    session.current = getAuthToken();
    setOperation({ declining, rows: selected });
    dialog.current.showModal();
  };
  const currentKeys = new Set(selected.map(scoreReviewKey));
  const changed = operation && (currentKeys.size !== operation.rows.length ||
    operation.rows.some(row => !currentKeys.has(scoreReviewKey(row))));
  async function confirm(event) {
    event.preventDefault();
    if (locked.current || changed || disabled || !selected.length || (operation.declining && !note.trim())) return;
    locked.current = true;
    setBusy(true);
    dialog.current.close();
    setOperation(null);
    const { rows, declining } = operation;
    const token = session.current;
    const current = () => mounted.current && token && token === getAuthToken();
    let saved = 0;
    const issues = [];
    try {
      for (const [index, row] of rows.entries()) {
        if (!current()) return;
        setFeedback({ text: 'Reviewing ' + (index + 1) + ' of ' + rows.length });
        const label = [row.studentName || row.displayStudentId, row.classLabel, row.subject].join(' · ');
        try {
          const result = await (declining ? decline : approve)(row.id, note.trim(), scoreReviewKey(row));
          saved++;
          if (result?.warning) issues.push(label + ' — ' + result.warning);
        } catch (error) {
          issues.push(label + ' — ' + error.message);
          if ([401, 403, 429].includes(error.status) || error.code === 'NETWORK_RESPONSE_UNAVAILABLE') {
            if (index + 1 < rows.length) issues.push((rows.length - index - 1) + ' remaining results were not attempted.');
            break;
          }
        }
      }
    } finally {
      if (current()) {
        clear();
        try { await refresh(); } catch { issues.push('Refresh scores to check the latest decisions.'); }
        if (current()) setFeedback({ text: saved + ' of ' + rows.length + (declining ? ' declined.' : ' approved.'), issues });
      }
      locked.current = false;
      setBusy(false);
    }
  }
  return <>
    <div style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:12,padding:'10px 16px',background:'#f8fafc'}}>
      <label style={{display:'flex',alignItems:'center',gap:8}}>
        <input type="checkbox" checked={all} ref={node=>{if(node)node.indeterminate=!!selected.length && !all;}}
          disabled={busy || disabled || !pending.length} onChange={all ? clear : selectAll}/>
        Select all filtered pending scores ({pending.length})
      </label>
      <strong style={{marginRight:'auto'}}>{selected.length} selected</strong>
      <button className="academic-button" disabled={disabled || busy || !selected.length} onClick={()=>open(false)}>Approve selected</button>
      <button className="academic-button" style={{background:'#b91c1c'}} disabled={disabled || busy || !selected.length} onClick={()=>open(true)}>Decline selected</button>
    </div>
    {feedback && <div role="status" style={{padding:'10px 16px'}}>
      {feedback.text}
      {feedback.issues?.length > 0 && <ul style={{color:'#991b1b'}}>{feedback.issues.map((issue,i)=><li key={i}>{issue}</li>)}</ul>}
    </div>}
    <dialog ref={dialog} aria-labelledby="bulk-score-title" onCancel={()=>setOperation(null)}
      style={{margin:'auto',padding:24,width:'min(520px,92vw)',maxHeight:'85vh',border:0,borderRadius:14,color:'#172033'}}>
      {operation && <form onSubmit={confirm} style={{display:'grid',gap:16}}>
        <h2 id="bulk-score-title">{operation.declining?'Decline':'Approve'} {operation.rows.length} selected result{operation.rows.length===1?'':'s'}?</h2>
        <p>{operation.declining?'The same correction note will apply to each result.':'These results will be published. Each decision is saved separately.'}</p>
        <ul style={{maxHeight:'30vh',overflow:'auto',paddingLeft:18}}>
          {operation.rows.map(row=><li key={row.id}>{[row.studentName, row.displayStudentId, row.classLabel, row.subject, row.year, row.term, row.score].join(' · ')}</li>)}
        </ul>
        {operation.declining && <label>Reason for decline
          <textarea required rows={3} style={{display:'block',width:'100%',padding:10}} value={note} onChange={e=>setNote(e.target.value)}/>
        </label>}
        {changed && <p role="alert">The selected results changed. Cancel and review the updated list.</p>}
        <div style={{display:'flex',justifyContent:'flex-end',gap:12}}>
          <button type="button" className="btn btn-outline-green" onClick={()=>{dialog.current.close();setOperation(null);}}>Cancel</button>
          <button type="submit" className="academic-button" disabled={busy || changed || disabled || (operation.declining && !note.trim())}>
            {operation.declining?'Confirm decline':'Confirm approval'}
          </button>
        </div>
      </form>}
    </dialog>
  </>;
}
