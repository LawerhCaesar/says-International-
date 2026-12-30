# Student receipts and payroll corrections

For **Accounts → Receive Payments** reference reuse alone, use the [focused handoff](RECEIVE-PAYMENTS.md). The combined patch below includes the same code. Choose one bundle.

## Release order

The frontend checkout does not contain the running API. Apply these changes in a test checkout of LawerhCaesar/rcis-backend before deploying the portal. The patch was checked for application and Python syntax against the retrieved files. Database and API acceptance remain outstanding.

1. Run `git apply --check /path/to/receipts.patch` and then `git apply /path/to/receipts.patch` at the backend root.
2. Incorporate `001_receipt_metadata.sql` in the PostgreSQL migration chain. Use the migration runner's own transaction if applicable. Inspect existing triggers and indexes. The script deliberately stops for a separately managed unique reference index. Preserve all payment IDs, receipt numbers, reversal links, allocation constraints and idempotency records. Review any existing backfill or startup code that could recreate uniqueness.
3. Deploy the API after migration. Run the checks below on synthetic data, then deploy the portal. Keep the payment allocation flag under the existing release process.
4. If rollback is required, pause writes and retain all correction columns and audit rows. Restoring reference uniqueness after reuse may fail. Never rename or delete payment records to force rollback.

## Payment and correction contract

The existing fee POST keeps the external transactionRef and a separate Idempotency-Key. Each new payment gets a database UUID. The journal uses FEE- plus the UUID hex, with fee_payment_id as the link. Reconcile by payment ID or request key. Never match new payments by external reference. Review downstream reconciliation, reversal and export consumers before release. Original historical links and legacy matching use the original reference.

GET /api/v1/finance/students/{studentId}/ledger must include payment_id, receipt_number, receipt_status, receipt_version, transaction_ref and payer_name. Only issued, versioned receipts are editable. Head Admin uses Student Receipts. Accounts uses Receive Payments → Payment History. Reprints show the current revision.

PATCH /api/v1/finance/payments/{payment_id}/receipt uses the existing bearer session and an Idempotency-Key. Example JSON follows.

```json
{"version":0,"payer_name":"Sample payer","transaction_ref":"cash","reason":"Correct payer spelling"}
```

Return HTTP 200 with payment_id, receipt_version incremented by one, payer_name and transaction_ref. The server locks the payment and checks role, learner access, invoice, period, reversal and version. Audit the reason, actor and before/after values in the same transaction. Only receipt display fields change. Preserve original payment, ledger and immutable retry responses. Use the established reversal process for financial errors.

## Synthetic acceptance

- Save two payments with the same reference and distinct keys, including equal amounts on the same invoice. Verify two IDs, receipts and balanced postings. Replay one key and confirm no extra posting. Verify insufficient balance still fails.
- Correct one receipt in each permitted role. Verify the other receipt, original payment and balances stay unchanged. Check history, print, PDF, revision and audit. Verify rollback on audit failure. Test closed periods, reversed receipts, concurrent stale edits, extra fields, unauthorised roles and lost responses.
- Confirm the photographed pending request through the existing by-idempotency-key lookup. Recover a committed payment without another POST. A missing response alone cannot establish that a payment failed.
- Payroll uses existing return, profile, prepare, submit and approval endpoints. Head Admin returns a submitted run with a reason. Accounts or Head Admin edits salary, allowances or deductions. The portal verifies the saved profile and requests a rebuild with the refreshed version when all eligible profiles exist. Verify recalculated statutory amounts and net pay, updated future recurring terms until the next effective change, and stale future drafts. Other submitted months require separate returns. Never alter approved or paid snapshots. If rebuilding fails, check history and rebuild from Prepare & review without repeating the profile write.
