import './TermEnrolmentVerification.css';
import React,{useEffect,useState} from 'react';
import {api,extractExamRegistrations} from '../../services/api';
import {eligible,reviewError,setupOptions,states,validateReview,sameSection} from '../../lib/enrolmentReview';
import {TeacherAssignments,VerificationDialog} from './EnrolmentActions';

const fields=['academic_year','term','class_level','sub_class'];
const labels=['Academic year','Academic term','Class level','Subclass'];
const blank={academic_year:'',term:'',class_level:'',sub_class:''};

export default function TermEnrolmentVerification({settings,scope,setScope,onExams,onOpen,onBack,refreshStore,setupVersion,initialTeacherMode=false,compact,onAllocate,onStaff,onSubjects}) {
  const [setup,setSetup]=useState(null);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState(null);
  const [revision,setRevision]=useState(0);
  const [teacherMode,setTeacherMode]=useState(initialTeacherMode);
  const [loading,setLoading]=useState(false);
  const [data,setData]=useState(null);
  const reload=(message,failed)=>{
    setNotice(message?{message,failed}:null);
    setData(null);setSetup(null);setError('');setLoading(false);setRevision(v=>v+1);
    if(message) refreshStore?.();
  };
  useEffect(()=>{
    let current=true;
    setData(null);setSetup(null);setError('');
    api.getReportSetup().then(result=>{
      if(!current)return;
      const options=setupOptions(result,blank);
      if(!scope.academic_year && settings?.academicYear && options.years.includes(settings.academicYear)){
        const year={...blank,academic_year:settings.academicYear};
        if(setupOptions(result,year).terms.includes(settings.academicTerm))year.term=settings.academicTerm;
        setScope(year);
      }
      setSetup(result);
    }).catch(err=>{if(current)setError(reviewError(err));});
    return ()=>{current=false;};
  },[revision,setupVersion]);
  useEffect(()=>{
    if(!setup || !fields.every(k=>scope[k]))return;
    const options=setupOptions(setup,scope);
    if(!options.period || !options.level || !options.section){setError('Select an active class, section and configured reporting period.');return;}
    let current=true;
    setLoading(true);
    const {academic_year,term}=scope;
    Promise.allSettled([api.getEnrolmentReview(scope),api.getTeachingAssignments(),api.getExamRegistrations(scope),api.getAllocationStaff()])
      .then(([register,staff,exams,directory])=>{
        if(!current)return;
        if(register.status==='rejected')throw register.reason;
        const review=validateReview(register.value,scope,options);
        const teachers=staff.status==='fulfilled'?staff.value:null;
        const registrations=exams.status==='fulfilled'?extractExamRegistrations(exams.value):null;
        setData({review,teachers,registrations,profiles:directory.status==='fulfilled'?directory.value:null,errors:[staff,exams,directory].filter(x=>x.status==='rejected').map(x=>reviewError(x.reason))});
      }).catch(err=>{if(current)setError(reviewError(err));}).finally(()=>{if(current)setLoading(false);});
    return ()=>{current=false;};
  },[setup,scope]);
  const options=setup && setupOptions(setup,scope);
  const choices=options && [options.years,options.terms,options.classes.map(c=>c.name),options.sections.map(c=>c.name)];
  const change=(key,value)=>{
    setScope({...scope,[key]:value,...(key==='academic_year'?{term:''}:{}),...(key==='class_level'?{sub_class:''}:{})});
    setData(null);setError('');setLoading(false);setNotice(null);
  };
  return <section className="term-review">
    <div className="ter-actions">
      {onBack && <button onClick={onBack}>← Academics</button>}
      <h2>{onOpen?'Academic Setup Readiness':'Term Enrolment Verification'}</h2>
      <button onClick={()=>reload()}>Refresh</button>
    </div>
    {notice && <p role={notice.failed?'alert':'status'}>{notice.message}</p>}
    {error && <p role="alert">{error} <button onClick={()=>reload()}>Retry</button></p>}
    {choices && <div className="ter-grid">{fields.map((key,i)=><label key={key}>{labels[i]}
      <select value={scope[key]} disabled={!choices[i].length} onChange={e=>change(key,e.target.value)}>
        <option value="">{choices[i].length?'Select '+labels[i].toLowerCase():'No options available'}</option>
        {choices[i].map(name=><option key={name}>{name}</option>)}
      </select>
    </label>)}</div>}
    {compact && <div className="ter-actions"><button onClick={()=>onExams()}>Exam Registration</button><button onClick={()=>onExams('bulk')}>Bulk Exam Registration</button><button onClick={()=>onExams('roster')}>Registered Students</button></div>}
    {onOpen && !compact && <button className="primary" onClick={onOpen}>Term Enrolment Verification</button>}
    {!error && (!setup || loading) && <p role="status">Loading academic records…</p>}
    {setup && !loading && !error && !data && <p>Select a configured period, class and subclass to review the signed register.</p>}
    {data && <>
      {data.errors.map((msg,i)=><p key={i} role="alert">{msg} <button onClick={()=>reload()}>Retry</button></p>)}
      <Readiness {...{...data,setup,options,scope,onExams,onOpen,teacherMode,setTeacherMode,reload,onAllocate,onStaff,onSubjects}}/>
      {!onOpen && <Register review={data.review} scope={scope} reload={reload}/>}
    </>}
  </section>;
}

function Readiness({profiles,setup,review,teachers,registrations,options,scope,onExams,onOpen,teacherMode,setTeacherMode,reload,onAllocate,onStaff,onSubjects}) {
  const forms=setup.form_assignments.filter(a=>a.period_id===review.period_id && a.class_id===review.class_catalog_id &&
    (!a.subclass_id || a.subclass_id===review.subclass_catalog_id));
  const names=new Set(options.active.filter(c=>c.kind==='subject').map(c=>c.name.toLowerCase()));
  const activeProfiles=profiles?.filter(p=>p.is_active!==false && !/inactive|offboard/i.test(p.status) && p.user_id);
  const linked=activeProfiles?.filter(p=>forms.some(f=>f.user_id===p.user_id));
  const allocated=new Set(activeProfiles?.flatMap(p=>p.teaching_assignments || [])
    .filter(a=>a.class_level===scope.class_level && names.has(a.subject?.toLowerCase())).map(a=>a.subject.toLowerCase()));
  const registered=review.students.filter(s=>s.exam_registered);
  const verified=review.students.filter(s=>s.verification_status==='verified').length;
  const examRows=registrations?.filter(r=>r.academicYear===scope.academic_year && r.term===scope.term && sameSection(r.classLevel,r.subClass,scope) && registered.some(s=>s.student_id===r.studentId) && !/cancel|inactive|deleted|withdrawn|reject/i.test(r.status)) || [];
  const required=new Set(examRows.flatMap(r=>r.subjects.map(name=>name.toLowerCase())));
  const uncovered=[...required].filter(s=>!allocated.has(s));
  const withSubjects=new Set(examRows.filter(r=>r.subjects.length && r.subjects.every(s=>names.has(s.toLowerCase()))).map(r=>r.studentId));
  const ready=profiles && registrations && linked.length && verified && verified===review.students.length &&
    withSubjects.size===verified && required.size && !uncovered.length;
  return <>
    {!onOpen && <h3>Academic Setup Readiness</h3>}
    <div className="ter-grid">
      <div><strong>{scope.class_level} · {scope.sub_class}</strong>
        <p>{scope.academic_year} · {scope.term} · {review.students.length} learners in directory</p>
        <button onClick={onOpen || (()=>document.getElementById('term-register')?.scrollIntoView())}>View Students</button></div>
      <div><strong>{verified} / {review.students.length} verified</strong><p>Term enrolment</p>
        <button onClick={onOpen || (()=>document.getElementById('term-register')?.scrollIntoView())}>Open Term Enrolment Verification</button></div>
      <div><strong>{forms.length} form assignments · {profiles?linked.length:'Unavailable'} active linked staff</strong>
        <p>{linked?.map(p=>p.full_name || p.name).join(', ') || 'Check the assigned teacher’s staff account.'}</p>
        <button onClick={onStaff}>View Staff</button>
        <button disabled={!teachers} onClick={()=>setTeacherMode(!teacherMode)}>{teacherMode?'Close Teacher Assignments':'Open Teacher Assignments'}</button></div>
      <div><strong>{profiles?allocated.size:'Unavailable'} allocated subjects · {names.size} available</strong>
        <p>{profiles && registrations && uncovered.length?'Missing allocations or catalogue entries · '+uncovered.join(', '):'Check teacher and subject access separately.'}</p>
        {onAllocate && <button onClick={onAllocate}>Assign Subjects</button>}
        <button onClick={onSubjects}>View Subjects</button></div>
      <div><strong>{registered.length} / {review.students.length} exam registered</strong>
        <p>{registrations?withSubjects.size+(withSubjects.size===1?' learner':' learners')+' with active subjects in this section':'Subject check unavailable'}</p>
        <button onClick={()=>onExams()}>Open Exam Registration</button>
        <button onClick={()=>onExams('bulk')}>Register Selected Students</button>
        <button onClick={()=>onExams('roster')}>View Register</button></div>
      <div><strong>Teacher score entry · {ready?'Setup complete':'Pending review'}</strong>
        <p>Confirm marking rights in the assigned teacher’s session.</p>
        <button onClick={()=>reload()}>Review Setup</button></div>
    </div>
    {teacherMode && teachers && <TeacherAssignments {...{scope,setup,options,teachers}} onReload={reload}/>}
  </>;
}

function Register({review,scope,reload}) {
  const [query,setQuery]=useState('');
  const [status,setStatus]=useState('');
  const [selection,setSelection]=useState([]);
  const [checked,setChecked]=useState(false);
  const [dialog,setDialog]=useState(null);
  const [lookup,setLookup]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const {students}=review;
  const visible=students.filter(s=>(!status || s.verification_status===status) &&
    (s.student_name+' '+s.student_code).toLowerCase().includes(query.trim().toLowerCase()));
  const selectable=s=>eligible(s) && (checked || s.verification_status!=='missing');
  const all=visible.filter(selectable);
  const toggle=s=>setSelection(old=>old.includes(s)?old.filter(x=>x!==s):[...old,s]);
  async function historical(event) {
    event.preventDefault();setError('');setBusy(true);
    try{
      const id=lookup.trim().toLowerCase();
      const listed=students.find(s=>s.student_id===id);
      if(listed){setDialog({rows:[listed]});return;}
      const records=await api.getSemesterRegistrations({studentId:id,academicYear:scope.academic_year,term:scope.term});
      if(!Array.isArray(records) || records.some(r=>r.student_id!==id || r.school_id!==review.school_id || !r.id))
        throw new Error('Historical enrolment could not be confirmed.');
      setDialog({rows:[{student_id:id,student_name:records[0]?.student_name || 'Historical learner',student_code:records[0]?.student_code || id,
        registrations:records,verification_status:'conflict'}]});
    }catch(err){setError(reviewError(err));}finally{setBusy(false);}
  }
  return <div id="term-register">
    <div className="ter-grid">{Object.entries({all:'Total learners',verified:'Verified',missing:'Missing',unverified:'Unverified',conflict:'Conflicts'}).map(([k,title])=>
      <div key={k}>{title}<strong className="ter-count">{k==='all'?students.length:students.filter(s=>s.verification_status===k).length}</strong></div>)}</div>
    <div className="ter-actions">
      <label>Search learners<input type="search" placeholder="Name or student ID" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <label>Enrolment status<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">All statuses</option>
        {Object.entries(states).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    </div>
    <label><input type="checkbox" checked={checked} onChange={e=>{setChecked(e.target.checked);if(!e.target.checked)setSelection(selection.filter(s=>s.verification_status!=='missing'));}}/> I checked missing enrolments against the signed register for {scope.sub_class}, {scope.academic_year}, {scope.term}.</label>
    <div className="ter-actions">
      <button disabled={!all.length || all.length>200} onClick={()=>setSelection(all)}>Select All Eligible</button>
      <button disabled={!selection.length} onClick={()=>setSelection([])}>Clear selection</button>
      <button className="primary" disabled={!selection.length} onClick={()=>setDialog({bulk:true,rows:selection})}>Verify Selected Students</button>
      <span>{selection.length} selected · {visible.length} shown</span>
    </div>
    <p>Select All replaces your selection with eligible learners shown. {all.length>200 || selection.length===200?'Maximum 200 per operation. Narrow your search or review a smaller group.':''}</p>
    <div style={{overflowX:'auto'}}><table className="data-table"><thead><tr>
      {['Select','Student ID','Student name','Class','Subclass','Enrolment status','Exam registration','Actions'].map(h=><th key={h}>{h}</th>)}
    </tr></thead><tbody>
      {visible.map(s=><tr key={s.student_id}>
        <td><input type="checkbox" aria-label={'Select '+s.student_name} checked={selection.includes(s)} disabled={!selectable(s) || (selection.length>=200 && !selection.includes(s))} onChange={()=>toggle(s)}/></td>
        <td>{s.student_code}</td><td>{s.student_name}</td><td>{scope.class_level}</td><td>{scope.sub_class}</td>
        <td><span className={'ter-badge '+s.verification_status}>{states[s.verification_status]}</span></td>
        <td>{s.exam_registered?'Registered':'Not Registered'}</td>
        <td><button onClick={()=>setDialog({rows:[s]})}>{eligible(s)?'Verify':'Review'}</button></td>
      </tr>)}
      {!visible.length && <tr><td colSpan={8}>{students.length?'No matching learners.':'No learners returned for this section.'}</td></tr>}
    </tbody></table></div>
    <details><summary>Review a historical learner outside this section</summary>
      <form onSubmit={historical} className="ter-actions"><label>Database student UUID<input required pattern="[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}" value={lookup} onChange={e=>setLookup(e.target.value)}/></label>
        <button disabled={busy}>Review historical placement</button></form>
      {error && <p role="alert">{error}</p>}
    </details>
    {dialog && <VerificationDialog selection={dialog} scope={scope} review={review} onReload={reload} onClose={refresh=>{setDialog(null);if(refresh)reload();}}/>}
  </div>;
}
