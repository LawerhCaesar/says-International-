-- PostgreSQL. Run through the backend migration system before deploying code.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE fee_payments
  ADD COLUMN receipt_version integer NOT NULL DEFAULT 0 CHECK (receipt_version >= 0),
  ADD COLUMN receipt_payer varchar(200),
  ADD COLUMN receipt_ref varchar(100);

-- Remove only the unique constraint on the external reference alone.
DO $$
DECLARE constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'fee_payments'::regclass AND contype = 'u'
      AND conkey = ARRAY[(SELECT attnum FROM pg_attribute
        WHERE attrelid = 'fee_payments'::regclass AND attname = 'transaction_ref')]
  LOOP
    EXECUTE format('ALTER TABLE fee_payments DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_index i JOIN pg_attribute a
    ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    WHERE i.indrelid = 'fee_payments'::regclass AND a.attname = 'transaction_ref'
      AND i.indisunique AND i.indnkeyatts = 1) THEN
    RAISE EXCEPTION 'Review standalone unique reference index before continuing';
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS ix_fee_payments_transaction_ref ON fee_payments(transaction_ref);
COMMIT;
