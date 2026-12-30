import {useEffect, useState} from 'react';
import {api, getAuthUser} from '../../services/api';
import {catalogNames} from '../../lib/catalogNames';
import {examCandidates, examError} from '../../lib/examAllocation';

export function useExamCatalogue(active) {
  const [attempt,retry]=useState(0);
  const [result,setResult]=useState(null);
  const key=active ? JSON.stringify([getAuthUser()?.id,attempt]) : '';
  useEffect(()=>{
    if (!key) return;
    let current=true;
    Promise.all([api.getClassTeacherCatalog(),...['subjects','years','terms'].map(k=>api.getCatalog(k))])
      .then(([classes,...raw])=>{
        const [subjects,years,terms]=raw.map(catalogNames);
        if (![classes,subjects,years,terms].every(list=>list.length)) throw new Error('Check active classes, subjects, years and terms in Academic Settings.');
        if(current)setResult({key,classes,subjects,years,terms});
      }).catch(error=>{if(current)setResult({key,error:examError(error)});});
    return ()=>{current=false;};
  },[key]);
  return {...(result?.key===key?result:{}),reload:()=>retry(n=>n+1)};
}

export function useBulkRegister(active,academic_year,term,class_level,section,allowed) {
  const [attempt,setAttempt]=useState(0);
  const [result,setResult]=useState(null);
  const key=active?JSON.stringify([getAuthUser()?.id,academic_year,term,class_level,section,allowed,attempt]):'';
  useEffect(()=>{
    if (!key) return;
    let current=true;
    async function load() {
      if (!academic_year || !term || !class_level) throw new Error('Choose a class, year and term.');
      const sections=section==='All'?allowed:allowed.filter(name=>name===section);
      if (!sections.length) throw new Error('Choose an active, assigned class section.');
      const rows=[];
      for (const sub_class of sections) {
        if (!current) return;
        const scope={academic_year,term,class_level,sub_class};
        const [review,exams]=await Promise.all([api.getEnrolmentReview(scope),api.getExamRegistrations(scope)]);
        rows.push(...examCandidates(review,exams,scope));
      }
      if (new Set(rows.map(r=>r.studentUuid)).size!==rows.length)
        throw new Error('A learner appears in multiple sections. Review enrolments first.');
      if (current) setResult({key,rows});
    }
    load().catch(error=>{if(current)setResult({key,error:examError(error)});});
    return ()=>{current=false;};
  },[key]);
  const data=result?.key===key?result:null;
  return {key,loading:active&&!data,rows:data?.rows||[],error:data?.error,reload:()=>setAttempt(n=>n+1)};
}
