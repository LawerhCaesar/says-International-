# Sub Admin billing class

## Backend dependency

The frontend reads the active Sub Admin directory and class catalogue. It sends only `{"main_class":"Basic 1A"}` to `PUT /api/v1/users/{user_id}` and verifies the result with a fresh GET. The current handler in `app/api/v1/endpoints/users.py` clears main_class for non-teaching roles. Invoice scope in `app/services/invoice_edit_scope.py` requires this same field. The UI refuses to acknowledge an unpersisted assignment.

## Required change

* In the user update transaction, branch on SUB_ADMIN before the non-teaching reset. Require Head Admin authority, an active target in the same school and one unambiguous active class or section in that school. Resolve the canonical name using the same lookup as invoice authorization. Reject ambiguous or archived names. Preserve the current grant on unrelated updates and clear it when leaving the role. Never convert a billing allocation into a teacher assignment.
* Record the actor, target and previous and new class in the audit trail. Invalidate the target’s cached profile after commit. Expose main_class on the directory, individual user, and /users/me responses. On GET /users/{user_id}, include billing_class_supported=true inside the user object once replacement is safe. The UI protects existing allocations from the older reset behaviour.
* Continue checking the saved grant server-side for every individual or batch invoice. Ensure Sub Admin template changes cannot modify unrelated classes through a full snapshot. The UI is not an authorization boundary.

## Acceptance checks

Use synthetic accounts. Assign Basic 1A, reload, and verify a fresh session can bill 1A and cannot bill 1B. Replace the grant with Basic 1 and verify both sections. Reject self-allocation by a Sub Admin and cross-school access. Saving rates must increment the fee-template version without creating invoices. Reject stale versions with 409. No production data repair is required by the frontend.
