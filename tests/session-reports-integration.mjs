// Real portal UI, synthetic sessions. Never let a browser API call reach a live server.
import assert from 'node:assert/strict';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5184';
const browser = await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE});
const ctx = await browser.newContext({serviceWorkers:'block',viewport:{width:1500,height:1050}});
ctx.setDefaultTimeout(12000);
const first = await ctx.newPage(), second = await ctx.newPage();
const user={id:'test-admin',role:'head_admin',fullName:'Test Admin'};
const id='11111111-1111-4111-8111-111111111111';
const scope={academic_year:'2026/2027',term:'Term 1',class_level:'Basic 8'};
let verified=false, previews=0, missing=0, mode=200, reads=0;
const verifiedTabs=new Set();
const button=(page,name)=>page.getByRole('button',{name,exact:true});
await ctx.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname;
  if(url.origin!==base) return route.abort();
  if(!path.startsWith('/api/'))return route.continue();
  assert.ok(path.startsWith('/api/v1/'));
  let json=[],status=200;
  if(path.endsWith('/auth/login'))json={user,token:'fixture-pending',requiresSecondFactor:true};
  else {
    if(!req.headers().authorization?.startsWith('Bearer '))missing++;
    if(path.endsWith('/auth/me')){
      json={user,requiresSecondFactor:!verified};
      if(verified)verifiedTabs.add(req.frame().page());
    } else if(path.endsWith('/auth/verify-admin-pin')){
      if(req.postDataJSON().pin==='2468'){verified=true;json={user,token:'fixture-complete',requiresSecondFactor:false};}
      else {status=401;json={detail:'Invalid PIN'};}
    } else {
      assert.ok(verifiedTabs.has(req.frame().page()),'portal data requested before verification');
      reads++;
      if(path.endsWith('/academic/settings')) json={academicYear:scope.academic_year,academicTerm:scope.term};
      if(path.endsWith('/academic/catalog/classes'))json=[{name:scope.class_level}];
      if(path.endsWith('/students'))json={students:[{id,full_name:'Sample Learner',student_code:'DEMO-8',status:'Active',is_active:true,...scope}],total:1};
      if(path.endsWith('/academic/assessment-reports')){
        if (url.searchParams.get('report_type')==='class') {
          assert.ok(!url.searchParams.has('student_id'));
          return route.fulfill({json:{reports:[]}});
        }
        previews++;
        for(const [key,value] of Object.entries({...scope,report_type:'individual',student_id:id}))assert.ok(url.searchParams.get(key)===value,key);
        status=mode;
        json={reports:[{student_id:id,student_name:'Sample Learner',...scope,rows:[{subject:'Synthetic Maths',total:82}]}]};
        if(status===401)return route.fulfill({status,body:'expired'});
      }
    }
  }
  return route.fulfill({status,json});
});
async function login(){
  await first.locator('#admin-email').fill('sample@example.invalid');
  await first.locator('#admin-password').fill('sample-password');
  await button(first,'Sign In').click();
  const pin=first.locator('#admin-pin-input');
  await pin.waitFor();
  assert.ok(await first.evaluate(()=>!localStorage.getItem('auth_token')));
  await pin.fill('0000');
  await button(first,'Verify PIN & Complete Sign In').click();
  await first.getByText(/Invalid PIN/).waitFor();
  await second.locator('#admin-email').waitFor();
  await pin.fill('2468');
  await button(first,'Verify PIN & Complete Sign In').click();
  for (const page of [first,second]) await button(page,'Sign Out').waitFor();
}
async function preview(){
  await first.locator('.sidebar-item').filter({hasText:/^Academics$/}).click();
  await first.locator('.assessment-report-menu button').filter({hasText:'Print Individual terminal report'}).first().click();
  for(const [label,value] of Object.entries({'Academic year':scope.academic_year,Term:scope.term,'Class level':scope.class_level,Student:id}))
    await first.getByLabel(label,{exact:true}).selectOption(value);
  await button(first,'Preview report').click();
  await first.getByText('Synthetic Maths',{exact:true}).first().waitFor();
}
try{
  await Promise.all([first,second].map(page=>page.goto(base+'/#/admin')));
  await login();
  assert.equal(verifiedTabs.size,2);
  await preview();
  await first.evaluate(()=>{window.print=()=>{window.printed=!!document.querySelector('.accounting-print')?.innerText.includes('Synthetic Maths')}});
  await button(first,'Print / Save PDF').click();
  assert.ok(await first.evaluate(()=>window.printed));
  await first.reload();
  await preview();
  mode=403;
  await button(first,'Preview report').click();
  await first.getByText(/HTTP 403/).first().waitFor();
  await button(first,'Sign Out').waitFor();
  mode=401;
  await button(first,'Preview report').click();
  for(const page of [first,second]){
    await page.getByText('Please sign in again to continue.',{exact:true}).waitFor();
    await page.locator('#admin-email').waitFor();
    assert.ok(await page.evaluate(()=>!sessionStorage.getItem('says-session-snapshot-v1')&&!document.querySelector('.accounting-print')));
  }
  verified=false;
  await login();
  await button(second,'Sign Out').click();
  for (const page of [first,second]) await page.locator('#admin-email').waitFor();
  assert.equal(missing,0);
  assert.equal(previews,4);
  console.log('PASS two tabs, private PIN, wrong PIN, report filters, preview, print content, refresh, 403, expiry, sign-out. Protected reads:',reads);
}finally{await browser.close();}
