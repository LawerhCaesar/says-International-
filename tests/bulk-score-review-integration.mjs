import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE});
const page = await browser.newPage();
page.setDefaultTimeout(10000);
const scores = ['A','A','B','A','A','A','A'].map((section,i)=>({
  id:'score-'+i,student_id:'student-'+i,student_name:'Learner '+i,subject:i>=4?'French':'Mathematics',
  academic_year:'2026/2027',term:'Term 1',class_level:'Basic 6',sub_class:section,
  exam_score:35,total_score:70,status:i===3?'Declined':'Pending Approval'
}));
const decisions=[];
try {
  await page.route('**/api/**',async route=>{
    const request=route.request();
    const path=new URL(request.url()).pathname;
    const row=scores.find(s=>path.split('/').includes(s.id));
    let json=[];
    if(path.endsWith('/sims/score-sheets')) json=scores;
    if(row && path.includes('/sims/score-sheets/')) json=row;
    if(path.endsWith('/publish')){
      decisions.push(row.id);
      row.status='Published';
      json={score_sheet_id:row.id,status:row.status};
    }
    if(path.endsWith('/status') && row){
      assert.deepEqual(request.postDataJSON(),{status:'Declined',decline_note:'Check the exam marks'});
      decisions.push(row.id);
      row.status='Declined';
      json={success:true,id:row.id,status:row.status,notification_id:'notice-'+row.id};
    }
    await route.fulfill({json});
  });
  await page.goto(process.env.TEST_BASE_URL+'/tests/store-harness.html?view=score-admin');
  await page.evaluate(()=>{
    localStorage.setItem('says_admin_active_nav','Transcripts & Results');
    window.mountStore('head_admin',true,'reviewer');
  });
  const button=name=>page.getByRole('button',{name,exact:true});
  const byClass=page.getByLabel('Filter uploaded scores by class/subclass');
  const bySubject=page.getByLabel('Filter uploaded scores by subject');
  const all=page.getByLabel(/Select all filtered pending scores/);
  await byClass.selectOption('Basic 6');
  await bySubject.selectOption('Mathematics');
  await all.check();
  await page.getByText('3 selected',{exact:true}).waitFor();
  assert.ok(await page.getByLabel(/Select score for Learner 3/).isDisabled());
  await byClass.selectOption('Basic 6A');
  await page.getByText('0 selected',{exact:true}).waitFor();
  await all.check();
  await page.getByText('2 selected',{exact:true}).waitFor();
  await button('Approve selected').click();
  await page.getByRole('dialog').getByText('Cancel').click();
  assert.deepEqual(decisions,[]);
  await button('Approve selected').click();
  await button('Confirm approval').click();
  await page.getByText('2 of 2 approved.').waitFor();
  assert.deepEqual(decisions.sort(),['score-0','score-1']);
  await bySubject.selectOption('French');
  await all.check();
  await page.getByLabel(/Select score for Learner 6/).uncheck();
  await button('Decline selected').click();
  await page.getByLabel('Reason for decline').fill('   ');
  assert.ok(await button('Confirm decline').isDisabled());
  await page.getByLabel('Reason for decline').fill('Check the exam marks');
  await button('Confirm decline').click();
  await page.getByText('2 of 2 declined.').waitFor();
  assert.deepEqual(decisions.sort(),['score-0','score-1','score-4','score-5']);
  await button('Clear filters').click();
  await all.check();
  await button('Approve selected').click();
  scores[6].total_score=60;
  await button('Confirm approval').click();
  await page.getByText('1 of 2 approved.',{exact:false}).waitFor();
  await page.getByText(/This score has changed/).waitFor();
  assert.deepEqual(decisions.sort(),['score-0','score-1','score-2','score-4','score-5']);
  console.log('PASS filtered approvals, declines, cancellation, mandatory reason, stale submission and partial completion');
} catch(e) {
  console.error((await page.locator('body').innerText()).split('Uploaded Scores').at(-1).slice(0,750));
  throw e;
} finally {await browser.close();}
