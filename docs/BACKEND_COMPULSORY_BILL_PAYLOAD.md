# Official Fee Schedule: compulsory bill payload

The single-student posting error `Submit the compulsory item breakdown with
saved catalogue identities` comes from POST `/api/v1/finance/bills/student`.
The previous adapter sent only aggregate tuition/stationery amounts and dropped
item IDs and classification while sanitizing the UI rows. This fix sends every
compulsory line in `items_breakdown` and preserves its existing catalogue ID and
any explicit account UUID/code/name through the class-loop and single paths.
It does not generate catalogue identities or infer income accounts from labels.

Example addition to the existing request (fictional identifiers):

```json
{
  "items_breakdown": [
    {"catalog_item_id":"saved-tuition-id","details":"Tuition","amount":100,"is_optional":false},
    {"catalog_item_id":"saved-books-id","details":"Exercise books","amount":23.45,"is_optional":false}
  ]
}
```

Compulsory item totals still equal `tuition_fee + stationery_fee`. Initial bills
contain compulsory charges only; optional services use the saved-invoice edit
workflow. An item's label does not decide whether it is optional. Aggregates
are summed in pesewas to avoid excess decimal precision from floating-point
addition. Missing/repeated catalogue IDs and invalid amounts fail before POST.

The existing full-payload idempotency key now includes the item identities and
breakdown. Identical retries retain their key. Failed/uncertain or duplicate
responses are not counted as confirmed bills. The backend's same-student,
year/term uniqueness and transactional posting remain in force. No legacy
fallback or automatic repost after a timeout is added. Reconcile an uncertain
submission against the saved invoice before another attempt.

## Release prerequisites

The owner must merge and deploy this frontend patch. The connected backend
account has read access to the owning frontend repository, not push/deploy
access. This patch does not change backend validation or any production bill.

A read-only production check during this repair found no saved fee-template
snapshot for 2026/2027, Term 1. Before posting, Head Admin must save the reviewed,
approved fee catalogue for that period through the existing template workflow,
including the canonical class key and an explicit active income-account mapping
for each fee. The backend currently resolves the posting's canonical class
level (for example Basic 1), so a template containing only Basic 1A is not a
substitute. Browser defaults are not evidence of approved shared rates.

Load a fresh saved template, preserve its item IDs, and verify any existing
invoice before posting. Do not create a production bill merely to test this
patch. No production bill, payment or student record was changed here.
