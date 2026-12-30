# Exam registration and teacher score entry

## Why a saved registration can be missing

The individual and bulk API handlers save exam records. Teacher reads also require verified period enrolment and an eligible teaching assignment. A successful registration alone does not establish either. The frontend now sends class_section for individual and single-section registrations and verifies visibility by reading the roster again. A mixed-section bulk request has only one class_section field, so the client leaves it out when sections differ.

## Existing records

1. Check the same school, student UUID, academic year and term in the administrator and teacher responses to GET /api/v1/exams/registrations. Compare counts and subject visibility using authorized sessions. Start with Kindergarten 2A, 2026/2027, Term 1. Keep names, IDs and tokens out of diagnostic logs.
2. If the administrator sees a row and the teacher does not, check ClassRegistration for the period. Verify the signed register, active or enrolled status, school, class and subclass catalogue IDs, period ID and report_scope_verified. Resolve conflicting records before changing anything. Use the existing audited PUT /api/v1/academic/report-setup/enrollments/{student_id} with the expected registration ID for existing rows. Never infer historical verification from present placement.
3. Check that a form teacher has an active FormClassAssignment for the period and matching class and section. The existing setup route is PUT /api/v1/academic/report-setup/form-assignments/{user_id}. For subject teachers check the active staff-to-user link and StaffTeachingAssignment for the class and each subject. A main class on the user profile alone does not grant this access.
4. Compare the saved exam class_section with the verified enrolment. Audit older blank sections and reconcile them against verified records with the backend team. Preserve marks, approvals and history. Do not create duplicate exam registrations.
5. If both sessions see no row, check the original registration response, period, school and transaction before retrying. If both see the subjects, check active catalogue names, teaching allocations and frontend build.

## Backend improvement and acceptance

In app/api/v1/endpoints/exams.py and registration_admin.py, resolve each candidate's section from verified period enrolment when missing, including mixed-section bulk requests. Reject conflicts with a specific message. Distinguish saved registrations awaiting verification from registrations ready for score entry. Keep teacher visibility checks and score-write checks intact.

Use synthetic accounts for two sections and both teacher designations. Verify individual and mixed-section registration, authorized subject lists, denial of unrelated sections and subjects, save, submission, notification and approval. Include an unverified enrolment followed by audited correction and a fresh teacher read without another registration.
