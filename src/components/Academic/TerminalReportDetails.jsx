import React from 'react';
import { api } from '../../services/api';
import { attendanceRows } from '../../lib/attendanceRecords';
import { reportAttendanceText, withReportAttendance } from '../../lib/reportAttendance';
import { terminalReportScope } from '../../lib/terminalReportRecords';
import { displayGrade } from '../../lib/schoolGrading';
import './TerminalReportDetails.css';

export async function loadReportAttendance(reports, students, scope) {
  if (reports.every(report => reportAttendanceText(report) !== '—')) return reports;
  const { class_level, academic_year, term, sub_class } = terminalReportScope(scope);
  const history = await api.getAttendanceLogs({ class_level, academic_year, term, ...(sub_class ? { sub_class } : {}) });
  return withReportAttendance(reports, attendanceRows(history), students, scope);
}

export function overallGrade(summary) {
  const grade = displayGrade(summary.grade, summary.average_score, summary.letter_grade);
  return [grade, summary.grade_remark].filter(Boolean).join(' – ');
}

export function SubjectPerformance({ rows }) {
  const scored = rows.filter(({total}) => total != null && String(total).trim() && Number(total) >= 0 && Number(total) <= 100);
  if (!scored.length) return null;
  return <div className="class-report-chart" role="group" aria-label="Subject performance out of 100">
    {scored.map((row,i) => <div className="class-report-bar" key={i}>
      <span>{row.subject}</span>
      <svg aria-hidden="true" width="100%" height="10" viewBox="0 0 100 10" preserveAspectRatio="none">
        <rect width="100" height="10" fill="#f1f5f9" />
        <rect width={Number(row.total)} height="10" fill="#245b83" />
      </svg>
      <b>{row.total}</b>
    </div>)}
  </div>;
}
