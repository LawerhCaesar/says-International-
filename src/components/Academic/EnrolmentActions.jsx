import React, {useEffect, useRef, useState} from 'react';
import {api, getAuthUser} from '../../services/api';
import {bulkPayload, confirmVerification, reviewError, states} from '../../lib/enrolmentReview';

export function VerificationDialog({selection, scope, review, onClose, onReload}) {
  const dialog = useRef(null);
  const operation = useRef(null);
  const locked = useRef(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [retry,setRetry] = useState(false);
  const [reason,setReason] = useState('');
  const [confirmed,setConfirmed] = useState(false);
  const {rows,bulk} = selection;
  const student = rows[0];
  const records = student.registrations;
  const [retain,setRetain] = useState(records.length === 1 ? records[0].id : '');
  const duplicate = !bulk && records.length > 1;
  const reviewOnly = !bulk && student.verification_status === 'verified';
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  },[]);
  async function submit(event) {
    event.preventDefault();
    if (locked.current || !reason.trim() || !confirmed || reviewOnly || (duplicate && !retain)) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const actor = getAuthUser()?.id;
      if (!operation.current) {
        const body = bulk ? bulkPayload(scope,rows,reason,confirmed) : {
          ...scope,reason:reason.trim(),expected_registration_id:retain || null,
          ...(duplicate ? {expected_registration_ids:records.map(r => r.id)} : {}),
        };
        operation.current = {actor,body,key:crypto.randomUUID()};
      }
      const op = operation.current;
      if (!actor || actor !== op.actor) throw new Error('The account changed. Close this review and refresh.');
      const result = bulk ? await api.verifyEnrolments(op.body,op.key) : await api.verifyEnrolment(student.student_id,op.body);
      const requested = bulk ? op.body.students : [{student_id:student.student_id,expected_registration_id:op.body.expected_registration_id}];
      confirmVerification(result,review,requested,bulk);
      onReload(bulk ? 'Verified '+result.verified_count+' learners. '+result.changed_count+' enrolments changed.' : 'Enrolment verified for '+student.student_name+'.',false);
    } catch (err) {
      if (err.status === 409) return onReload(reviewError(err),true);
      if (err.status >= 400 && err.status < 500 && err.status !== 408) {
        operation.current = null;
        setRetry(false);
        setConfirmed(false);
      } else if (bulk) {
        setRetry(true);
      } else {
        return onReload(reviewError(err)+' Review the refreshed register before retrying.',true);
      }
      setError(err.code === 'NETWORK_RESPONSE_UNAVAILABLE' ? 'No response received. Retry the same verification request.' : reviewError(err));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return <dialog ref={dialog} aria-labelledby="verification-title" onCancel={e=>{e.preventDefault();if(!busy)onClose(retry);}}>
    <form onSubmit={submit}>
      <h2 id="verification-title">{bulk?'Verify Selected Students':'Review enrolment'}</h2>
      <p>{scope.academic_year} · {scope.term} · {scope.class_level} · {scope.sub_class}</p>
      <strong>Selected learners · {rows.length}</strong>
      <ul>{rows.map(s=><li key={s.student_id}>{s.student_name} · {s.student_code} · {states[s.verification_status]}</li>)}</ul>
      <fieldset disabled={busy || retry}>
        {!bulk && records.map(r=><label key={r.id}>
          {duplicate && <input type="radio" name="retained" required checked={retain===r.id} onChange={()=>{setRetain(r.id);setConfirmed(false);}}/>}
          {r.academic_year} · {r.term} · {r.class_level} · {r.class_section || 'No subclass'} · {r.status}
          <small>{r.id}</small>
        </label>)}
        {duplicate && <p role="alert">Choose the record to retain. The other listed records will be superseded.</p>}
        {!bulk && !reviewOnly && <p>Confirm only if the signed register supports this placement. This can correct an existing record to {scope.sub_class}.</p>}
        {!reviewOnly && <>
          <label>Reason for verification<textarea required maxLength={2000} rows={3} value={reason} onChange={e=>setReason(e.target.value)}/></label>
          <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I confirm that the selected learners have been checked against the official signed class register for this academic period.</label>
        </>}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className="ter-actions">
        <button type="button" disabled={busy} onClick={()=>onClose(retry)}>{reviewOnly?'Close':'Cancel'}</button>
        {!reviewOnly && <button className="primary" disabled={busy || !confirmed || !reason.trim() || (duplicate && !retain)}>{busy?'Verifying…':retry?'Retry verification':'Confirm Verification'}</button>}
      </div>
    </form>
  </dialog>;
}

export function TeacherAssignments({options,scope,teachers,setup,onReload}) {
  const [user,setUser] = useState('');
  const [subject,setSubject] = useState('');
  const [reason,setReason] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const choices = [...new Map(teachers.filter(t=>t.user_id).map(t=>[t.user_id,t])).values()];
  const teacher = choices.find(t=>t.user_id===user);
  const forms = setup.form_assignments.filter(a=>a.period_id===options.period.id && a.user_id===user);
  const assigned = forms.some(a=>a.class_id===options.level.id && (!a.subclass_id || a.subclass_id===options.section.id));
  const subjects = options.active.filter(c=>c.kind==='subject');
  const allocations = teachers.filter(t=>t.user_id===user && t.class_level && t.subject);
  const current = allocations.filter(a=>a.class_level===scope.class_level).map(a=>a.subject);
  async function save(form) {
    if (busy || !teacher) return;
    setBusy(true);setError('');
    try {
      // Both APIs replace lists. Preserve other classes and refuse stale edits.
      if (form) {
        const fresh = await api.getReportSetup();
        const latest = fresh.form_assignments.filter(a=>a.period_id===options.period.id && a.user_id===user);
        if (JSON.stringify(latest)!==JSON.stringify(forms)) throw new Error('Assignments changed. Refresh before editing.');
        const assignments = latest.map(a=>{
          const level=options.active.find(c=>c.id===a.class_id);
          const section=options.active.find(c=>c.id===a.subclass_id);
          if (!level || (a.subclass_id && !section)) throw new Error('Resolve the inactive assignment first.');
          return {class_level:level.name,sub_class:section?.name || null};
        });
        assignments.push({class_level:scope.class_level,sub_class:scope.sub_class});
        const saved = await api.setFormAssignments(user,{academic_year:scope.academic_year,term:scope.term,reason:reason.trim(),assignments});
        if (saved.user_id!==user || saved.period_id!==options.period.id || saved.assignment_count!==assignments.length)
          throw new Error('Form assignment was not confirmed. Refresh to review.');
      } else {
        const fresh = await api.getTeachingAssignments();
        const pairs = rows => rows.filter(t=>t.user_id===user && t.class_level && t.subject)
          .map(({class_level,subject})=>({class_level,subject}));
        if (!fresh.some(t=>t.user_id===user && t.staff_record_id===teacher.staff_record_id) ||
            JSON.stringify(pairs(fresh))!==JSON.stringify(pairs(teachers))) throw new Error('Teacher allocations changed. Refresh before editing.');
        const saved = await api.setStaffAllocations(teacher.staff_record_id,[...pairs(fresh),{class_level:scope.class_level,subject}]);
        if (!saved.teaching_assignments?.some(a=>a.class_level===scope.class_level && a.subject===subject))
          throw new Error('Allocation was not confirmed. Refresh to review.');
      }
      onReload(form?'Form teacher assignment saved.':'Teaching allocation saved.',false);
    } catch(err) {
      if(err.status===409) onReload(reviewError(err),true);
      else setError(reviewError(err));
    } finally {setBusy(false);}
  }
  return <fieldset disabled={busy}>
    <h3>Teacher Assignments</h3>
    <label>Teacher<select aria-label="Teacher" value={user} onChange={e=>{setUser(e.target.value);setSubject('');setReason('');setError('');}}>
      <option value="">Select a teacher</option>
      {choices.map(t=><option key={t.user_id} value={t.user_id}>{t.teacher_name} · {t.staff_code}</option>)}
    </select></label>
    {teacher && <>
      {assigned ? <p>Form teacher for {scope.sub_class} this term.</p> : <div className="ter-actions">
        <label>Assignment reason<input value={reason} maxLength={2000} onChange={e=>setReason(e.target.value)}/></label>
        <button disabled={!reason.trim()} onClick={()=>save(true)}>Assign to {scope.sub_class} for {scope.term}</button>
      </div>}
      <p>Saved subjects for {scope.class_level} · {current.join(', ') || 'None'}</p>
      {teacher.staff_record_id ? <div className="ter-actions">
        <label>Subject allocation (class-wide, all periods)<select value={subject} onChange={e=>setSubject(e.target.value)}>
          <option value="">Choose a subject</option>
          {subjects.filter(s=>!current.includes(s.name)).map(s=><option key={s.id}>{s.name}</option>)}
        </select></label>
        <button disabled={!subject} onClick={()=>save(false)}>Add subject to {scope.class_level}</button>
      </div> : <p>Link an active staff profile in Classes &amp; Staff before allocating subjects.</p>}
    </>}
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}
