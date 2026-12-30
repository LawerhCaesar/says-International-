# Accounts → Receive Payments

## Release scope

Use [reuse-only.patch](reuse-only.patch) and [reuse-only.sql](reuse-only.sql) together for this release in LawerhCaesar/rcis-backend. The separate receipts.patch bundle overlaps with this change and includes editing. Do not apply both bundles. This change leaves payroll and receipt editing alone.

The fee payment API checks the external reference before posting. PostgreSQL also enforces fee_payments_transaction_ref_key. Both checks must go. Changing only the browser or only the database leaves the rejection in place.

## Deployment

1. Start from the backend checkout. Run the following against the downloaded handoff folder with HANDOFF set to its absolute path.

   ```sh
   git apply --check "$HANDOFF/reuse-only.patch"
   git apply "$HANDOFF/reuse-only.patch"
   python3 -m compileall -q app
   ```

2. Register reuse-only.sql in the normal PostgreSQL migration chain. Use only one transaction wrapper. Confirm the target schema and backup. Check for startup migrations recreating uniqueness. The script removes the single-column unique constraint on fee_payments.transaction_ref, retains a nonunique lookup index and stops on an independent unique index. Preserve primary keys, receipt numbers, reversal IDs and retry keys.
3. Rehearse on an isolated database. Pause fee writes during the production switch. Apply the migration and release all API instances together. Keep existing allocation and permission controls. Run the acceptance checks before resuming writes. Release the Accounts client with its existing allocation flag.
4. If rollback is necessary, pause fee writes. After references have been reused, keep the compatible journal reader and nonunique column. Roll forward with a corrected API. Reinstating the old unique constraint or the old reversal reader can break valid payments. Preserve the original references and all financial records.

## API and posting rules

POST /api/v1/finance/fees/{feeId}/pay keeps transactionRef as the external reference. Each intentional payment receives a new Idempotency-Key and a server-generated payment.id UUID. Keep the returned receipt_number, payment.allocations and updatedFee. The journal groups by FEE- plus uppercase payment UUID hex. Student ledger and journal links use payment_id and fee_payment_id respectively. Keep the original external reference available for display. Legacy linked journals can still use the previous external reference. Never group payments across IDs by that reference.

If a response is lost, use GET /api/v1/finance/fees/{feeId}/payments/by-idempotency-key with the original key. Reconcile before another submission. Preserve invoice locks, open-period validation, role checks, allocation totals, overpayment prevention and immutable retry responses. Never append random text to a payer's external reference.

## Acceptance in staging

- Post two separate GHS 25 payments on a GHS 100 invoice with the same payer, date, account and reference using different keys. Expect two UUIDs, two receipt numbers, two balanced journals and GHS 50 remaining. Repeat across students. Verify history and reprints resolve by payment ID.
- Replay the first request with its original key. Verify no additional credit. Confirm a conflicting payload with that key is rejected. Simulate lost response recovery and concurrent attempts exceeding the balance.
- Reverse just one payment. Verify the other payment remains intact, the balance becomes GHS 75 and both journal checks pass. Exercise reclassification and a historical receipt separately.
- Run the backend integration suite against the migrated database and verify no unique reference index returns after restarting the service.

## Evidence so far

Both patch variants applied and compiled against the retrieved backend sources. An isolated PostgreSQL-compatible PGlite test reproduced the old rejection, accepted the second reference after migration and rejected duplicate IDs and receipt numbers. Isolated journal checks passed for current and historical entries, mixed groups, missing entries and reversal. The frontend browser test used synthetic API responses. Full backend integration and production deployment remain pending.
