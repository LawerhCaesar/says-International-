import test from 'node:test';
import assert from 'node:assert/strict';
import { mapStudentLedgerFromApi } from '../src/services/api.js';

test('saved receipt ledger preserves original payer, method and allocations for reprinting', () => {
 const allocations = [{account_code:'INC-1',account_name:'Tuition',amount:100}];
 const ledger = mapStudentLedgerFromApi({ledger_entries:[{id:'payment-1',type:'PAYMENT',receipt_number:'RCPT-1',credit:100,payer_name:'Actual Payer',payment_method:'Cash',allocations}]});
 assert.equal(ledger.entries[0].reference,'RCPT-1');
 assert.equal(ledger.entries[0].payerName,'Actual Payer');
 assert.equal(ledger.entries[0].paymentMethod,'Cash');
 assert.deepEqual(ledger.entries[0].allocations,allocations);
});

import { canCorrectReceipt } from '../src/services/api.js';
import { identityRetry } from '../src/lib/identityRetry.js';

test('repeated references preserve separate identities and restrict corrections to issued, versioned receipts', () => {
  const { entries } = mapStudentLedgerFromApi({ entries: [1, 2].map(n => ({
    payment_id: 'payment-' + n, receipt_number: 'RCPT-' + n, reference: 'REF',
    transaction_ref: 'REF', type: 'PAYMENT', receipt_status: 'issued', receipt_version: 0,
  })) });
  assert.deepEqual(entries.map(e => e.id), ['payment-1', 'payment-2']);
  assert.deepEqual(entries.map(e => e.reference), ['RCPT-1', 'RCPT-2']);
  assert.deepEqual(entries.map(e => e.transactionRef), ['REF', 'REF']);
  for (const role of ['head_admin', 'accountant']) {
    assert.ok(canCorrectReceipt(entries[0], role));
    for (const invalid of [{receiptStatus:'voided'}, {receiptVersion:undefined}, {paymentId:''}])
      assert.equal(canCorrectReceipt({...entries[0], ...invalid}, role), false);
  }
  for (const role of ['sub_admin','teacher','parent','student'])
    assert.equal(canCorrectReceipt(entries[0], role), false);
});

test('an identical new payment receives a fresh key while a retry keeps its key', async () => {
  const store = new Map();
  const storage = { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v) };
  const issue = () => identityRetry('/finance/receive-payment','test',{transactionRef:'REF',amount:20},storage,{replayCompleted:false});
  const first = await issue();
  first.dispatched();
  const retry = await issue();
  assert.equal(retry.key, first.key);
  retry.complete();
  assert.notEqual((await issue()).key, first.key);
});

test('only a confirmed duplicate rejection releases a legacy fee lock after reconciliation', async () => {
  const rejection = {status:409, message:'Transaction reference has already been recorded'};
  const missing = {status:404, message:'No confirmed payment exists for this account, invoice, and key'};
  for (const first of [rejection, {status:409,message:'Uncertain outcome'}]) {
    const store = new Map();
    const storage = {getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
    const issue = () => identityRetry('/finance/receive-payment','test',{amount:10},storage);
    const initial = await issue();
    initial.dispatched();
    const legacy = await issue();
    assert.equal(legacy.rejected(first),false);
    assert.equal((await issue()).rejected({status:404,message:'Route missing'}),false);
    assert.equal((await issue()).rejected(missing),first === rejection);
  }
});

test('receipt balances stay with the original invoice and payment, including full settlement',()=>{
 const {entries}=mapStudentLedgerFromApi({ledger_entries:[
  {invoice_id:'a',debit:100.15,credit:0},
  {invoice_id:'b',debit:300,credit:0},
  {invoice_id:'a',type:'PAYMENT',debit:0,credit:30.10,balance:370.05},
  {invoice_id:'a',type:'PAYMENT',debit:0,credit:70.05,balance:300},
  {type:'PAYMENT',credit:25},
 ]});
 assert.equal(entries[2].remainingBalance,70.05);
 assert.equal(entries[3].remainingBalance,0);
 assert.equal(entries[4].remainingBalance,undefined);
});
