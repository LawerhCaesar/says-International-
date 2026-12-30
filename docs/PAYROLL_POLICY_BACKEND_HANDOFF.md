# Head Admin payroll policy setup

## Release decision

The frontend uses the policy installation route already present in the RCIS backend source. Verify the deployed revision, Finance records and permissions in staging before enabling payroll. No production policy, payment, employee verification or migration was performed as part of this change.

A management period can load successfully without an effective policy. The backend calls `configured(st)` before salary writes and rejects missing or disabled policies with HTTP 409. A salary profile cannot resolve that prerequisite.

## First installation

1. Finance confirms the effective month, the approval arrangement, the approved PAYE schedule and its evidence reference. Ensure the accounting period is open for the entire month. Agree whether the preparer or submitter may approve. The form requires an explicit choice.
2. Provide active expense and liability accounts for salaries, salary payable and PAYE. Verify active asset payment sources for bank, mobile money and cash. Verify both employee and employer SSNIT settings are active, approved, linked to liability accounts and effective from the first through the last day of the month.
3. Verify active payee providers, statutory identifiers, employment dates and supporting evidence for each eligible employee. Do not infer verification from an account name. The policy operation updates dates and payee links on selected staff records.
4. In **Head Admin → Payroll Management → Policy setup**, choose the effective month and year, enter the complete approved rules, select the Finance records, review employee verifications and confirm. The form creates an enabled policy version. The final PAYE band is unbounded. No real rates or account identifiers are hardcoded.
5. Salary setup can proceed after policy installation. Draft preparation requires every eligible employee to be verified against the installed policy ID. If staff were omitted, the current contract requires another complete installation with all required verifications. Rebuild stale drafts. Do not alter approved runs.
6. Confirm a salary save against a fresh period read and History. Test preparation, submission, approval and disbursement with synthetic records only before authorizing live use.

## Existing integration

All paths below use the same-origin `/api/v1` bearer proxy. Use a complete, verified Head Admin session. The frontend restricts installation to `head_admin`. The server must enforce equivalent authorization and school isolation for every request.

| Request | Required behavior |
| --- | --- |
| GET /payroll/periods/{YYYY-MM} | Return complete staff, version, run and history. Only an open month or a draft or returned run permits installation. |
| GET /finance/accounting/accounts | Return items with id, status, code, name and type. Include is_payment_source for asset filtering. |
| GET /finance/accounting/tax-settings | Return items with id, name, category, status, rate, reference, effective_from and effective_to. Use SSNIT_EMPLOYEE and SSNIT_EMPLOYER. |
| GET /finance/service-providers | Return a list with id, name and is_active. Limit this to the authorized school. |
| PUT /payroll/policies/{YYYY-MM} | Install the complete reviewed policy, validate employee links and write the audit event atomically. |
| POST /payroll/periods/{YYYY-MM}/profile | Save salary terms using the latest period version. Require a reason. The first setup supplies “Initial salary setup” when the entry is blank. |

The PUT includes `Idempotency-Key`, `version`, nullable `run_id`, `enabled: true`, `require_separate_approver`, `reason`, `evidence_reference`, `rules` and `staff_verifications`. The same actor, endpoint and identical body produce the same retry key. Never automatically replay a write. Reject stale versions, conflicting run IDs and locked periods.

Rules use Africa/Accra, full-month eligibility for overlapping verified employment, basic salary for SSNIT, gross less employee SSNIT for PAYE, half-up rounding per component to pesewas, acknowledgement for zero net and verified paid voucher reclassification. PAYE widths are integer pesewas with a final null width. Rates are percentages. Deduction mappings use liability accounts for voluntary deductions and asset accounts for loans or advances. Loan and advance balances require separate reconciliation.

The receipt must contain `action: "policy"`, the requested `period`, a nonempty changed `version` and a nonempty `policy_id`. The portal then reloads Salary setup. Generic success responses do not confirm installation.

## Backend follow-up

- **Validate access and school scope.** Check the Head Admin can read all three Finance lists. Confirm each account, rate and provider belongs to the active school before installation. Check the admin role mapping against the backend HEADS set. Deny other roles at the policy endpoint.
- **Return actionable failures.** Preserve safe HTTP detail messages. The current policy schema may return field errors, while the salary action handler can collapse validation failures to “Invalid payroll input fields”. Return field paths and safe messages. Exclude input values, destinations, identifiers, credentials, SQL and stack traces. Keep 401 for expiry, 403 for permission, 409 for conflicts and 422 for invalid inputs. A 409 triggers a new read without resubmission.
- **Expose the current policy safely.** The current period response omits effective rules. Add a Head Admin read endpoint or a protected period extension with the current version, effective month, enablement, approved mappings and verification coverage. Include a minimal staff verification status. This would allow prefilled revisions and avoid repeating all staff checks for an unrelated change. The current form always submits a full replacement.
- **Expose payment-source eligibility.** The current accounting list lacks a definitive payment-source flag. Until supplied, active asset accounts are candidates and the server must reject ineligible mappings.
- **Test rollback and retries.** Reject an invalid account, inactive provider, expired rate, duplicate employee or stale version. Verify no partial policy or employee changes. Confirm an identical retry yields one committed policy and one audit record. Verify a missing policy returns the original reason and that an accountant cannot install it even by direct API call.

## Verification references

Frontend files include `src/components/Payroll/PayrollPolicy.jsx`, `src/components/Payroll/Payroll.jsx` and `src/services/payroll.js`. Backend references include `app/api/v1/endpoints/payroll.py`, `app/schemas/payroll.py` and `app/services/payroll.py`.

Run `npm test`, `npm run build`, `node tests/payroll-policy-integration.mjs` and `node tests/payroll-integration.mjs`. The browser suites use a local Vite server on PAYROLL_TEST_PORT and intercept API calls. They verify frontend behavior only. Repeat with an isolated real backend and synthetic data before live activation.
