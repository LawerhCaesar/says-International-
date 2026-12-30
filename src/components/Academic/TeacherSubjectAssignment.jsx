import React, { useEffect, useState } from 'react';
import { GraduationCap, X } from 'lucide-react';
import ViewportModal from '../Modal/ViewportModal';
import { api } from '../../services/api';
import { catalogNames } from '../../lib/catalogNames';
import { staffPairs, validatePairs, examError } from '../../lib/examAllocation';
import './TeacherSubjectAssignment.css';

const inactive = row => row.is_active === false || /inactive|offboard|suspend/i.test(row.status);
const display = row => [row.full_name || row.name,row.staff_code || row.staff_id,
  inactive(row) && 'Inactive',!row.user_id && 'Login unlinked'].filter(Boolean).join(' · ');

export default function TeacherSubjectAssignment({ onSave, onClose, initialClass }) {
  const [staff,setStaff] = useState([]);
  const [classes,setClasses] = useState([]);
  const [subjects,setSubjects] = useState([]);
  const [teacher,setTeacher] = useState(null);
  const [pairs,setPairs] = useState([]);
  const [search,setSearch] = useState('');
  const [level,setLevel] = useState('');
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [revision,reload] = useState(0);
  useEffect(()=>{
    let active=true;
    setBusy(true); setError('');
    Promise.all([api.getAllocationStaff(),api.getCatalog('classes'),api.getCatalog('subjects')])
      .then(([rows,levels,names])=>{
        if (!active) return;
        setStaff(rows.filter(s=>/teacher|instructor|tutor|teaching[ _]staff/i.test([s.role,s.designation,s.teacher_designation].join(' ')) || s.teaching_assignments?.length));
        setClasses(catalogNames(levels));
        setSubjects(catalogNames(names));
      }).catch(err=>{if(active)setError(examError(err));}).finally(()=>{if(active)setBusy(false);});
    return ()=>{active=false;};
  },[revision]);

  function populate(person) {
    const rows=staffPairs(person);
    setTeacher(person); setPairs(rows);
    setLevel(rows[0]?.class_level || (classes.includes(initialClass)?initialClass:''));
  }
  async function choose(id) {
    setError(''); setNotice(''); setTeacher(null); setPairs([]); setLevel('');
    if (!id) return;
    setBusy(true);
    try {
      const profile=await api.getAllocationProfile(id);
      if (profile.id!==id) throw new Error('Staff identity mismatch. Reload the directory.');
      populate(profile);
    } catch(err){setError(examError(err));}
    finally {setBusy(false);}
  }
  const editable=teacher?.user_id && !inactive(teacher);
  const selected=pairs.filter(p=>p.class_level===level).map(p=>p.subject);
  function edit(rows) {
    setNotice(''); setError(''); setPairs(rows);
  }
  function remove(pair) {
    edit(pairs.filter(p=>p!==pair));
  }
  async function submit(event) {
    event.preventDefault();
    if (busy || !editable) return;
    setBusy(true); setError(''); setNotice('');
    try {
      validatePairs(pairs,classes,subjects);
      const previous=staffPairs(teacher);
      if (previous.some(p=>!pairs.some(q=>q.class_level===p.class_level && q.subject===p.subject))
          && !window.confirm('Remove the omitted allocations and save the pairs shown?')) return;
      const saved=await api.setStaffAllocations(teacher.id,pairs,previous,teacher.user_id);
      populate(saved);
      setStaff(rows=>rows.map(row=>row.id===saved.id?saved:row));
      await onSave();
      setNotice('Saved and verified '+pairs.length+' allocations. Check score entry in the teacher’s own session.');
    } catch(err){
      if (err.status===409) await choose(teacher.id);
      setError(examError(err));
    } finally {setBusy(false);}
  }
  return <ViewportModal onClose={()=>!busy&&onClose()} className="teacher-subject-overlay" aria-labelledby="teacher-subject-title">
    <section className="teacher-subject-dialog">
      <header className="tsa-header">
        <GraduationCap size={26}/>
        <div><h2 id="teacher-subject-title">Teacher Subject Allocation</h2>
          <p>Subject grants apply class-wide across terms. Form assignments govern section access.</p></div>
        <button className="tsa-close" disabled={busy} onClick={onClose} aria-label="Close"><X size={20}/></button>
      </header>
      <form onSubmit={submit} className="tsa-form">
        <div className="tsa-body">
          <fieldset disabled={busy} className="tsa-fields">
            <input type="search" aria-label="Search teachers" className="tsa-choice" placeholder="Search teacher name or staff code" value={search} onChange={e=>setSearch(e.target.value)}/>
            <label className="tsa-label" htmlFor="tsa-teacher">Teacher</label>
            <select id="tsa-teacher" className="tsa-choice" value={teacher?.id || ''} onChange={e=>choose(e.target.value)}>
              <option value="">Choose a teacher</option>
              {staff.filter(p=>p.id===teacher?.id || display(p).toLowerCase().includes(search.trim().toLowerCase())).map(p=>
                <option key={p.id} value={p.id}>{display(p)}</option>)}
            </select>
            {teacher && <>
              <p>{teacher.designation || teacher.role} · Main class {teacher.main_class || teacher.class_assigned || 'unassigned'} {teacher.sub_class || teacher.class_section}</p>
              {!editable && <p role="alert">An active profile with a linked login is required for score entry.</p>}
              {[...new Set(pairs.map(p=>p.class_level))].map(name=><section key={name} className="tsa-group">
                <strong>{name}{name===pairs[0].class_level?' · Primary class':''}</strong>
                {editable && <button type="button" onClick={()=>setLevel(name)}>Edit subjects</button>}
                {pairs.filter(p=>p.class_level===name).map(p=><div key={p.subject}>
                  <span>{p.subject}{pairs[0]===p?' · Primary':''}</span>
                  {editable && <>{pairs[0]!==p && <button type="button" onClick={()=>edit([p,...pairs.filter(q=>q!==p)])}>Make primary</button>}
                    <button type="button" aria-label={'Remove '+name+' '+p.subject} onClick={()=>remove(p)}>Remove</button></>}
                </div>)}
              </section>)}
              {editable && <>
                <label className="tsa-label" htmlFor="allocation-level">Class level</label>
                <select id="allocation-level" className="tsa-choice" value={level} onChange={e=>setLevel(e.target.value)}>
                  <option value="">Choose a class</option>
                  {classes.map(name=><option key={name}>{name}</option>)}
                </select>
                {classes.includes(level) && <section className="tsa-group">
                  <button type="button" onClick={()=>edit([...pairs,...subjects.filter(s=>!selected.includes(s)).map(subject=>({class_level:level,subject}))])}>Select All Subjects</button>
                  <button type="button" onClick={()=>edit(pairs.filter(p=>p.class_level!==level))}>Clear Selection</button>
                  <div className="tsa-checklist">{subjects.map(subject=><label key={subject}>
                    <input type="checkbox" checked={selected.includes(subject)} onChange={e=>e.target.checked?
                      edit([...pairs,{class_level:level,subject}]):remove(pairs.find(p=>p.class_level===level&&p.subject===subject))}/> {subject}
                  </label>)}</div>
                </section>}
                <button type="button" className="tsa-cancel" onClick={()=>{setLevel('');document.getElementById('allocation-level')?.focus();}}>Add Another Class</button>
              </>}
            </>}
          </fieldset>
          {error && <p className="tsa-error" role="alert">{error} <button type="button" onClick={()=>{choose('');reload(v=>v+1);}}>Reload staff</button></p>}
          {notice && <p role="status">{notice}</p>}
        </div>
        <footer className="tsa-footer"><span>{pairs.length} / 50 pairs</span>
          <button className="tsa-save" disabled={busy || !editable || !pairs.length || pairs.length>50}>{busy?'Loading…':'Save Allocations'}</button>
        </footer>
      </form>
    </section>
  </ViewportModal>;
}
