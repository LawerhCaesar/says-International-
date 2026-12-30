import React, {useState} from 'react';
import ViewportModal from '../Modal/ViewportModal';
import SchoolPrintHeader from '../School/SchoolPrintHeader';
import './RegistrationReview.css';

export function RegistrationReview({input, onCancel, onConfirm}) {
  const [checked,setChecked]=useState(false);
  const sections=[...new Set(input.students.map(s=>s.subClass))];
  const fields={'Academic year':input.academicYear,Term:input.term,Class:input.classLevel,Subclass:sections.join(', '),
    Examination:input.examType,Centre:input.examCenter,'Selected learners':input.students.length,'Selected subjects':input.subjects.length};
  return <ViewportModal className="exam-review" aria-labelledby="confirm-heading" onClose={onCancel}>
    <section>
      <h2 id="confirm-heading">Confirm Bulk Exam Registration</h2>
      <p>Confirmation issues examination hall passes for all selected learners.</p>
      <dl>{Object.entries(fields).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
      <h3>Subjects</h3><p>{input.subjects.join(' · ')}</p>
      <h3>Learners</h3>
      <ol>{input.students.map(row=><li key={row.studentUuid}>{row.studentName} · {row.studentCode} · {row.subClass}</li>)}</ol>
      <label><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/> I confirm that the selected learners, subjects and examination details are correct.</label>
      <footer><button onClick={onCancel}>Cancel</button>
        <button disabled={!checked} onClick={()=>checked && onConfirm()}>Confirm Registration</button></footer>
    </section>
  </ViewportModal>;
}

export function HallPasses({rows,onClose}) {
  return <ViewportModal className="exam-review exam-passes" onClose={onClose} aria-label="Print hall passes">
    <section>
      <footer><button onClick={onClose}>Close</button><button onClick={()=>window.print()}>Print Hall Passes</button></footer>
      {rows.map(r=><article key={r.id}>
        <SchoolPrintHeader/>
        <h2>Exam Hall Pass · {r.indexNumber}</h2>
        <h3>{r.studentName} · {r.studentCode || r.studentId}</h3>
        <p>{r.subClass || r.classLevel} · {r.academicYear} · {r.term}</p>
        <p>{r.examType} · {r.examCenter}</p>
        <p>{r.subjects.join(' · ')}</p>
      </article>)}
    </section>
  </ViewportModal>;
}
