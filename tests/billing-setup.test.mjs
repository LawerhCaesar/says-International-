import test from 'node:test';
import assert from 'node:assert/strict';
import {postingProblem,saveVerifiedRates,coversClass} from '../src/lib/billingSetup.js';

const rates={baseBill:[{details:'Tuition',amount:50,id:'t',accountCode:'INC'}],optionalBills:[]};
const snapshot={academicYear:'2026/2027',academicTerm:'Term 1',version:3,feeSchedule:{'Basic 1B':rates},stationerySchedule:[{classLevel:'Basic 1',amount:12}]};
test('fee save keeps other sections and stationery, checks version and actual readback',async()=>{
  const receipt={...snapshot,version:4,feeSchedule:{...snapshot.feeSchedule,'Basic 1A':rates}};
  const api={
    saveFeeTemplates:async input=>{
      assert.equal(input.expectedVersion,3);
      assert.deepEqual(input.stationerySchedule,snapshot.stationerySchedule);
      assert.deepEqual(input.feeSchedule,receipt.feeSchedule);
      return receipt;
    },
    getFeeTemplates:async()=>receipt
  };
  assert.equal(await saveVerifiedRates(api,snapshot,'Basic 1A',rates),receipt);
  for (const change of [{version:3},{version:5},{academicTerm:'Term 2'},{feeSchedule:snapshot.feeSchedule}]){
    await assert.rejects(saveVerifiedRates({...api,getFeeTemplates:async()=>({...receipt,...change})},snapshot,'Basic 1A',rates),/confirm/);
  }
});

test('single and bulk require a saved class, accounts, scope, period and catalogue IDs',()=>{
  const student={level:'Basic 1',classSection:'B'};
  assert.equal(coversClass('Basic 1','Basic 10'),false);
  for (const individual of [true,false]){
    const check=(saved,allocation='Basic 1',term='Term 1')=>postingProblem(saved,[student],()=>({academicYear:snapshot.academicYear,term}),'Basic 1B',rates,individual,allocation);
    assert.equal(check(snapshot),'');
    assert.ok(check(snapshot,'Basic 1A'));
    assert.ok(check(snapshot,''));
    assert.ok(check(snapshot,'Basic 1','Term 2'));
    assert.ok(check({...snapshot,version:0}));
    for (const change of [{id:''},{accountCode:''},{amount:-1}]){
      assert.ok(check({...snapshot,feeSchedule:{'Basic 1B':{...rates,baseBill:[{...rates.baseBill[0],...change}]}}}));
    }
  }
});

test('all-class billing requires explicit server confirmation and stops at Basic 9',async()=>{
  const {billingClass,allBillingClasses}=await import('../src/lib/billingSetup.js');
  for(const main_class of ['',allBillingClasses]) assert.equal(billingClass({main_class}),'');
  const permission=billingClass({role:'sub_admin',billing_all_classes:true});
  for(const name of ['Creche','Nursery 2','KG 1B','Basic 1','Basic 9A'])assert.ok(coversClass(permission,name));
  for(const name of ['Basic 10','SHS 1',''])assert.ok(!coversClass(permission,name));
});
