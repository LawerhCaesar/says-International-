import { displayGrade } from '../../lib/schoolGrading';
import React, { useRef, useState } from 'react';
import { GraduationCap, Printer, Search } from 'lucide-react';
import { request } from '../../services/api';
import { usePortalData } from '../../data/PortalStore';
import { CLASS_SUBCLASS_MAP, getCustomSubClassMap } from '../../data/classStructure';
import { catalogNames } from '../../lib/catalogNames';
import { loadReportBatch, loadReportRoster, reportGroups } from '../../lib/subjectReports';
import { PrintDocument, printDocument } from '../Finance/AccountingUI';
import SchoolPrintHeader from '../School/SchoolPrintHeader';
import './SubjectReports.css';

const detail = {
  student_code: 'Code',
  student_name: 'Learner',
  teacher_name: 'Teacher',
  category: 'Category',
  arrival_test: 'Arrival test',
  class_test_1: 'First end-of-month test',
  class_test_2: 'Mid-term test',
  class_test_3: 'Second end-of-month test',
  class_test_total: 'Test total',
  class_score_converted: 'Continuous assessment points',
  raw_exam_score: 'Raw exam',
  exam_score_converted: 'Exam points',
  total_score: 'Aggregate / 100',
  grade: 'Grade',
  remarks: 'Remarks',
};
const summary = {
  subject: 'Subject',
  count: 'Scored learners',
  total: 'Aggregate obtained',
  maximum: 'Maximum obtainable',
  average: 'Average',
  highest: 'Highest',
  lowest: 'Lowest',
};
const unique = (items) => [...new Set(items.filter(Boolean))];

function ReportSheet({ report, title, consolidated }) {
  const { scope, rows, total } = report;
  const columns = Object.entries(consolidated ? summary : detail);
  return (
    <article className={'subject-sheet ' + (consolidated ? 'summary-sheet' : 'detail-sheet')}>
      <SchoolPrintHeader logo="/remalj-carewell-logo.png" />
      <h3>{title}</h3>
      <p>
        {[scope.subject, scope.sub_class || scope.class_level, scope.academic_year, scope.term]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <table aria-label={title}>
        <thead>
          <tr>
            {columns.map(([field, label]) => (
              <th scope="col" key={field}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.student_id ?? row.subject}>
              {columns.map(([field]) => (
                <td key={field}>{field === 'grade' ? displayGrade(row.grade, row.total_score, row.letter_grade) : row[field] ?? '—'}</td>
              ))}
            </tr>
          ))}
        </tbody>
        {consolidated && (
          <tfoot>
            <tr>
              <th colSpan={2} scope="row">
                Overall total
              </th>
              <td>{total}</td>
              <td colSpan={4} />
            </tr>
          </tfoot>
        )}
      </table>
    </article>
  );
}

const toggle = (values, value) =>
  values.includes(value) ? values.filter((item) => item !== value) : [...values, value];

export default function SubjectReports({ consolidated }) {
  const { academicSettings: settings = {}, results = [], classLevels = [], subjects = [] } = usePortalData();
  const [filters, setFilters] = useState({ subject: '' });
  const scope = {
    academic_year: settings.academicYear || settings.academic_year || '',
    term: settings.academicTerm || settings.academic_term || '',
    ...filters,
  };
  const [mode, setMode] = useState('Single class');
  const [classes, setClasses] = useState([]);
  const [sections, setSections] = useState({});
  const [roster, setRoster] = useState(null);
  const [selected, setSelected] = useState([]);
  const [query, setQuery] = useState('');
  const [reports, setReports] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const individual = mode === 'Specific students';
  const title = consolidated ? 'Consolidated subject performance' : 'Subject assessment by term';
  const levels = unique(catalogNames(classLevels));
  const custom = getCustomSubClassMap();
  const fields = [
    ['academic_year', 'Academic year', unique([settings.academicYear || settings.academic_year,
      ...results.map((r) => r.year || r.academic_year)]).sort().reverse()],
    ['term', 'Term', unique([settings.academicTerm || settings.academic_term, 'Term 1', 'Term 2',
      'Term 3', ...results.map((r) => r.term)])],
  ];
  if (!consolidated) fields.push(['subject', 'Subject', unique(catalogNames(subjects))]);

  function reset(clearRoster = true) {
    generation.current++;
    setReports(null);
    setBusy(false);
    setError('');
    if (clearRoster) {
      setRoster(null);
      setSelected([]);
      setQuery('');
    }
  }

  const students = roster?.flatMap((group) => group.students) || [];
  const matches = students.filter(({ name, code, label, id }) =>
    [name, code, label, id].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const loadingRoster = individual && !roster;
  async function submit(event) {
    event.preventDefault();
    const current = ++generation.current;
    const isCurrent = () => current === generation.current;
    setFilters(scope);
    setBusy(true);
    setReports(null);
    setError('');
    try {
      let groups = reportGroups(classes, sections);
      if (loadingRoster) {
        const loaded = [];
        for (const group of groups) {
          if (!isCurrent()) return;
          loaded.push({ ...group, students: await loadReportRoster(request, scope, group) });
        }
        if (isCurrent()) setRoster(loaded);
        return;
      }
      if (individual) {
        groups = roster.map(({ students, ...group }) => ({
          ...group,
          student_ids: students.filter((s) => selected.includes(s)).map((s) => s.id),
        })).filter((group) => group.student_ids.length);
      }
      const batch = await loadReportBatch(request, scope, groups, consolidated, isCurrent);
      if (isCurrent()) setReports(batch);
    } catch (err) {
      const message = err.payload?.detail?.message || err.message;
      if (isCurrent()) setError((err.status ? 'HTTP ' + err.status + ' · ' : '') + message);
    } finally {
      if (isCurrent()) setBusy(false);
    }
  }
  const printable = reports?.filter((report) => report.rows.length) || [];
  const count = printable.reduce((sum, report) => sum + report.rows.length, 0);
  const missing = reports && individual
    ? selected.filter((s) => !reports.some((report) =>
        report.scope.class_level === s.class_level && (report.scope.sub_class || '') === s.sub_class &&
        report.rows.some((row) => row.student_id.toLowerCase() === s.id)))
        .map((s) => s.name + ' (' + s.label + ')')
    : reports?.filter((report) => !report.rows.length).map(({ scope }) => scope.sub_class || scope.class_level);
  const content = printable.map((report) => (
    <ReportSheet key={JSON.stringify(report.scope)} {...{ report, title, consolidated }} />
  ));
  return (
    <div className="assessment-report-dialog subject-dialog">
      <div className="assessment-report-intro">
        <span className="assessment-report-icon"><GraduationCap /></span>
        <div>
          <span className="assessment-report-eyebrow">ACADEMIC REPORTS</span>
          <h2>{title}</h2>
          <p>{consolidated ? 'Compare approved final marks across subjects.'
            : 'Review approved test and exam marks for one subject.'}</p>
        </div>
      </div>
      <form onSubmit={submit}>
        <fieldset className="assessment-report-fields">
          {fields.map(([field, label, options]) => (
            <label key={field}>
              <span>{label}</span>
              <select aria-label={label} value={scope[field]} required
                onChange={(e) => {
                  reset();
                  setFilters({ ...scope, [field]: e.target.value });
                }}>
                <option value="">Select {label.toLowerCase()}</option>
                {options.map((x) => <option key={x}>{x}</option>)}
              </select>
            </label>
          ))}
          {!consolidated && (
            <label>
              <span>Generate report for</span>
              <select value={mode} onChange={(e) => {
                reset();
                setMode(e.target.value);
                setClasses([]);
                setSections({});
              }}>
                <option>Single class</option>
                <option>Multiple classes</option>
                <option>Specific students</option>
              </select>
            </label>
          )}
          {mode === 'Single class' ? (
            <label className="assessment-report-student">
              <span>Class level</span>
              <select aria-label="Class level" required value={classes[0] || ''} onChange={(e) => {
                reset();
                setClasses(e.target.value ? [e.target.value] : []);
                setSections({});
              }}>
                <option value="">Select class level</option>
                {levels.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
          ) : (
            <div className="subject-picker" role="group" aria-label="Classes">
              <strong>Classes · {classes.length} selected</strong>
              <div className="subject-options">
                {levels.map((item) => (
                  <label key={item}>
                    <input type="checkbox" checked={classes.includes(item)} onChange={() => {
                      reset();
                      setClasses(toggle(classes, item));
                      setSections({ ...sections, [item]: [] });
                    }} />
                    {item}
                  </label>
                ))}
              </div>
            </div>
          )}
          {classes.map((item) => {
            const options = unique([...(CLASS_SUBCLASS_MAP[item] || []), ...(custom[item] || [])]);
            const chosen = sections[item] || [];
            return options.length > 0 && (
              <div className="subject-picker" role="group" aria-label={item + ' subclasses'} key={item}>
                <strong>{item} · {chosen.length ? 'Selected subclasses' : 'All subclasses'}</strong>
                <div className="subject-options">
                  {options.map((section) => (
                    <label key={section}>
                      <input type="checkbox" checked={chosen.includes(section)} onChange={() => {
                        reset();
                        setSections({ ...sections, [item]: toggle(chosen, section) });
                      }} />
                      {section}
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
          {individual && roster && (
            <div className="subject-picker">
              <strong>Students · {selected.length} selected</strong>
              <input type="search" aria-label="Search students" placeholder="Search by name, ID or class"
                value={query} onChange={(event) => setQuery(event.target.value)} />
              <div className="subject-options">
                {matches.map((student) => (
                  <label key={JSON.stringify([student.class_level, student.sub_class, student.id])}>
                    <input type="checkbox" checked={selected.includes(student)} onChange={() => {
                      reset(false);
                      setSelected(toggle(selected, student));
                    }} />
                    <span>{student.name}<small>{student.label} · {student.code || student.id}</small></span>
                  </label>
                ))}
                {!matches.length && (students.length ? 'No matches.' : 'No students found for this period.')}
              </div>
              <button type="button" onClick={() => reset()}>Reset student selection</button>
            </div>
          )}
          <div className="assessment-report-actions">
            <span role="status">
              {busy ? (loadingRoster ? 'Loading students…' : 'Loading approved results…')
                : 'Only approved results appear on reports.'}
            </span>
            <button className="assessment-preview-button"
              disabled={busy || !classes.length || (individual && roster && !selected.length)}>
              <Search size={16} />
              {loadingRoster ? 'Load students' : 'Generate preview'}
            </button>
          </div>
        </fieldset>
      </form>
      {error && <p className="assessment-report-error" role="alert">{error}</p>}
      {!!missing?.length && (
        <p className="assessment-report-empty" role="status">
          No approved assessments for {missing.join(', ')}.
        </p>
      )}
      {count > 0 && (
        <>
          <div className="assessment-report-result-toolbar">
            <strong>{count} {consolidated ? 'subjects' : 'learners'}</strong>
            <button onClick={printDocument}><Printer size={16} />Print / Save PDF</button>
          </div>
          <div className="subject-scroll" tabIndex={0}>{content}</div>
          <PrintDocument>{content}</PrintDocument>
        </>
      )}
    </div>
  );
}
