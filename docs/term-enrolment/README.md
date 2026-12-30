# RCIS backend handoff for automatic term enrolment

## Findings and release status

The read-only production audit on 30 December 2026 found 38 distinct active learners with valid exam registrations in 2026/2027 Term 1. Eight had linked enrolments and 30 were missing. All 30 passed the catalogue and placement checks in [audit.sql](audit.sql). The subsequent live repair created 30 verified enrolments and filled 29 blank exam sections from matched placements. All 38 candidates then had linked enrolments. Do not rerun the original batch. The database repair used the original exam registrar IDs as provenance in required registrar and audit actor fields. The audit reason identifies the automated executor. These IDs do not establish who performed the repair. For future batches use a dedicated authorised maintenance actor and store the source registrar separately.

Verify teacher access independently. Check active period form assignments, staff teaching allocations and active subject catalogue matches against the authorised timetable. For future repairs also reconcile blank exam sections with verified placements within the transaction. Stop on conflicting placements. The sample helper below only repairs term links. This query covers exam candidates only. Audit other active learners separately against approved admissions and placement records.

The frontend now sends the selected year, term, level and section. Until the atomic response below is available, it reads GET /api/v1/sims/semester-registration with student_id (UUID), academic_year and term, posts a missing row to that route, then reads again. It rejects conflicts, cancellations, explicit verification failures and failed reads. Older responses omit verification fields, so a matching active row alone does not prove teacher access. A browser interruption can still leave a partial save. The legacy route also restricts Accounts. Deploy the atomic change to cover every permitted onboarding role without granting general academic permissions.

## Permanent API change

1. Share one internal service between students.py (POST /students and /students/onboard), admissions.py (application enrolment, status changes and any automatic conversion), and import workers. Use the authenticated actor and school. Resolve the explicit year and term together, defaulting to Academic Settings only when omitted. Validate the active class and its active child section. Never guess section A. Persist the canonical placement, including the student's UUID.
2. In the same transaction as student creation, account and billing work, lock the student, then load ClassRegistration by school, student UUID, academic_year and term. Keep the existing unique index uq_student_registration_period. Accept an identical verified active row idempotently. Reject conflicting, cancelled or ambiguous placements with 409 and a review instruction. Do not create historical placements from routine profile edits. Serialize concurrent requests and reconcile unique conflicts by reading the winning row.
3. For a missing enrolment, build ClassRegistration and reuse app.services.terminal_report_setup.link_registration before flushing. Extract the shared logic from sims.register_students_for_term without its internal commit. Verify school_id, period_id, class_catalog_id, subclass_catalog_id and report_scope_verified before returning success. Validate all catalogue links against the same school. link_registration currently checks actor roles. For authorised Accounts admissions implement an explicit, narrowly scoped server policy for validated onboarding or return a clear approval requirement. Never impersonate a Head Admin or accept a client verification flag.
4. Roll back the entire onboarding transaction on failure. Record the placement and actor in the audit trail. Preserve idempotency and return the same student and enrolment on retry. For an existing student whose onboarding previously succeeded, provide an authorised reconciliation path that creates only the missing link. Never duplicate an invoice, student or login.
5. Preserve the current student response and add a top-level term_enrolment object. Return the same fields from academic_v3.registration_data for scoped semester reads. Illustrative IDs follow.

```json
{
  "student": {"id":"11111111-1111-4111-8111-111111111111"},
  "term_enrolment": {
    "id":"22222222-2222-4222-8222-222222222222",
    "student_id":"11111111-1111-4111-8111-111111111111",
    "academic_year":"2026/2027","term":"Term 1",
    "class_level":"Basic 1","class_section":"Basic 1A","status":"Active",
    "period_id":"period-id","class_catalog_id":"class-id",
    "subclass_catalog_id":"section-id","report_scope_verified":true
  }
}
```

6. In both single and bulk exam registration, require the matching active verified placement before accepting subjects. Use its canonical class and section. Return actionable errors for missing enrolment, conflicting placements or missing teaching assignments. Keep the existing teacher filters on GET /exams/registrations. Never expand teacher access to compensate for missing records.

## Future reconciliation procedure

Run the [audit](audit.sql) again first. Copy it and [repair.py](repair.py) together into the backend maintenance package. The helper is supplied for backend review and staging tests. It has been syntax checked only. Use a recent backup and rehearse on an isolated copy. Check any financial or academic period locks and school policy before applying. The helper targets the specified current period only.

1. Verify that the approved year and term remain current. Review the eligible UUIDs and placements privately by replacing the final aggregate SELECT in a copy of the audit with `SELECT * FROM review WHERE school_id = 1 AND finding = 'missing_ready'`. Confirm against authorised class registers. Do not export learner details to logs.
2. Use the backend's authenticated Head Admin maintenance task. Load the actor from the database inside each transaction and enforce existing access checks. Run the helper without approved_digest. Review the count and digest. Do not pass the newly generated digest straight into a write.
3. In a separate approved transaction use the reviewed digest. Use serializable isolation or a maintenance window with concurrent placement edits paused. The helper locks students in UUID order and rechecks the cohort. Any exception must abort the transaction. An example using the backend async session factory follows.

```python
async with session_factory.begin() as db:
    actor = await load_authenticated_head_admin(db)
    preview = await repair(db, actor)  # dry run

# Separate operation after review, using the saved digest from that review.
async with session_factory.begin() as db:
    actor = await load_authenticated_head_admin(db)
    result = await repair(db, actor, approved_digest=reviewed_digest)
```

4. The helper inserts missing ClassRegistration rows only, links them through the backend service and writes an audit event per insert. It leaves existing enrolments, exams, subjects, grades, users and billing untouched. Resolve any missing_review or existing_review cases individually. Never blanket-update verification flags or overwrite section assignments.
5. Repeat the audit and dry run. If the cohort is unchanged, expect 38 linked, zero missing and zero additional inserts. Compare pre/post subject lists, scores and invoice counts. Verify authorised class and subject teachers can reload Score Entry and see only the permitted subjects. Check active FormClassAssignment for the same period and section, or StaffTeachingAssignment for the class and subjects if a verified learner remains hidden. Confirm unrelated teachers cannot see the learner. Reconcile unexpected changes via audited corrections, not mass deletion.

## Staging tests before release

Exercise direct onboarding, linked applications, Accounts, bulk import, same-name learners, duplicate submissions, network loss and retry. Test a forced link failure, inactive or mismatched sections, cancelled enrolment, stale periods and concurrent requests. Confirm one learner, one enrolment per period, no duplicate charges and no success on rollback. In a separate teacher session register subjects, refresh, save scores and submit for approval. Verify the admin queue and period isolation.
