import test, {beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {api, request, completeSignIn, getAuthToken, downloadIssuedReport, downloadPreschoolReport} from '../src/services/api.js';

function storage(){
  const map = new Map();
  return {getItem:key=>map.get(key) ?? null, setItem:(key,value)=>map.set(key,value), removeItem:key=>map.delete(key)};
}
const login = id => completeSignIn('fixture-'+id,{id,role:'head_admin',requiresSecondFactor:false},'admin');
beforeEach(()=>{
  globalThis.localStorage=storage();
  globalThis.sessionStorage=storage();
  globalThis.window=new EventTarget();
});

test('missing credentials stop all report reads and downloads before network access',async()=>{
  let prompts=0, calls=0;
  window.addEventListener('says_reauthenticate',()=>prompts++);
  globalThis.fetch=async()=>{calls++};
  for(const read of [()=>api.getAssessmentReport({}),()=>api.getResults(),()=>api.getScoreSheetEntries(),
    ()=>api.getScoreSheet('fixture'),()=>api.getTerminalReportRemarks(),()=>downloadIssuedReport('fixture'),()=>downloadPreschoolReport('fixture')])
    await assert.rejects(read(),e=>e.status===401);
  assert.equal(calls,0);
  assert.equal(prompts,1);
});

test('two 401s clear private data once, before parsing, and never replay a write',async()=>{
  login('one');
  sessionStorage.setItem('says-session-snapshot-v1','private');
  let prompts=0,calls=0;
  window.addEventListener('says_reauthenticate',()=>prompts++);
  globalThis.fetch=async()=>{calls++;return new Response('invalid',{status:401,headers:{'x-request-id':'trace'}})};
  const failures=await Promise.allSettled([downloadIssuedReport('fixture'),request('/finance/payment',{method:'POST'})]);
  assert.ok(failures.every(f=>f.status==='rejected'));
  assert.equal(failures[0].reason.trace.requestId,'trace');
  assert.ok(!failures[0].reason.trace.path.includes('fixture'));
  assert.equal(prompts,1);
  assert.equal(calls,2);
  assert.equal(sessionStorage.getItem('says-session-snapshot-v1'),null);
  assert.equal(getAuthToken(),'');
});

test('late JSON, PDF and 401 from a replaced account are discarded',async()=>{
  for(const status of [200,401]) {
    login('old');
    const {promise, resolve}=Promise.withResolvers();
    globalThis.fetch=()=>promise;
    const reads=[request('/results'),downloadPreschoolReport('fixture')];
    login('new');
    resolve(new Response('{}',{status}));
    for(const result of await Promise.allSettled(reads)) assert.equal(result.reason.code,'SESSION_CHANGED');
    assert.ok(getAuthToken()==='fixture-new');
  }
});

test('both PDF downloads use the active bearer and check the file signature', async()=>{
  login('pdf');
  for (const download of [downloadIssuedReport,downloadPreschoolReport]) {
    globalThis.fetch=async(url,opts)=>{
      assert.ok(url.startsWith('/api/v1/'));
      assert.ok(opts.headers.Authorization==='Bearer '+getAuthToken());
      assert.equal(opts.headers.Accept,'application/pdf');
      return new Response('not pdf',{headers:{'Content-Type':'application/pdf'}});
    };
    await assert.rejects(download('fixture'),/invalid/);
    globalThis.fetch=async()=>new Response('Forbidden',{status:403});
    await assert.rejects(download('fixture'),e=>e.status===403);
    assert.ok(getAuthToken());
  }
});

test('validated terminal and preschool files are downloaded only through authenticated proxy reads',async t=>{
  login('reader');
  const downloads=[];
  const originalTimeout=globalThis.setTimeout;
  globalThis.setTimeout=(fn,ms,...args)=>{
    const timer=originalTimeout(fn,ms,...args);
    timer.unref();
    return timer;
  };
  t.after(()=>{globalThis.setTimeout=originalTimeout;delete globalThis.document;});
  globalThis.document={createElement:()=>({click(){assert.ok(this.href.startsWith('blob:'));downloads.push(this.download);}})};
  const paths=[];
  globalThis.fetch=async(path,options)=>{
    assert.ok(options.headers.Authorization==='Bearer '+getAuthToken());
    paths.push(path);
    return new Response('%PDF-1.7\n%%EOF',{headers:{'Content-Type':'application/pdf'}});
  };
  await downloadIssuedReport('demo');
  await downloadPreschoolReport('demo');
  assert.deepEqual(paths,['/api/v1/academic/terminal-reports/demo/artifact','/api/v1/preschool/reports/demo/pdf']);
  assert.deepEqual(downloads,['terminal-report-demo.pdf','Preschool-report-demo.pdf']);
});
