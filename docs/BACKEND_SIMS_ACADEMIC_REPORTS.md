# SIMS academic assessment and terminal report handoff

## Release status

The backend handoff describes migration `e8c2d3e4f5a6` after `d7b1c2d3e4f5`. Confirm it and the authenticated session, enrolment, report and artifact endpoints on isolated staging. The frontend checkout does not contain those migrations. No production changes or historical backfills were made here.

**Report decisions** default to disabled in production. Keep `VITE_TERMINAL_REPORT_DECISIONS=false` in production and hosting overrides until isolated acceptance against the backend is complete. Mock browser results alone are insufficient. Approval and issuing a report to families remain separate actions. Verify the deployed API and canonical account roles before issuing real reports.

The Head Admin bell reads pending exam scores from the same records as the approval board. It refreshes on focus, when opened and at the portal’s 30-second interval. Read and cleared alerts are session-local. Opening a score alert navigates to Transcripts & Results without approving it.

Paths below are relative to the configured API base. Authenticate every request and enforce school, staff role, learner, teacher assignment and period access on the server. Never trust a role, name, total, assignment or approval supplied by the browser

## 1. Repair enrolment and score persistence

1. Check GET `/students` and GET `/exams/registrations` for the affected period. Return a stable learner UUID, display code, canonical class, subclass, year, term, registration status and registered subject names. Teacher registration reads require academic_year and term plus a verified historical form assignment. The registration list must include the full authorized set used by the teacher. Include `student_id`, `class_level`, `sub_class`, `academic_year`, `term`, `subjects` and `status`.
2. Reconcile the historical enrolment for that learner, school, year and term against the signed register. Resolve class aliases such as KG 2 and Kindergarten 2, and expand B to Kindergarten 2B only in the matching class. Do not infer A from a blank field, copy current placement to previous years or automatically overwrite conflicting records. Provide an audited administrator repair for missing or duplicate verified enrolments. Recheck registration and assignment after repair.
3. POST `/sims/score-sheets/entry` receives `entry_key`, `academic_year`, `term`, `class_level`, `sub_class`, `subject`, `score_format: "raw"`, `submit_kind` and `scores[]`. Each score has `student_id` (UUID), optional `student_code` (display identifier), `arrival_test`, `class_test_1`, `class_test_2`, `class_test_3`, `class_score` (raw percentage), `exam_score` (raw or null) and `teacher_note`. The named tests are arrival, first end-of-month, mid-term and second end-of-month respectively.
4. Upsert transactionally by school, learner, subject, year and term. Revalidate verified placement, active subject registration and teacher permission. Save class work with `submit_kind=class`, status `Class Score Recorded` and a null exam until supplied. Preserve an existing exam on class edits but keep Class Score Recorded until explicit exam resubmission. Check saved StaffTeachingAssignment. Do not resolve multiple active exam registrations by picking the first one. On `submit_kind=exam` require all marks, set `Pending Approval`, clear the active decline flag after a corrected submission and retain decision history. Reject attempts to edit the same approved or published result without authorized correction. Other subjects or terms must remain editable.
5. Return `{"entry": {...}}` with the saved learner score's own `id`, identity fields, raw marks, `has_class_score`, `has_exam_score`, status, `entry_key`, version and computed fields. A sheet envelope ID cannot substitute for a score ID. GET `/sims/score-sheets` and its detail route must read back the same values. POST `/sims/test-results/{id}/publish` must only approve a pending, complete, eligible score. Publishing a score does not release a report.
6. Return 403 for unauthorized requests, 409 for conflicts and 422 for invalid marks. Supply a useful `detail.message` and stable error code for missing enrolment, subclass mismatch or a locked score. Never use the published-score error for an enrolment issue.

## 2. Calculation and grading

Use decimal arithmetic. Each raw mark is 0–100 inclusive. Zero is valid. Null is missing. For the requested 50/50 configuration, continuous assessment is the sum of four tests divided by 8, and the examination contribution is the raw exam divided by 2. Round components to two decimal places, then add them. Four 80s and an 84 give 40 + 42 = 82. Do not apply weighting twice. Confirm the saved school weights. Preserve existing 40/60 settings unless the school authorizes a change. Freeze the approved letter at score approval and leave missing historical letters blank.

GET and PUT `/academic/settings` must persist `gradingBands[]` including `min`, `max`, numeric `grade` (1–9), `remarks` and optional `letter`. Support all nine approved letters or all blank. The school must supply its approved equivalents. Retain the effective scale on historical records. Return `grade`, `letter_grade` and `remarks` on score records and `remark` on terminal rows. Use the highest qualifying minimum for fractional marks.

Subject reports reuse GET `/students`, `/results` and `/sims/score-sheets` for each class and optional section. Respect academic year, term, class, subclass and subject filters. Return complete pages with stable IDs and accurate counts. Supply `class_score_converted`, `raw_exam_score`, `exam_score_converted`, `total_score`, raw tests, instructor, grade, status and revision. Use the same entry key across result and sheet sources. Approved rows must not carry a contradictory publication flag. For each subject the frontend counts approved scored learners including zero, excludes missing totals and computes maximum = count × 100. Example scores 82 and 0 yield 82/200, 41.00%, highest 82 and lowest 0. No additional aggregation endpoint is needed.

## 3. Report review and issuance API

The existing GET `/academic/assessment-reports` and approved-score fallback populate the teacher and admin report viewers. The full report workflow acts on one learner at a time. Provide a stable report ID and integer revision for each complete report. Materialize drafts when approved scores become available. Preview materializes or refreshes a draft without releasing it. Creche uses its separate qualitative report service.

| Method and path | Who | Behavior |
|---|---|---|
| GET `/academic/terminal-reports/preview` | Assigned class teacher or authorized reviewer | Load current full report, status and version |
| POST `/academic/terminal-reports/{id}/submit` | Assigned class teacher | draft or returned → submitted |
| POST `/academic/terminal-reports/{id}/return` | Reviewer | submitted → returned, require reason |
| POST `/academic/terminal-reports/{id}/approve` | Reviewer | submitted → approved |
| POST `/academic/terminal-reports/{id}/issue` | Authorized issuer | approved → issued, return issuance_id |

Admin and SIMS Admin review and issue. Headmaster Pre-Auditor reviews only. The UI reads canonical_role or canonicalRole before role. Verify that the authenticated session exposes the canonical role alongside portal aliases such as head_admin. A generic portal alias alone does not establish issuance rights. Director, Super Admin and Sub Admin receive no workflow permission by inference. Require fresh server-side authorization on every request.

GET `/academic/terminal-reports/{id}/artifact` returns the stored application/pdf after issuance. Check staff scope or learner/family ownership. The existing family terminal PDF service must also return only the issued snapshot. Uploaded report-request files are independent. Do not overwrite issued records. Use a separately authorized correction process.

GET query fields are `student_id`, `academic_year`, `term`, `class_level` and `sub_class` (empty string for no section). Each POST sends the same fields as JSON plus `expected_version` and a nonempty `reason` for return. Resolve the ID and verify that every identity field matches the saved report. Example approval body follows.

```json
{
  "student_id": "11111111-1111-4111-8111-111111111111",
  "academic_year": "2026/2027", "term": "Term 1",
  "class_level": "Nursery 1", "sub_class": "Nursery 1A",
  "expected_version": 2
}
```

Return the full report directly or under `data` for every successful request. Echo canonical identity fields exactly. Use lowercase statuses, JSON numbers for scores and one unique row per subject. The following example uses an illustrative letter only.

```json
{
  "id": "report-001", "version": 3, "status": "approved",
  "student_id": "11111111-1111-4111-8111-111111111111",
  "academic_year": "2026/2027", "term": "Term 1",
  "class_level": "Nursery 1", "sub_class": "Nursery 1A",
  "rows": [
    {"subject": "Numeracy", "class_score": 40, "exam_score": 42,
     "total": 82, "grade": "1", "letter_grade": "A", "remark": "Highly Proficient"}
  ],
  "teacher_comment": "Works steadily.", "head_comment": "Keep it up.",
  "reason": null, "issuance_id": null
}
```

- Keep remark storage compatible with GET `/academic/report-setup`, PUT `/academic/terminal-report-remarks/{student_id}` and POST `/academic/terminal-report-remarks/{remark_id}/approve`. Support teacher and head remarks, expected versions and approval history. Include approved remarks in the final snapshot.
- Increment version on decisions and relevant score or remark changes. Return 409 on stale review. Refresh marks, registrations, cohort statistics and current remarks under the shared transaction lock. Persist a reset to draft for changed unissued content before returning a stale-version conflict. Require all registered subjects complete and approved before submission. Require both current remarks approved for approval and issuance, even if an older comment is visible. Enforce this on the server even when a caller bypasses the UI.
- On issue, store the immutable final snapshot and printable artifact, a unique issuance reference, actor and time. Confirm family access through the existing authorized published-report service. Protect against duplicate releases and cross-family downloads. Keep an audit trail of decisions and returned reasons. Respond with `status: "issued"` and a nonempty `issuance_id` only after successful release. A browser PDF preview is separate from issuance.

## 4. Staging acceptance

Run backend tests/test_terminal_workflow.py and scripts/verify_postgres_terminal_workflow.py only against the disposable localhost release database. Verify concurrent issuance, RLS, immutable PDF bytes and audit records. Use synthetic learners and test family accounts. Record request IDs and response statuses. Verify persistence with fresh sessions.

- Save four 80s, reload, enter 84, verify 82 and submit. Repeat with zero, missing marks and a declined score. Verify another period remains editable.
- Test last term's class after promotion, a section B learner, missing and ambiguous enrolments, a cancelled subject and unauthorized teachers. Confirm a repaired register permits retry.
- Check the two subject report modes, selected classes and learners, PDF output, grade boundaries and letter equivalents after reloading settings.
- Open Teacher Portal → Terminal Report Cards → Preview → Preview full report. Submit. Open the admin class or individual terminal preview with all subjects. Return with a reason, correct, resubmit, approve teacher and head remarks, refresh the report, approve and issue.
- Verify stale versions, duplicate issuance, unauthorized approval and changed marks are rejected. Sign in as the correct family to verify the final artifact, then verify another family cannot access it.

Local coverage includes `npm test` and browser fixtures in `tests/terminal-report-approval-integration.mjs`, `tests/terminal-report-remarks-integration.mjs`, `tests/grades-scores-integration.mjs` and `tests/assessment-report-dropdowns-integration.mjs`. These do not establish live backend readiness.
