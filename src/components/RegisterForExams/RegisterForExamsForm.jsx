import { RegistrationReview, HallPasses } from './RegistrationReview';
import {sameSection} from '../../lib/enrolmentReview';
import { useBulkRegister, useExamCatalogue } from './useBulkRegister';
import { bulkPayload, examError } from '../../lib/examAllocation';
import { api, getAuthUser } from '../../services/api';
import { usePeriodRegistrations } from '../../data/usePeriodRegistrations';
import SchoolPrintHeader from '../School/SchoolPrintHeader';
import SchoolContactDetails from '../School/SchoolContactDetails';
import ViewportModal from '../Modal/ViewportModal';
import React, { useState } from 'react';
import { usePortalData } from '../../data/PortalStore';
import {
  FileCheck,
  UserCheck,
  Users,
  Search,
  CheckCircle2,
  Printer,
  Calendar,
  Building2,
  BookOpen,
  Award,
  AlertCircle,
  XCircle,
  Plus,
  ArrowRight,
  ShieldCheck,
  Sparkles,
  Trash2
} from 'lucide-react';
import { examClasses } from '../../lib/examClasses';
import { studentInAssignedClass } from '../../lib/teacherClassAssignments';
import { reportClass } from '../../lib/terminalReportRecords';
import { formatDetailedClass } from '../../data/classStructure';



function rosterSection(student) {
  const placement = reportClass(student.level || student.classLevel);
  const section = student.classSection || student.subClass || student.section || placement.section;
  return /^[a-z]$/i.test(section) ? placement.level + section.toUpperCase() : section || '';
}

const EXAM_TYPES = [
  'End-of-Term Final Examination',
  'Mid-Term Mock Assessment',
  'BECE National Examination Mock',
  'Creche Terminal Developmental Evaluation',
  'Special Placement Assessment'
];

const EXAM_CENTERS = [
  'Main Examination Hall A',
  'Auditorium Hall B',
  'Science Block 1 (Lab A)',
  'ICT Lab 1',
  'Creche Activity Center',
  'Junior High Pavilion'
];

export default function RegisterForExamsForm({ setM, students: propStudents, assignedClasses, initialTarget, onRegistered, onVerification, onScopeChange }) {
  const {
    academicSettings,
    onboardedStudents,
    examRegistrations, syncErrors,
    registerIndividualExam,
    registerClassExams,
    cancelExamRegistration,
    classLevels,
    subjects: catalogSubjects,
    addSubject: saveSubjectToDb
  } = usePortalData();

  const allStudents = propStudents || onboardedStudents || [];
  const { levels, sections } = examClasses(assignedClasses, allStudents, classLevels);


  const [activeTab, setActiveTab] = useState(initialTarget?.tab || 'individual'); // 'individual' | 'bulk' | 'roster'
  const [isPrintingRoster, setIsPrintingRoster] = useState(false);

  // Individual Registration State
  const [indivSearch, setIndivSearch] = useState('');
  const [indivSort, setIndivSort] = useState('AZ'); // 'AZ' | 'ZA' | 'Class'
  const [selectedStudentId, setSelectedStudentId] = useState(initialTarget?.studentId || '');
  const [indivYearChoice, setIndivYear] = useState(initialTarget?.year || '');
  const indivYear = indivYearChoice || academicSettings?.academicYear || '';
  const [indivTermChoice, setIndivTerm] = useState(initialTarget?.term || '');
  const indivTerm = indivTermChoice || academicSettings?.academicTerm || '';
  const catalogue=useExamCatalogue(true);
  const bulkYear=catalogue.years?.includes(indivYear)?indivYear:'';
  const bulkTerm=catalogue.terms?.includes(indivTerm)?indivTerm:'';
  const setBulkYear=setIndivYear, setBulkTerm=setIndivTerm;
  const registrations = usePeriodRegistrations({ academicSettings, examRegistrations, syncErrors },
    activeTab === 'bulk' ? bulkYear : indivYear, activeTab === 'bulk' ? bulkTerm : indivTerm, true, { fresh: true });
  const currentRegistrations = registrations.rows;
  const [indivExamType, setIndivExamType] = useState(EXAM_TYPES[0]);
  const [indivCenter, setIndivCenter] = useState(EXAM_CENTERS[0]);
  const [indivIndexNum, setIndivIndexNum] = useState('');
  const [indivNotes, setIndivNotes] = useState('');

  // Student picker filters
  const [indivClassFilter, setIndivClassFilter] = useState(initialTarget?.classLevel || 'All');
  const [indivSubClassFilter, setIndivSubClassFilter] = useState(initialTarget?.subClass || 'All');
  const [indivGenderFilter, setIndivGenderFilter] = useState('All');
  const [indivRegFilter, setIndivRegFilter] = useState('All'); // 'All' | 'Not Registered' | 'Registered'

  // ── Subject Pool ─────────────────────────────────────────────────────────
  const subjectSaveLock = React.useRef(false);
  const [hiddenSubjects, setHiddenSubjects] = useState([]);
  const allSubjects = (catalogSubjects || []).filter(name => !hiddenSubjects.includes(name));
  const [newSubjectInput, setNewSubjectInput] = useState('');
  const [individualSelection, setSelectedSubjects] = useState(null);
  const selectedSubjects = allSubjects.filter(name => !individualSelection || individualSelection.includes(name));


  const filteredAllStudents = React.useMemo(() => {
    let list = [...(allStudents || [])];

    // Text search (name / ID / class)
    if (indivSearch.trim()) {
      const q = indivSearch.toLowerCase();
      list = list.filter(s =>
        (s.fullName || s.name || '').toLowerCase().includes(q) ||
        (s.studentId || s.id || '').toLowerCase().includes(q) ||
        (s.level || '').toLowerCase().includes(q)
      );
    }

    if (indivClassFilter !== 'All') list = list.filter(s => studentInAssignedClass(s, indivClassFilter));
    if (indivSubClassFilter !== 'All') list = list.filter(s => studentInAssignedClass(s, indivSubClassFilter));

    // Gender filter
    if (indivGenderFilter !== 'All') {
      list = list.filter(s => (s.gender || '').toLowerCase() === indivGenderFilter.toLowerCase());
    }

    // Registration status filter
    if (indivRegFilter === 'Not Registered') {
      const regIds = new Set(currentRegistrations.map(r => r.studentId));
      list = list.filter(s => !regIds.has(s.studentId || s.id));
    } else if (indivRegFilter === 'Registered') {
      const regIds = new Set(currentRegistrations.map(r => r.studentId));
      list = list.filter(s => regIds.has(s.studentId || s.id));
    }

    // Sort
    list.sort((a, b) => {
      if (indivSort === 'ZA') return (b.fullName || b.name || '').localeCompare(a.fullName || a.name || '');
      if (indivSort === 'Class') return (a.level || '').localeCompare(b.level || '') || (a.fullName || a.name || '').localeCompare(b.fullName || b.name || '');
      return (a.fullName || a.name || '').localeCompare(b.fullName || b.name || '');
    });
    return list;
  }, [allStudents, indivSearch, indivSort, indivClassFilter, indivSubClassFilter, indivGenderFilter, indivRegFilter, currentRegistrations]);

  // Bulk Registration State
  const [requestedClass, setBulkClass] = useState(initialTarget?.classLevel || '');
  const bulkLevels=(catalogue.classes || []).map(c=>c.name).filter(name=>!assignedClasses || levels.includes(name));
  const bulkClass=bulkLevels.includes(requestedClass)?requestedClass:bulkLevels[0] || '';
  const allowedSections=(catalogue.classes?.find(c=>c.name===bulkClass)?.sections || [])
    .filter(name=>!assignedClasses || sections(bulkClass).includes(name));
  const [bulkSection, setBulkSection] = useState(initialTarget?.subClass || 'All');
  const [bulkExamType, setBulkExamType] = useState(EXAM_TYPES[0]);
  const [bulkCenter, setBulkCenter] = useState(EXAM_CENTERS[0]);
  const register = useBulkRegister(activeTab==='bulk' && !!catalogue.classes,bulkYear,bulkTerm,bulkClass,bulkSection,allowedSections);
  const [subjectSearch,setSubjectSearch]=useState('');
  const [review,setReview]=useState(null);
  const [printingBatch,setPrintingBatch]=useState(false);
  const activeSubjects=catalogue.subjects || [];
  const [bulkSelection, setBulkSubjects] = useState([]);
  const bulkSubjects = activeSubjects.filter(name=>bulkSelection.includes(name));
  const [selectedBulkStudents, setSelectedBulkStudents] = useState([]);
  const [pending, setPending] = useState(null);
  const [posting, setPosting] = useState(false);
  const lock = React.useRef(false);
  React.useEffect(() => {
    setSelectedBulkStudents([]);
    setBulkSubjects([]);
  }, [register.key]);

  // Roster Filter State
  const [rosterClassFilter, setRosterClassFilter] = useState(initialTarget?.classLevel || 'All');
  const [rosterSectionFilter,setRosterSectionFilter]=useState(initialTarget?.subClass || 'All');
  const [rosterSearch, setRosterSearch] = useState('');
  const [printingPass, setPrintingPass] = useState(null);

  // Success Notice
  const [notice, setNotice] = useState('');
  const [registrationError, setRegistrationError] = useState('');

  // Auto-generate index number when student is picked
  const handleStudentPick = (stuId) => {
    setSelectedStudentId(stuId);
    const stu = allStudents.find(s => s.id === stuId || s.studentId === stuId);
    if (stu) {
      const cleanLevel = (stu.level || 'JHS3').replace(/\s+/g, '').toUpperCase();
      const numPart = stu.studentId ? stu.studentId.split('-').pop() : String(Math.floor(Math.random() * 900 + 100));
      setIndivIndexNum(`EXAM-2026-${cleanLevel}-${numPart}`);
    }
  };

  React.useEffect(() => {
    if (initialTarget?.studentId) handleStudentPick(initialTarget.studentId);
  }, [initialTarget]);

  // Toggle Subject selection
  const toggleIndivSubject = (sub) => {
    if (selectedSubjects.includes(sub)) {
      setSelectedSubjects(selectedSubjects.filter(s => s !== sub));
    } else {
      setSelectedSubjects([...selectedSubjects, sub]);
    }
  };

  const toggleBulkSubject = (sub) => {
    if (bulkSubjects.includes(sub)) {
      setBulkSubjects(bulkSubjects.filter(s => s !== sub));
    } else {
      setBulkSubjects([...bulkSubjects, sub]);
    }
  };

  // Add a new subject to the shared pool and database
  const addSubjectToPool = async () => {
    if (subjectSaveLock.current) return;
    const trimmed = newSubjectInput.trim();
    if (!trimmed) return;
    if (allSubjects.some(s => s.toLowerCase() === trimmed.toLowerCase())) {
      alert('This subject already exists in the list.');
      return;
    }
    subjectSaveLock.current = true;
    try {
      if (!saveSubjectToDb) throw new Error('Subject saving is unavailable.');
      await saveSubjectToDb(trimmed);
    } catch (error) {
      alert(`Subject was not saved to the database: ${error.message}`);
      return;
    } finally { subjectSaveLock.current = false; }
    setHiddenSubjects(current => current.filter(name => name !== trimmed));
    setSelectedSubjects(prev => prev && [...prev, trimmed]);
    setNewSubjectInput('');
  };

  // Remove a subject from the pool entirely (and deselect it)
  const removeSubjectFromPool = (sub) => {
    setHiddenSubjects(prev => [...prev, sub]);
    setSelectedSubjects(prev => prev?.filter(s => s !== sub));
  };

  // Submit Individual Registration
  const handleIndividualSubmit = async (e) => {
    setRegistrationError('');
    setNotice('');
    if (e) e.preventDefault();
    if (!selectedStudentId) {
      alert('Please select a student to register.');
      return;
    }
    if (!catalogue.years?.includes(indivYear) || !catalogue.terms?.includes(indivTerm)) {
      setRegistrationError('Choose an active academic year and term before registering.'); return;
    }
    const stu = allStudents.find(s => s.id === selectedStudentId || s.studentId === selectedStudentId);
    if (!stu) {
      alert('Student record not found.');
      return;
    }
    if (selectedSubjects.length === 0) {
      alert('Please select at least one subject for examination.');
      return;
    }

    const regData = {
      studentUuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(stu.id) ? stu.id : (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(stu.studentId) ? stu.studentId : ''),
      studentId: stu.studentId || stu.id,
      studentName: stu.fullName,
      classLevel: reportClass(stu.level || stu.classLevel).level,
      subClass: rosterSection(stu),
      gender: stu.gender || stu.sex || '',
      academicYear: indivYear,
      term: indivTerm,
      examType: indivExamType,
      indexNumber: indivIndexNum || `EXAM-${Date.now()}`,
      examCenter: indivCenter,
      subjects: selectedSubjects,
      notes: indivNotes
    };

    try {
      const saved = await registerIndividualExam(regData);
      onRegistered?.({ studentId: saved.studentId, classLevel: regData.classLevel,
        subClass: saved.subClass || regData.subClass, year: indivYear, term: indivTerm });
      setNotice(`Candidate ${stu.fullName} (${saved.indexNumber || regData.indexNumber}) registered for ${indivExamType}.`);
    } catch (err) {
      setRegistrationError(err?.message || 'The database did not save this exam registration.');
      return;
    }


    setTimeout(() => setNotice(''), 6000);
    setSelectedStudentId('');
    setIndivNotes('');
  };

  const eligible = register.rows.filter(row=>!row.blocked);
  const selected = eligible.filter(row=>selectedBulkStudents.includes(row.studentUuid));
  const canSubmit = !posting && !pending && selected.length > 0 && selected.length <= 1000
    && bulkSubjects.length > 0 && bulkSubjects.length <= 30;
  async function submitBatch(action) {
    if (lock.current) return;
    if (!action.actor || action.actor !== getAuthUser()?.id) {
      setRegistrationError('Sign in with the original account to retry.');
      return;
    }
    lock.current = true;
    setPosting(true); setNotice(''); setRegistrationError('');
    try {
      const confirmed=await registerClassExams(action.input);
      setRosterClassFilter(action.input.classLevel);
      setRosterSectionFilter(new Set(confirmed.map(row=>row.subClass)).size===1?confirmed[0].subClass:'All');
      setSelectedBulkStudents([]); setBulkSubjects([]); setSubjectSearch(''); setRosterSearch('');
      setPending(null);
      const {academicYear,term,classLevel}=action.input;
      const sections=[...new Set(confirmed.map(row=>row.subClass))];
      const reviews=await Promise.allSettled(sections.map(sub_class=>api.getEnrolmentReview({
        academic_year:academicYear,term,class_level:classLevel,sub_class
      })));
      if (reviews.some(result=>result.status==='rejected'))
        setRegistrationError('Registration saved. Refresh term enrolments to check the latest status.');
      setNotice('Confirmed ' + action.input.students.length + ' registrations in the current register.');
      setIndivYear(action.input.academicYear);
      setIndivTerm(action.input.term);
      setActiveTab('roster');
    } catch (err) {
      const uncertain = err.code==='NETWORK_RESPONSE_UNAVAILABLE' || err.status>=500 || /timed out|invalid JSON|did not confirm this operation/i.test(err.message);
      setPending(uncertain ? action : null);
      setRegistrationError(examError(err));
      if ([409,422].includes(err.status)) catalogue.reload();
    } finally {
      register.reload();
      registrations.retry();
      setPosting(false);
      lock.current = false;
    }
  }
  function handleBulkSubmit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    const input = {classLevel:bulkClass, academicYear:bulkYear, term:bulkTerm, examType:bulkExamType,
      examCenter:bulkCenter, subjects:bulkSubjects, students:selected};
    try { bulkPayload(input); }
    catch (err) { setRegistrationError(err.message); return; }
    setReview({actor:getAuthUser()?.id,input});
  }

  // Filtered Roster
  const filteredRoster = currentRegistrations.filter(r => {
    const stu = (allStudents || []).find(s =>
      (s.id && (s.id === r.studentUuid || s.id === r.studentId)) ||
      (s.studentId && (s.studentId === r.studentId || s.studentId === r.studentUuid)) ||
      (s.fullName && r.studentName && s.fullName.toLowerCase().trim() === r.studentName.toLowerCase().trim())
    );
    const candidateSubClass = r.subClass || stu?.classSection || stu?.subClass || stu?.section || (r.classLevel ? formatDetailedClass(r.classLevel, stu?.classSection) : '') || r.classLevel || '';
    const rawGender = r.gender || stu?.gender || stu?.sex || '';

    const matchesClass = rosterClassFilter === 'All' ||
      reportClass(r.classLevel || candidateSubClass).level === rosterClassFilter;

    const matchesSearch = !rosterSearch || 
      (r.studentName || '').toLowerCase().includes(rosterSearch.toLowerCase()) ||
      (r.indexNumber || '').toLowerCase().includes(rosterSearch.toLowerCase()) ||
      (r.studentId || '').toLowerCase().includes(rosterSearch.toLowerCase()) ||
      candidateSubClass.toLowerCase().includes(rosterSearch.toLowerCase()) ||
      rawGender.toLowerCase().includes(rosterSearch.toLowerCase());

    return matchesClass && matchesSearch && (rosterSectionFilter==='All' ||
      sameSection(r.classLevel,r.subClass,{class_level:rosterClassFilter,sub_class:rosterSectionFilter}));
  });

  const contextClass=activeTab==='bulk'?bulkClass:activeTab==='roster'?rosterClassFilter:indivClassFilter;
  const contextSection=activeTab==='bulk'?bulkSection:activeTab==='roster'?rosterSectionFilter:indivSubClassFilter;
  React.useEffect(()=>{
    if (!contextClass || !indivYear || !indivTerm) return;
    onScopeChange?.({academic_year:indivYear,term:indivTerm,class_level:contextClass==='All'?'':contextClass,
      sub_class:contextSection==='All'?'':contextSection});
  },[onScopeChange,contextClass,contextSection,indivYear,indivTerm]);
  const printable=filteredRoster.filter(r=>r.indexNumber && !/cancel|inactive|reject|deleted|withdraw/i.test(r.status));
  function switchTab(tab) {
    const level=activeTab==='bulk'?bulkClass:activeTab==='roster'?rosterClassFilter:indivClassFilter;
    const section=activeTab==='bulk'?bulkSection:activeTab==='roster'?rosterSectionFilter:indivSubClassFilter;
    if (level && level!=='All') {
      setBulkClass(level); setBulkSection(section);
      setIndivClassFilter(level); setIndivSubClassFilter(section);
      setRosterClassFilter(level); setRosterSectionFilter(section);
    }
    setActiveTab(tab);
  }
  return (
    <div style={{ background: '#0f172a', borderRadius: 14, color: '#f8fafc', padding: 22, border: '1px solid #334155' }}>
      {review && <RegistrationReview input={review.input} onCancel={()=>setReview(null)} onConfirm={()=>{
        setReview(null);
        submitBatch({...review,input:{...review.input,idempotencyKey:crypto.randomUUID()}});
      }}/>}
      {printingBatch && <HallPasses rows={printable} onClose={()=>setPrintingBatch(false)}/>}
      {catalogue.error && <p role="alert">{catalogue.error} <button onClick={catalogue.reload}>Reload catalogue</button></p>}
      {onVerification && <button type="button" className="academic-button" style={{marginBottom:14}} onClick={()=>{
        const bulk=activeTab==='bulk';
        const level=bulk?bulkClass:activeTab==='roster'?rosterClassFilter:indivClassFilter;
        const section=bulk?bulkSection:activeTab==='roster'?rosterSectionFilter:indivSubClassFilter;
        onVerification({academic_year:bulk?bulkYear:indivYear,term:bulk?bulkTerm:indivTerm,
          class_level:level==='All'?'':level,sub_class:section==='All'?'':section});
      }}>Term Enrolment Verification</button>}
      {/* Top Banner Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 14, borderBottom: '2px solid #334155', paddingBottom: 16, marginBottom: 20 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ background: 'linear-gradient(135deg, #0284c7, #38bdf8)', padding: '6px 10px', borderRadius: 8, color: '#fff' }}>
              <FileCheck size={20} />
            </span>
            <h2 style={{ margin: 0, fontSize: 19, fontWeight: 900, color: '#ffffff' }}>
              Examination Candidate Registration Terminal
            </h2>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#94a3b8' }}>
            Academic Head Control Board · Register individual candidates or bulk-register entire classes for terminal examinations & issue official hall passes.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ background: '#1e293b', border: '1px solid #0284c7', color: '#38bdf8', fontSize: 12, fontWeight: 800, padding: '6px 14px', borderRadius: 20, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <ShieldCheck size={14} /> Academic Head Authorized
          </span>
          <span style={{ background: '#0369a1', color: '#fff', fontSize: 12, fontWeight: 800, padding: '6px 14px', borderRadius: 20 }}>
            {currentRegistrations.length} Registered Candidates
          </span>
        </div>
      </div>

      {registrationError && <p role="alert">{registrationError}</p>}
      {registrations.error && <p role="alert">{registrations.error}</p>}
      {registrations.loading && <p role="status">Checking registered subjects…</p>}
      {notice && (
        <div style={{ background: '#064e3b', border: '1px solid #10b981', color: '#a7f3d0', padding: '12px 18px', borderRadius: 10, marginBottom: 20, display: 'flex', alignItems: 'center', gap: 10, fontWeight: 700, fontSize: 13 }}>
          <CheckCircle2 size={18} />
          <span>{notice}</span>
        </div>
      )}

      {/* Main Tab Switcher */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 22, borderBottom: '1px solid #334155', paddingBottom: 12, overflowX: 'auto' }}>
        <button
          disabled={posting} onClick={() => switchTab('individual')}
          style={{
            padding: '10px 18px', borderRadius: 8, border: 'none',
            background: activeTab === 'individual' ? '#0284c7' : '#1e293b',
            color: activeTab === 'individual' ? '#fff' : '#cbd5e1',
            fontWeight: 800, fontSize: 13, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8
          }}
        >
          <UserCheck size={16} /> Individual Candidate Registration
        </button>

        <button
          disabled={posting} onClick={() => switchTab('bulk')}
          style={{
            padding: '10px 18px', borderRadius: 8, border: 'none',
            background: activeTab === 'bulk' ? '#0284c7' : '#1e293b',
            color: activeTab === 'bulk' ? '#fff' : '#cbd5e1',
            fontWeight: 800, fontSize: 13, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8
          }}
        >
          <Users size={16} /> Bulk Class Exam Registration
        </button>

        <button
          disabled={posting} onClick={() => switchTab('roster')}
          style={{
            padding: '10px 18px', borderRadius: 8, border: 'none',
            background: activeTab === 'roster' ? '#0284c7' : '#1e293b',
            color: activeTab === 'roster' ? '#fff' : '#cbd5e1',
            fontWeight: 800, fontSize: 13, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8
          }}
        >
          <BookOpen size={16} /> Exam Roster & Admit Passes ({currentRegistrations.length})
        </button>
      </div>

      {/* ── TAB 1: INDIVIDUAL STUDENT REGISTRATION ── */}
      {activeTab === 'individual' && (
        <form onSubmit={handleIndividualSubmit} style={{ background: '#1e293b', borderRadius: 12, padding: 20, border: '1px solid #334155' }}>
          <h3 style={{ margin: '0 0 16px', fontSize: 16, color: '#38bdf8', display: 'flex', alignItems: 'center', gap: 8 }}>
            <UserCheck size={18} /> Register Single Candidate for Examination
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginBottom: 20 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 800, color: '#cbd5e1', marginBottom: 6 }}>
                1. Select Academic Year
              </label>
              <select
                value={indivYear}
                onChange={(e) => setIndivYear(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', background: '#0f172a', border: '1px solid #475569', borderRadius: 8, color: '#fff', fontSize: 13 }}
              >
                <option value="">Choose year</option>
                {catalogue.years?.map(name=><option key={name}>{name}</option>)}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 800, color: '#cbd5e1', marginBottom: 6 }}>
                2. Select Academic Term
              </label>
              <select
                value={indivTerm}
                onChange={(e) => setIndivTerm(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', background: '#0f172a', border: '1px solid #475569', borderRadius: 8, color: '#fff', fontSize: 13 }}
              >
                <option value="">Choose term</option>
                {catalogue.terms?.map(name=><option key={name}>{name}</option>)}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 800, color: '#cbd5e1', marginBottom: 6 }}>
                3. Examination Category / Type
              </label>
              <select
                value={indivExamType}
                onChange={(e) => setIndivExamType(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', background: '#0f172a', border: '1px solid #475569', borderRadius: 8, color: '#fff', fontSize: 13 }}
              >
                {EXAM_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 800, color: '#cbd5e1', marginBottom: 6 }}>
                4. Allocated Examination Hall / Center
              </label>
              <select
                value={indivCenter}
                onChange={(e) => setIndivCenter(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', background: '#0f172a', border: '1px solid #475569', borderRadius: 8, color: '#fff', fontSize: 13 }}
              >
                {EXAM_CENTERS.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>

          {/* Student Picker */}
          <div style={{ background: '#0f172a', padding: 16, borderRadius: 10, border: '1px solid #334155', marginBottom: 20 }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <label style={{ fontSize: 13, fontWeight: 900, color: '#38bdf8' }}>
                5. Pick Student Candidate
                <span style={{ marginLeft: 8, background: '#0284c7', color: '#fff', fontSize: 11, fontWeight: 800, padding: '2px 9px', borderRadius: 20 }}>
                  {filteredAllStudents.length} of {allStudents.length}
                </span>
              </label>
            </div>

            {/* Filter bar */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, marginBottom: 10 }}>
              {/* Text search */}
              <div style={{ position: 'relative', gridColumn: 'span 2' }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', pointerEvents: 'none' }} />
                <input
                  type="text"
                  placeholder="Search by name, student ID, or class..."
                  value={indivSearch}
                  onChange={(e) => setIndivSearch(e.target.value)}
                  style={{ width: '100%', padding: '9px 12px 9px 32px', background: '#1e293b', border: '1px solid #334155', borderRadius: 8, color: '#fff', fontSize: 13, boxSizing: 'border-box' }}
                />
              </div>

              {/* Class / Level filter */}
              <select
                aria-label="Candidate class" value={indivClassFilter}
                onChange={(e) => {
                  setSelectedStudentId('');
                  setIndivClassFilter(e.target.value);
                  setIndivSubClassFilter('All');
                }}
                style={{ padding: '9px 10px', background: '#1e293b', border: '1px solid #334155', borderRadius: 8, color: '#fff', fontSize: 12, fontWeight: 700 }}
              >
                <option value="All">All Classes</option>
                {levels.map(lvl => <option key={lvl} value={lvl}>{lvl}</option>)}
              </select>

              {/* Sub-Class / Section filter */}
              <select
                aria-label="Candidate section" value={indivSubClassFilter}
                onChange={(e) => { setSelectedStudentId(''); setIndivSubClassFilter(e.target.value); }}
                style={{ padding: '9px 10px', background: '#1e293b', border: '1px solid #0284c7', borderRadius: 8, color: '#38bdf8', fontSize: 12, fontWeight: 700 }}
              >
                <option value="All">All Sub-Classes</option>
                {(indivClassFilter === 'All' ? levels.flatMap(sections) : sections(indivClassFilter)).map(sub => <option key={sub} value={sub}>{sub}</option>)}
              </select>

              {/* Gender filter */}
              <select
                value={indivGenderFilter}
                onChange={(e) => setIndivGenderFilter(e.target.value)}
                style={{ padding: '9px 10px', background: '#1e293b', border: '1px solid #334155', borderRadius: 8, color: '#fff', fontSize: 12, fontWeight: 700 }}
              >
                <option value="All">All Genders</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
              </select>

              {/* Registration status filter */}
              <select
                value={indivRegFilter}
                onChange={(e) => setIndivRegFilter(e.target.value)}
                style={{ padding: '9px 10px', background: '#1e293b', border: '1px solid #334155', borderRadius: 8, color: '#fff', fontSize: 12, fontWeight: 700 }}
              >
                <option value="All">All Students</option>
                <option value="Not Registered">Not Yet Registered</option>
                <option value="Registered">Already Registered</option>
              </select>

              {/* Sort */}
              <select
                value={indivSort}
                onChange={(e) => setIndivSort(e.target.value)}
                style={{ padding: '9px 10px', background: '#1e293b', border: '1px solid #0284c7', borderRadius: 8, color: '#38bdf8', fontSize: 12, fontWeight: 800 }}
              >
                <option value="AZ">Sort: A → Z</option>
                <option value="ZA">Sort: Z → A</option>
                <option value="Class">Sort: Class</option>
              </select>

              {/* Clear filters */}
              {(indivClassFilter !== 'All' || indivSubClassFilter !== 'All' || indivGenderFilter !== 'All' || indivRegFilter !== 'All' || indivSearch) && (
                <button
                  type="button"
                  onClick={() => { setIndivClassFilter('All'); setIndivSubClassFilter('All'); setIndivGenderFilter('All'); setIndivRegFilter('All'); setIndivSearch(''); }}
                  style={{ padding: '9px 12px', background: '#334155', border: 'none', borderRadius: 8, color: '#94a3b8', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  ✕ Clear Filters
                </button>
              )}
            </div>

            {/* Dropdown select */}
            <select
              aria-label="Exam candidate"
              value={selectedStudentId}
              onChange={(e) => handleStudentPick(e.target.value)}
              style={{ width: '100%', padding: '12px', background: '#1e293b', border: '1px solid #0284c7', borderRadius: 8, color: '#fff', fontSize: 14, fontWeight: 700 }}
            >
              <option value="">-- Choose Student Candidate from Filtered List ({filteredAllStudents.length}) --</option>
              {filteredAllStudents.map((s) => {
                const isReg = currentRegistrations.some(r => [s.id,s.studentId,s.studentUuid].includes(r.studentId));
                return (
                  <option key={s.id || s.studentId} value={s.id || s.studentId}>
                    {isReg ? '✓ ' : ''}{s.fullName} ({s.studentId}) — {s.level || 'Unassigned'}{s.gender ? ` · ${s.gender}` : ''}
                  </option>
                );
              })}
            </select>

            {/* Selected Student Card */}
            {selectedStudentId && (() => {
              const s = allStudents.find(stu => stu.id === selectedStudentId || stu.studentId === selectedStudentId);
              if (!s) return null;
              return (
                <div style={{ marginTop: 14, background: '#1e293b', padding: 14, borderRadius: 8, border: '1px solid #0369a1', display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ width: 44, height: 44, borderRadius: '50%', background: '#0284c7', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, fontWeight: 900 }}>
                    {s.fullName.charAt(0)}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 15, fontWeight: 900, color: '#ffffff' }}>{s.fullName}</div>
                    <div style={{ fontSize: 12, color: '#94a3b8' }}>
                      Student ID: <strong style={{ color: '#38bdf8' }}>{s.studentId}</strong> | Class: <strong style={{ color: '#38bdf8' }}>{s.level || 'N/A'}</strong> | Guardian: {s.guardianName || 'N/A'}
                    </div>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: '#cbd5e1', marginBottom: 4 }}>
                      Exam Index Number:
                    </label>
                    <input
                      type="text"
                      value={indivIndexNum}
                      onChange={(e) => setIndivIndexNum(e.target.value)}
                      style={{ padding: '6px 10px', background: '#0f172a', border: '1px solid #38bdf8', borderRadius: 6, color: '#38bdf8', fontSize: 13, fontWeight: 900, textAlign: 'center' }}
                    />
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Subject Checkboxes — Individual */}
          <div style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <label style={{ fontSize: 13, fontWeight: 900, color: '#38bdf8' }}>
                6. Select Subjects for Candidate Examination ({selectedSubjects.length} Selected)
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={() => setSelectedSubjects([...allSubjects])} style={{ background: '#0369a1', color: '#fff', border: 'none', padding: '4px 10px', borderRadius: 6, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                  Select All
                </button>
                <button type="button" onClick={() => setSelectedSubjects([])} style={{ background: '#334155', color: '#cbd5e1', border: 'none', padding: '4px 10px', borderRadius: 6, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                  Clear All
                </button>
              </div>
            </div>

            {/* Add new subject row */}
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <input
                type="text"
                placeholder="Type a new subject name and press Add…"
                value={newSubjectInput}
                onChange={(e) => setNewSubjectInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSubjectToPool(false); } }}
                style={{ flex: 1, padding: '9px 12px', background: '#0f172a', border: '1px solid #0284c7', borderRadius: 8, color: '#fff', fontSize: 13 }}
              />
              <button
                type="button"
                onClick={() => addSubjectToPool(false)}
                style={{ padding: '9px 16px', background: 'linear-gradient(135deg,#0284c7,#0369a1)', color: '#fff', border: 'none', borderRadius: 8, fontWeight: 800, fontSize: 13, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}
              >
                <Plus size={14} /> Add Subject
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
              {allSubjects.map((sub) => {
                const isSelected = selectedSubjects.includes(sub);
                return (
                  <div
                    key={sub}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8, padding: '10px 10px 10px 12px',
                      background: isSelected ? 'rgba(2, 132, 199, 0.2)' : '#0f172a',
                      border: `1px solid ${isSelected ? '#0284c7' : '#334155'}`,
                      borderRadius: 8, cursor: 'pointer', transition: 'all 0.15s ease'
                    }}
                    onClick={() => toggleIndivSubject(sub)}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleIndivSubject(sub)}
                      onClick={(e) => e.stopPropagation()}
                      style={{ width: 16, height: 16, accentColor: '#0284c7', flexShrink: 0, cursor: 'pointer' }}
                    />
                    <span style={{ flex: 1, fontSize: 12.5, fontWeight: isSelected ? 800 : 500, color: isSelected ? '#ffffff' : '#cbd5e1' }}>{sub}</span>
                    <button
                      type="button"
                      title="Remove this subject from the list"
                      onClick={(e) => { e.stopPropagation(); removeSubjectFromPool(sub); }}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', padding: 2, lineHeight: 1, flexShrink: 0, display: 'flex', alignItems: 'center' }}
                    >
                      <XCircle size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div style={{ marginBottom: 20 }}>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 800, color: '#cbd5e1', marginBottom: 6 }}>
              Special Examination Accommodations / Academic Head Remarks (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. Extra time accommodation granted / Left-handed desk required / Medical pass..."
              value={indivNotes}
              onChange={(e) => setIndivNotes(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', background: '#0f172a', border: '1px solid #475569', borderRadius: 8, color: '#fff', fontSize: 13 }}
            />
          </div>

          <button
            type="submit"
            style={{
              width: '100%', padding: '14px', background: 'linear-gradient(135deg, #0284c7, #0369a1)',
              color: '#ffffff', border: 'none', borderRadius: 10, fontWeight: 900, fontSize: 15,
              cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
              boxShadow: '0 4px 14px rgba(2, 132, 199, 0.4)'
            }}
          >
            <ShieldCheck size={18} /> Confirm Candidate Examination Registration
          </button>
        </form>
      )}

      {/* ── TAB 2: BULK CLASS EXAM REGISTRATION ── */}
      {activeTab === 'bulk' && (
        <form className="exam-bulk" onSubmit={handleBulkSubmit} style={{ background: '#1e293b', borderRadius: 12, padding: 20, border: '1px solid #334155' }}>
          <fieldset disabled={posting || !!pending}>
          <h3 style={{ margin: '0 0 16px', fontSize: 16, color: '#38bdf8', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={18} /> Register verified learners for examination
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginBottom: 20 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 800, color: '#cbd5e1', marginBottom: 6 }}>
                1. Target Class Level
              </label>
              <select
                aria-label="Target class level" value={bulkClass}
                onChange={(e) => { setBulkClass(e.target.value); setBulkSection('All'); }}
                style={{ width: '100%', padding: '10px 12px', background: '#0f172a', border: '1px solid #0284c7', borderRadius: 8, color: '#38bdf8', fontSize: 14, fontWeight: 900 }}
              >
                {bulkLevels.map(lvl => <option key={lvl} value={lvl}>{lvl}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="bulk-exam-section" style={{display:'block',fontSize:12,fontWeight:800,color:'#cbd5e1',marginBottom:6}}>Class section</label>
              <select id="bulk-exam-section" value={bulkSection} onChange={e => setBulkSection(e.target.value)}
                style={{width:'100%',padding:'10px 12px',background:'#0f172a',border:'1px solid #475569',borderRadius:8,color:'#fff'}}>
                <option value="All">All sections</option>
                {allowedSections.map(section => <option key={section}>{section}</option>)}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 800, color: '#cbd5e1', marginBottom: 6 }}>
                2. Academic Session Year
              </label>
              <select
                value={bulkYear}
                onChange={(e) => setBulkYear(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', background: '#0f172a', border: '1px solid #475569', borderRadius: 8, color: '#fff', fontSize: 13 }}
              >
                <option value="">Choose year</option>
                {catalogue.years?.map(name=><option key={name}>{name}</option>)}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 800, color: '#cbd5e1', marginBottom: 6 }}>
                3. Academic Term
              </label>
              <select
                value={bulkTerm}
                onChange={(e) => setBulkTerm(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', background: '#0f172a', border: '1px solid #475569', borderRadius: 8, color: '#fff', fontSize: 13 }}
              >
                <option value="">Choose term</option>
                {catalogue.terms?.map(name=><option key={name}>{name}</option>)}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 800, color: '#cbd5e1', marginBottom: 6 }}>
                4. Examination Center / Hall
              </label>
              <select
                value={bulkCenter}
                onChange={(e) => setBulkCenter(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', background: '#0f172a', border: '1px solid #475569', borderRadius: 8, color: '#fff', fontSize: 13 }}
              >
                {EXAM_CENTERS.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>

          </fieldset>
          <section style={{background:'#0f172a',padding:16,borderRadius:10,marginBottom:20,color:'white'}}>
            <button type="button" disabled={posting} onClick={()=>{catalogue.reload(); register.reload();}}>Refresh register</button>
            {register.loading && <p role="status">Checking enrolments and prior exams…</p>}
            {register.error && <p role="alert">{register.error}</p>}
            {pending && <p role="alert">Reply unavailable for {pending.input.classLevel} · {pending.input.academicYear} · {pending.input.term} · {pending.input.examType} · {pending.input.examCenter} · {pending.input.subjects.join(', ')} · {pending.input.students.length} learners.
              <button type="button" disabled={posting} onClick={()=>submitBatch(pending)}>Retry identical request</button>
              <button type="button" disabled={posting} onClick={()=>{setPending(null); register.reload();}}>Reconcile and start a new selection</button>
            </p>}
            {bulkSubjects.length>30 && <p role="alert">Select at most 30 subjects.</p>}
            {selected.length>1000 && <p role="alert">Select at most 1,000 learners.</p>}
            <p>{selected.length} selected · {eligible.length} eligible · {register.rows.length-eligible.length} require review</p>
            <label><input type="checkbox" disabled={posting || !!pending || !eligible.length || eligible.length>1000}
              checked={!!eligible.length && selected.length===eligible.length}
              onChange={e=>setSelectedBulkStudents(e.target.checked?eligible.map(s=>s.studentUuid):[])}/> Select all eligible learners</label>
            <button type="button" disabled={posting || !!pending} onClick={()=>setSelectedBulkStudents([])}>Clear Selection</button>
            <div style={{maxHeight:320,overflow:'auto'}}>
              <table><thead><tr>{['Select','Student','Subclass','Enrolment','Exam status'].map(label=><th key={label}>{label}</th>)}</tr></thead>
              <tbody>{register.rows.map(row=><tr key={row.studentUuid}>
                <td><input aria-label={row.studentName+' · '+row.studentCode} type="checkbox" disabled={!!row.blocked || posting || !!pending}
                  checked={selectedBulkStudents.includes(row.studentUuid)}
                  onChange={e=>setSelectedBulkStudents(e.target.checked?[...selectedBulkStudents,row.studentUuid]:selectedBulkStudents.filter(id=>id!==row.studentUuid))}/></td>
                <td>{row.studentName} · {row.studentCode}</td><td>{row.subClass}</td>
                <td>{row.verified?'Verified':'Unverified'} {!row.verified && onVerification &&
                  <button type="button" onClick={()=>onVerification({academic_year:bulkYear,term:bulkTerm,class_level:bulkClass,sub_class:row.subClass})}>Verify enrolment</button>}</td>
                <td>{row.blocked || 'Pending'}</td>
              </tr>)}</tbody></table>
            </div>
          </section>

          <fieldset disabled={posting || !!pending}>
          <input type="search" aria-label="Search subjects" placeholder="Search subjects" value={subjectSearch} onChange={e=>setSubjectSearch(e.target.value)}
            style={{padding:10,marginBottom:14,width:'100%',borderRadius:6,background:'white',color:'#14253d'}}/>
          {/* Class Subjects Grid — Bulk */}
          <div style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <label style={{ fontSize: 13, fontWeight: 900, color: '#38bdf8' }}>
                Subjects for Class {bulkClass} Examination ({bulkSubjects.length} Selected)
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={() => setBulkSubjects([...activeSubjects])} style={{ background: '#0369a1', color: '#fff', border: 'none', padding: '4px 10px', borderRadius: 6, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                  Select All
                </button>
                <button type="button" onClick={() => setBulkSubjects([])} style={{ background: '#334155', color: '#cbd5e1', border: 'none', padding: '4px 10px', borderRadius: 6, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                  Clear All
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
              {activeSubjects.filter(name=>name.toLowerCase().includes(subjectSearch.toLowerCase().trim())).map((sub) => {
                const isSelected = bulkSubjects.includes(sub);
                return (
                  <div
                    key={sub}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8, padding: '10px 10px 10px 12px',
                      background: isSelected ? 'rgba(2, 132, 199, 0.2)' : '#0f172a',
                      border: `1px solid ${isSelected ? '#0284c7' : '#334155'}`,
                      borderRadius: 8, cursor: 'pointer', transition: 'all 0.15s ease'
                    }}
                    onClick={() => toggleBulkSubject(sub)}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleBulkSubject(sub)}
                      onClick={(e) => e.stopPropagation()}
                      style={{ width: 16, height: 16, accentColor: '#0284c7', flexShrink: 0, cursor: 'pointer' }}
                    />
                    <span style={{ flex: 1, fontSize: 12.5, fontWeight: isSelected ? 800 : 500, color: isSelected ? '#ffffff' : '#cbd5e1' }}>{sub}</span>

                  </div>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={!canSubmit}
            style={{
              width: '100%', padding: '14px',
              background: !canSubmit ? '#334155' : 'linear-gradient(135deg, #059669, #10b981)',
              color: '#ffffff', border: 'none', borderRadius: 10, fontWeight: 900, fontSize: 15,
              cursor: !canSubmit ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
              boxShadow: '0 4px 14px rgba(16, 185, 129, 0.3)'
            }}
          >
            <Users size={18} /> Review Registration · {bulkClass} ({selected.length} Students)
          </button>
          </fieldset>
        </form>
      )}

      {/* ── TAB 3: ROSTER & PRINTABLE HALL PASSES ── */}
      {activeTab === 'roster' && (
        <div style={{ background: '#1e293b', borderRadius: 12, padding: 20, border: '1px solid #334155' }}>
          {/* Controls Bar */}
          <div style={{ display: 'flex', gap: 12, justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', marginBottom: 16 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flex: 1, minWidth: 260 }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <Search size={16} style={{ position: 'absolute', left: 12, top: 12, color: '#94a3b8' }} />
                <input
                  type="text"
                  placeholder="Search registered candidate by name, student ID, or index number..."
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px 10px 36px', background: '#0f172a', border: '1px solid #475569', borderRadius: 8, color: '#fff', fontSize: 13 }}
                />
              </div>

              <select
                value={rosterClassFilter}
                onChange={(e) => {setRosterClassFilter(e.target.value);setRosterSectionFilter('All');}}
                style={{ padding: '10px 14px', background: '#0f172a', border: '1px solid #475569', borderRadius: 8, color: '#38bdf8', fontSize: 13, fontWeight: 800 }}
              >
                <option value="All">All Class Levels</option>
                {levels.map(l => <option key={l} value={l}>{l}</option>)}
              </select>
              <select aria-label="Registered section" value={rosterSectionFilter} onChange={e=>setRosterSectionFilter(e.target.value)}>
                <option value="All">All sections</option>
                {sections(rosterClassFilter).map(section=><option key={section}>{section}</option>)}
              </select>
              <button type="button" className="academic-button" disabled={!printable.length || registrations.loading} onClick={()=>setPrintingBatch(true)}>Print Hall Passes ({printable.length})</button>

            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {filteredRoster.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const targetName = rosterClassFilter === 'All' ? 'ALL classes' : `class ${rosterClassFilter}`;
                    if (window.confirm(`⚠️ Are you sure you want to DELETE ALL ${filteredRoster.length} exam candidate registrations for ${targetName}?`)) {
                      Promise.all(filteredRoster.map((item) => cancelExamRegistration(item.id || item.indexNumber || item.studentId)))
                        .then(() => {
                          setNotice(`Deleted ${filteredRoster.length} candidate examination registrations for ${targetName}.`);
                          setTimeout(() => setNotice(''), 5000);
                        })
                        .catch((err) => setNotice(err?.message || 'The database did not delete these exam registrations.'));
                    }
                  }}
                  style={{
                    padding: '10px 16px', background: '#7f1d1d', color: '#fca5a5', border: '1px solid #ef4444',
                    borderRadius: 8, fontWeight: 800, fontSize: 12.5, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: 6
                  }}
                >
                  <Trash2 size={15} /> Delete {rosterClassFilter === 'All' ? 'All' : rosterClassFilter} Exam Candidates ({filteredRoster.length})
                </button>
              )}

              <button
                type="button"
                onClick={() => setIsPrintingRoster(true)}
                style={{
                  padding: '10px 16px', background: '#0369a1', color: '#fff', border: 'none',
                  borderRadius: 8, fontWeight: 800, fontSize: 12.5, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: 6, boxShadow: '0 4px 12px rgba(3, 105, 161, 0.3)'
                }}
              >
                <Printer size={15} /> Print Complete Examination Roster
              </button>
            </div>
          </div>

          {/* Table */}
          {filteredRoster.length === 0 ? (
            <div style={{ padding: 30, textAlign: 'center', color: '#94a3b8', fontSize: 13, border: '1px dashed #334155', borderRadius: 8 }}>
              📋 No registered examination candidates found matching your filter criteria.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#0f172a', color: '#94a3b8', textAlign: 'left', borderBottom: '2px solid #334155' }}>
                    <th style={{ padding: '10px 14px' }}>Candidate Index #</th>
                    <th style={{ padding: '10px 14px' }}>Student Full Name</th>
                    <th style={{ padding: '10px 14px' }}>Sub Class Level</th>
                    <th style={{ padding: '10px 14px' }}>Gender</th>
                    <th style={{ padding: '10px 14px' }}>Exam Category / Hall</th>
                    <th style={{ padding: '10px 14px' }}>Registered Subjects</th>
                    <th style={{ padding: '10px 14px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRoster.map((r) => {
                    const stu = (allStudents || []).find(s =>
                      (s.id && (s.id === r.studentUuid || s.id === r.studentId)) ||
                      (s.studentId && (s.studentId === r.studentId || s.studentId === r.studentUuid)) ||
                      (s.fullName && r.studentName && s.fullName.toLowerCase().trim() === r.studentName.toLowerCase().trim())
                    );
                    const candidateSubClass = r.subClass || stu?.classSection || stu?.subClass || stu?.section || (r.classLevel ? formatDetailedClass(r.classLevel, stu?.classSection) : '') || r.classLevel || '—';
                    const rawGender = r.gender || stu?.gender || stu?.sex || '—';
                    const isFemale = String(rawGender).toLowerCase().startsWith('f') || String(rawGender).toLowerCase() === 'girl';
                    const genderText = rawGender !== '—' ? (isFemale ? 'Female' : 'Male') : '—';

                    return (
                      <tr key={r.id || r.indexNumber} style={{ borderBottom: '1px solid #334155' }}>
                        <td style={{ padding: '10px 14px', fontWeight: 900, color: '#38bdf8' }}>{r.indexNumber}</td>
                        <td style={{ padding: '10px 14px', fontWeight: 800, color: '#fff' }}>
                          <div>{r.studentName}</div>
                          {r.studentId && <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 500 }}>ID: {r.studentId}</div>}
                        </td>
                        <td style={{ padding: '10px 14px', color: '#e2e8f0', fontWeight: 700 }}>
                          <span style={{ background: '#1e293b', border: '1px solid #475569', padding: '3px 8px', borderRadius: 6, fontSize: 12 }}>
                            {candidateSubClass}
                          </span>
                        </td>
                        <td style={{ padding: '10px 14px', fontWeight: 700 }}>
                          <span style={{
                            background: genderText === 'Female' ? 'rgba(236, 72, 153, 0.15)' : (genderText === 'Male' ? 'rgba(56, 189, 248, 0.15)' : '#1e293b'),
                            color: genderText === 'Female' ? '#f472b6' : (genderText === 'Male' ? '#38bdf8' : '#94a3b8'),
                            border: `1px solid ${genderText === 'Female' ? 'rgba(236, 72, 153, 0.3)' : (genderText === 'Male' ? 'rgba(56, 189, 248, 0.3)' : '#475569')}`,
                            padding: '2px 8px', borderRadius: 6, fontSize: 11.5
                          }}>
                            {genderText}
                          </span>
                        </td>
                        <td style={{ padding: '10px 14px', color: '#cbd5e1' }}>
                          <div>{r.examType}</div>
                          <div style={{ fontSize: 11, color: '#94a3b8' }}>🏢 {r.examCenter}</div>
                        </td>
                        <td style={{ padding: '10px 14px' }}>
                          <span style={{ background: '#0284c7', color: '#fff', padding: '4px 10px', borderRadius: 12, fontSize: 11.5, fontWeight: 800, whiteSpace: 'nowrap', display: 'inline-block' }} title={(r.subjects || []).join(', ')}>
                            {(r.subjects || []).length} {(r.subjects || []).length === 1 ? 'Subject' : 'Subjects'}
                          </span>
                        </td>
                        <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                            <button
                              type="button"
                              disabled={!printable.includes(r)} onClick={() => setPrintingPass(r)}
                              style={{
                                padding: '5px 10px', background: '#166534', color: '#a7f3d0',
                                border: '1px solid #22c55e', borderRadius: 6, fontSize: 11, fontWeight: 800,
                                cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4
                              }}
                            >
                              <Printer size={12} /> Hall Pass
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`⚠️ Are you sure you want to DELETE candidate registration for ${r.studentName} (${r.indexNumber}) from examinations?\nThis will remove their candidate index number, subjects, and admit pass.`)) {
                                  Promise.resolve(cancelExamRegistration(r.id || r.indexNumber || r.studentId))
                                    .then(() => {
                                      setNotice(`Deleted ${r.studentName} (${r.indexNumber}) from examination registration.`);
                                      setTimeout(() => setNotice(''), 5000);
                                    })
                                    .catch((err) => setNotice(err?.message || 'The database did not delete this exam registration.'));
                                }
                              }}
                              style={{
                                padding: '5px 10px', background: '#991b1b', color: '#fca5a5',
                                border: '1px solid #ef4444', borderRadius: 6, fontSize: 11, fontWeight: 800,
                                cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4
                              }}
                              title="Delete candidate from exam registration"
                            >
                              <Trash2 size={12} /> Delete from Exams
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── PRINTABLE HALL PASS ADMIT CARD MODAL ── */}
      {printingPass && (
        <ViewportModal
          onClick={(e) => { if (e.target === e.currentTarget) setPrintingPass(null); }}
          style={{
            position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
            background: 'rgba(0,0,0,0.85)', zIndex: 9999, display: 'flex',
            alignItems: 'center', justifyContent: 'center', padding: 20
          }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{
            background: '#ffffff', color: '#0f172a', width: 680, maxWidth: '95vw',
            borderRadius: 14, padding: 28, boxShadow: '0 20px 50px rgba(0,0,0,0.5)',
            border: '3px solid #0284c7', position: 'relative'
          }}>
            <button
              onClick={() => setPrintingPass(null)}
              style={{ position: 'absolute', right: 16, top: 16, background: '#ef4444', color: '#fff', border: 'none', borderRadius: '50%', width: 28, height: 28, fontWeight: 900, cursor: 'pointer' }}
            >
              ✕
            </button>

            {/* School Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, borderBottom: '2px solid #0284c7', paddingBottom: 14, marginBottom: 16 }}>
              <img src="/remalj-carewell-logo.jpg" alt="Logo" style={{ height: 50, borderRadius: 6, border: '1px solid #cbd5e1' }} />
              <div>
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 900, color: '#0369a1', letterSpacing: '0.02em' }}>
                  REMALJ CAREWELL INSPIRATIONAL SCHOOL
                </h2>
                <div style={{ fontSize: 12, fontWeight: 800, color: '#0f172a', marginTop: 2 }}>
                  OFFICIAL EXAMINATION ADMIT CARD & HALL PASS
                </div>
                <div style={{ fontSize: 11, color: '#64748b' }}>
                  Academic Session {printingPass.academicYear} · {printingPass.term}
                </div>
              </div>
            </div>

            {/* Candidate Info Grid */}
            <div style={{ background: '#f8fafc', padding: 14, borderRadius: 8, border: '1px solid #e2e8f0', marginBottom: 16, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: 12 }}>
              <div>
                <div style={{ color: '#64748b', fontSize: 11 }}>CANDIDATE FULL NAME</div>
                <div style={{ fontWeight: 900, fontSize: 14, color: '#0f172a' }}>{printingPass.studentName}</div>
              </div>
              <div>
                <div style={{ color: '#64748b', fontSize: 11 }}>ALLOCATED EXAM INDEX NUMBER</div>
                <div style={{ fontWeight: 900, fontSize: 15, color: '#0284c7' }}>{printingPass.indexNumber}</div>
              </div>
              <div>
                <div style={{ color: '#64748b', fontSize: 11 }}>CLASS / LEVEL</div>
                <div style={{ fontWeight: 800, color: '#0f172a' }}>{printingPass.classLevel}</div>
              </div>
              <div>
                <div style={{ color: '#64748b', fontSize: 11 }}>EXAMINATION HALL / CENTER</div>
                <div style={{ fontWeight: 800, color: '#0f172a' }}>{printingPass.examCenter}</div>
              </div>
            </div>

            {/* Registered Subjects List */}
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 12, fontWeight: 900, color: '#0369a1', marginBottom: 6 }}>
                REGISTERED EXAMINATION SUBJECTS ({(printingPass.subjects || []).length})
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 11.5 }}>
                {(printingPass.subjects || []).map((sub, idx) => (
                  <div key={sub} style={{ background: '#f1f5f9', padding: '6px 10px', borderRadius: 4, fontWeight: 700, borderLeft: '3px solid #0284c7' }}>
                    {idx + 1}. {sub}
                  </div>
                ))}
              </div>
            </div>

            {/* Footer Authorization Stamp */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', borderTop: '1px dashed #cbd5e1', paddingTop: 14 }}>
              <div>
                <div style={{ fontSize: 10, color: '#64748b' }}>SECURITY VERIFICATION BARCODE</div>
                <div style={{ fontFamily: 'monospace', fontSize: 14, fontWeight: 900, letterSpacing: '2px', color: '#0f172a' }}>
                  *{printingPass.indexNumber}*
                </div>
              </div>

              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: '#0284c7', textDecoration: 'underline' }}>
                  Mr. Samuel Amponsah
                </div>
                <div style={{ fontSize: 9.5, color: '#64748b', fontWeight: 700 }}>Head of Academic Board Signature</div>
              </div>
            </div>

            <div style={{ marginTop: 18, display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                onClick={() => window.print()}
                style={{
                  padding: '10px 20px', background: '#0284c7', color: '#fff', border: 'none',
                  borderRadius: 8, fontWeight: 900, fontSize: 13, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: 6
                }}
              >
                <Printer size={15} /> Print Official Admit Card
              </button>
            </div>
          </div>
        </ViewportModal>
      )}

      {/* ── PRINTABLE COMPLETE EXAMINATION ROSTER (DEDICATED 1 PAGE PER STUDENT) ── */}
      {isPrintingRoster && (
        <ViewportModal
          onClick={(e) => { if (e.target === e.currentTarget) setIsPrintingRoster(false); }}
          style={{
            position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
            background: 'rgba(15, 23, 42, 0.95)', zIndex: 9999, display: 'flex',
            flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start',
            overflowY: 'auto', padding: '24px 14px'
          }}
        >
          {/* Floating Action Header Bar */}
          <div className="no-print" style={{
            position: 'sticky', top: 0, zIndex: 10000, background: '#1e293b',
            border: '1px solid #475569', borderRadius: 12, padding: '14px 24px',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            width: '100%', maxWidth: 840, marginBottom: 24, boxShadow: '0 10px 30px rgba(0,0,0,0.6)'
          }}>
            <div>
              <div style={{ fontWeight: 900, fontSize: 16, color: '#fff', display: 'flex', alignItems: 'center', gap: 10 }}>
                <Printer size={20} color="#38bdf8" /> Official Complete Examination Roster
              </div>
              <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                {filteredRoster.length} Candidates · Dedicated 1 Page Per Student with Full Subject Details
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                onClick={() => window.print()}
                style={{
                  padding: '10px 20px', background: '#0284c7', color: '#fff', border: 'none',
                  borderRadius: 8, fontWeight: 900, fontSize: 13, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: 8, boxShadow: '0 4px 14px rgba(2, 132, 199, 0.4)'
                }}
              >
                <Printer size={16} /> Print Roster ({filteredRoster.length} Pages)
              </button>
              <button
                type="button"
                onClick={() => setIsPrintingRoster(false)}
                style={{
                  padding: '10px 16px', background: '#334155', color: '#cbd5e1', border: 'none',
                  borderRadius: 8, fontWeight: 800, fontSize: 13, cursor: 'pointer'
                }}
              >
                Close Preview
              </button>
            </div>
          </div>

          {/* Printable Roster Container */}
          <div className="exam-roster-printable" style={{ width: '100%', maxWidth: 840, display: 'flex', flexDirection: 'column', gap: 28 }}>
            {filteredRoster.map((r, idx) => {
              const stu = (allStudents || []).find(s =>
                (s.id && (s.id === r.studentUuid || s.id === r.studentId)) ||
                (s.studentId && (s.studentId === r.studentId || s.studentId === r.studentUuid)) ||
                (s.fullName && r.studentName && s.fullName.toLowerCase().trim() === r.studentName.toLowerCase().trim())
              );
              const candidateSubClass = r.subClass || stu?.classSection || stu?.subClass || stu?.section || (r.classLevel ? formatDetailedClass(r.classLevel, stu?.classSection) : '') || r.classLevel || '—';
              const rawGender = r.gender || stu?.gender || stu?.sex || '—';
              const isFemale = String(rawGender).toLowerCase().startsWith('f') || String(rawGender).toLowerCase() === 'girl';
              const genderText = rawGender !== '—' ? (isFemale ? 'Female' : 'Male') : '—';

              return (
                <div
                  key={r.id || r.indexNumber || idx}
                  className="exam-roster-student-page"
                  style={{
                    background: '#ffffff',
                    color: '#0f172a',
                    borderRadius: 8,
                    padding: '30px 36px',
                    boxShadow: '0 10px 30px rgba(0,0,0,0.3)',
                    border: '2px solid #0284c7',
                    pageBreakAfter: 'always',
                    breakAfter: 'page',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    minHeight: '275mm',
                    boxSizing: 'border-box'
                  }}
                >
                  {/* Top Header & Crest */}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '2.5px solid #0284c7', paddingBottom: 14, marginBottom: 16 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>

                        <div>
                          <SchoolPrintHeader />
                          <div style={{ fontSize: 13, fontWeight: 800, color: '#0f172a', marginTop: 2, letterSpacing: '0.01em' }}>
                            OFFICIAL CANDIDATE EXAMINATION DOSSIER & INDIVIDUAL ROSTER
                          </div>
                          <div style={{ fontSize: 11, color: '#475569', marginTop: 1 }}>
                            Academic Session {r.academicYear || academicSettings?.academicYear || '2025/2026'} · {r.term || academicSettings?.academicTerm || 'Term 1'}
                          </div>
                        </div>
                      </div>

                      <div style={{ textAlign: 'right' }}>
                        <div style={{ background: '#0284c7', color: '#fff', padding: '4px 12px', borderRadius: 6, fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                          OFFICIAL CANDIDATE
                        </div>
                        <div style={{ fontSize: 10.5, color: '#64748b', marginTop: 4, fontWeight: 700 }}>
                          Candidate {idx + 1} of {filteredRoster.length}
                        </div>
                      </div>
                    </div>

                    {/* Candidate Identity Dossier Box */}
                    <div style={{ background: '#f8fafc', padding: 16, borderRadius: 8, border: '1px solid #cbd5e1', marginBottom: 18, display: 'grid', gridTemplateColumns: '1.2fr 1.1fr 100px', gap: 16 }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12 }}>
                        <div>
                          <div style={{ color: '#64748b', fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase' }}>CANDIDATE FULL NAME</div>
                          <div style={{ fontWeight: 900, fontSize: 15.5, color: '#0f172a' }}>{r.studentName}</div>
                        </div>
                        <div>
                          <div style={{ color: '#64748b', fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase' }}>ALLOCATED EXAM INDEX NUMBER</div>
                          <div style={{ fontWeight: 900, fontSize: 15, color: '#0284c7', fontFamily: 'monospace', letterSpacing: '0.5px' }}>{r.indexNumber}</div>
                        </div>
                        <div>
                          <div style={{ color: '#64748b', fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase' }}>STUDENT SYSTEM ID</div>
                          <div style={{ fontWeight: 700, fontSize: 12, color: '#334155' }}>{r.studentId || '—'}</div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12 }}>
                        <div style={{ display: 'flex', gap: 18 }}>
                          <div>
                            <div style={{ color: '#64748b', fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase' }}>CLASS LEVEL</div>
                            <div style={{ fontWeight: 800, fontSize: 13.5, color: '#0f172a' }}>{r.classLevel}</div>
                          </div>
                          <div>
                            <div style={{ color: '#64748b', fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase' }}>SUB CLASS LEVEL</div>
                            <div style={{ fontWeight: 800, fontSize: 13.5, color: '#0369a1' }}>{candidateSubClass}</div>
                          </div>
                        </div>
                        <div>
                          <div style={{ color: '#64748b', fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase' }}>GENDER</div>
                          <div style={{ fontWeight: 800, fontSize: 13, color: '#0f172a' }}>{genderText}</div>
                        </div>
                        <div>
                          <div style={{ color: '#64748b', fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase' }}>EXAM CENTER & HALL</div>
                          <div style={{ fontWeight: 700, fontSize: 12, color: '#0f172a' }}>🏢 {r.examCenter} ({r.examType})</div>
                        </div>
                      </div>

                      {/* Photo Placeholder */}
                      <div style={{ border: '2px dashed #94a3b8', borderRadius: 8, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 6, background: '#f1f5f9' }}>
                        <div style={{ fontSize: 9, fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>AFFIX PASSPORT PHOTO</div>
                        <div style={{ fontSize: 8, color: '#94a3b8', marginTop: 4 }}>35mm × 45mm</div>
                      </div>
                    </div>

                    {/* Registered Subjects Detailed Table */}
                    <div style={{ marginBottom: 18 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <div style={{ fontSize: 13, fontWeight: 900, color: '#0369a1', textTransform: 'uppercase', letterSpacing: '0.02em' }}>
                          Registered Examination Subjects ({(r.subjects || []).length} Subjects Total)
                        </div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: '#166534', background: '#dcfce7', padding: '2px 8px', borderRadius: 4 }}>
                          ✓ Confirmed Official Candidate
                        </div>
                      </div>

                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
                        <thead>
                          <tr style={{ background: '#0284c7', color: '#fff', textAlign: 'left' }}>
                            <th style={{ padding: '8px 10px', width: 32, border: '1px solid #0284c7', textAlign: 'center' }}>#</th>
                            <th style={{ padding: '8px 10px', border: '1px solid #0284c7' }}>Subject Name & Examination Paper</th>
                            <th style={{ padding: '8px 10px', width: 150, border: '1px solid #0284c7' }}>Designated Hall</th>
                            <th style={{ padding: '8px 10px', width: 140, border: '1px solid #0284c7' }}>Candidate Signature</th>
                            <th style={{ padding: '8px 10px', width: 130, border: '1px solid #0284c7' }}>Invigilator Initials</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(r.subjects || []).map((sub, sIdx) => (
                            <tr key={sub} style={{ background: sIdx % 2 === 0 ? '#ffffff' : '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                              <td style={{ padding: '7px 10px', fontWeight: 800, color: '#0369a1', border: '1px solid #e2e8f0', textAlign: 'center' }}>
                                {sIdx + 1}
                              </td>
                              <td style={{ padding: '7px 10px', fontWeight: 800, color: '#0f172a', border: '1px solid #e2e8f0' }}>
                                {sub}
                              </td>
                              <td style={{ padding: '7px 10px', color: '#475569', border: '1px solid #e2e8f0', fontSize: 11 }}>
                                {r.examCenter}
                              </td>
                              <td style={{ padding: '7px 10px', border: '1px solid #e2e8f0', color: '#cbd5e1' }}>
                                ____________________
                              </td>
                              <td style={{ padding: '7px 10px', border: '1px solid #e2e8f0', color: '#cbd5e1' }}>
                                ____________________
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Examination Regulations */}
                    <div style={{ background: '#f8fafc', padding: '10px 14px', borderRadius: 6, border: '1px dashed #cbd5e1', fontSize: 10.5, color: '#475569', marginBottom: 14 }}>
                      <strong style={{ color: '#0f172a' }}>Examination Regulations & Instructions:</strong>
                      <ol style={{ margin: '4px 0 0 16px', padding: 0 }}>
                        <li>Candidates must be seated in the examination hall at least 15 minutes prior to commencement.</li>
                        <li>No mobile phones, smart watches, or unauthorized materials are permitted inside the examination hall.</li>
                        <li>This official dossier must be presented for invigilation alongside the active student ID card.</li>
                      </ol>
                    </div>
                  </div>

                  {/* Footer & Endorsements */}
                  <div style={{ borderTop: '2px solid #0284c7', paddingTop: 12 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: 14, alignItems: 'flex-end' }}>
                      <div>
                        <div style={{ fontSize: 9.5, color: '#64748b', fontWeight: 800, textTransform: 'uppercase' }}>SECURITY VERIFICATION BARCODE</div>
                        <div style={{ fontFamily: 'monospace', fontSize: 13, fontWeight: 900, letterSpacing: '2px', color: '#0f172a', marginTop: 2 }}>
                          *{r.indexNumber}*
                        </div>
                        <div style={{ fontSize: 9, color: '#94a3b8', marginTop: 2 }}>
                          Issued by Academic Board & Examinations Secretariat
                        </div>
                      </div>

                      <div style={{ textAlign: 'center' }}>
                        <div style={{ height: 26 }}></div>
                        <div style={{ borderTop: '1px solid #0f172a', paddingTop: 4 }}>
                          <div style={{ fontSize: 11, fontWeight: 800, color: '#0369a1' }}>Candidate Signature</div>
                          <div style={{ fontSize: 9, color: '#64748b' }}>I certify my registered subjects</div>
                        </div>
                      </div>

                      <div style={{ textAlign: 'center' }}>
                        <div style={{ height: 26, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <span style={{ fontSize: 11, fontWeight: 800, color: '#0284c7', fontStyle: 'italic' }}>Mr. Samuel Amponsah</span>
                        </div>
                        <div style={{ borderTop: '1px solid #0f172a', paddingTop: 4 }}>
                          <div style={{ fontSize: 11, fontWeight: 800, color: '#0f172a' }}>Head of Academic Board</div>
                          <div style={{ fontSize: 9, color: '#64748b' }}>Controller of Examinations</div>
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, paddingTop: 6, borderTop: '1px dotted #e2e8f0', fontSize: 9.5, color: '#94a3b8' }}>
                      <span>REMALJ Carewell Inspirational School — Official Examination Roster System</span>
                      <span>Page {idx + 1} of {filteredRoster.length} · Dedicated Student Examination Dossier</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </ViewportModal>
      )}
    </div>
  );
}
