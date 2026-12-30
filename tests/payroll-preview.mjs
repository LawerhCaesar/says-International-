// Run with node tests/payroll-preview.mjs. Loopback only, no production API or writes.
import { build, preview } from 'vite';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
const outDir = await mkdtemp(join(tmpdir(),'sims-payroll-'));
const now = new Date();
const month = offset => new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+offset,1)).toISOString().slice(0,7);
const current=month(0), previous=month(-1), partial=month(-2);
const profile={basic:300000,method:'cash',allowances:[],deductions:[]};
const staff=Array.from({length:105},(_,i)=>({staff_id:'s'+i,staff_code:'TEST-'+(i+1),
  name:'Sample Employee '+(i+1),eligible:true,profile}));
const snapshot=(people,paid=0)=>people.map(({staff_id,staff_code,name},i)=>({
  staff_id,staff_code,name,...profile,net:300000,gross:300000,deductions_total:0,
  payment:i<paid?{method:'cash',reference:'TEST-PAID-'+i,date:previous+'-15'}:null
}));
const roster=staff.slice(0,104);
const period={complete:true,period:current,version:'1',staff:roster,history:[],
  run:{id:'sample-run',status:'submitted',stale:false,lines:snapshot(staff)}};
const paid={...period,period:previous,run:{...period.run,id:'previous',status:'paid',lines:snapshot(staff,105)}};
const part={...period,period:partial,run:{...period.run,id:'partial',status:'partially_paid',lines:snapshot(staff,1)}};
part.run.lines[0].payment.date=partial+'-15';
const fixtures = {name:'local-payroll',configurePreviewServer(server) {
  server.middlewares.use(async (req,res,next)=>{
    res.setHeader('Content-Security-Policy',"connect-src 'self'; form-action 'self'");
    const url=new URL(req.url,'http://localhost');
    const path=url.pathname;
    const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
    if(path==='/'){
      res.setHeader('Content-Type','text/html');
      res.end('<title>Payroll test</title><h1>SIMS payroll test</h1><p>Synthetic data only. Open each role in a separate browser profile.</p><p>For teachers, choose '+partial+' for a settled slip. Managers can review the current submission or view '+previous+' for the previous paid register.</p>'+
        ['head_admin','accountant','teacher'].map(role=>'<p><a href="/tests/store-harness.html?view='+({teacher:'payroll-teacher',accountant:'accounts',head_admin:'payroll-admin'}[role])+'&demo='+role+'">'+role+'</a></p>').join(''));
      return;
    }
    if(!path.startsWith('/api/'))return next();
    if(!path.startsWith('/api/v1/payroll/'))return send([]);
    const role=req.headers.authorization?.replace('Bearer mock-','');
    const [, , , ,type,key,action]=path.split('/');
    if(role==='teacher'){
      if(type!=='me'||key!=='payslips'||url.search||req.method!=='GET')return send({},403);
      const slip=[paid,part].find(r=>r.period===action)?.run.lines[0] ?? null;
      return send({user_id:role,period:action,payslip:slip});
    }
    if(!['accountant','head_admin'].includes(role))return send({},403);
    if(type==='reports')return send({year:key,complete:true,months:[paid,part].filter(r=>r.period.startsWith(key)).map(r=>({
      period:r.period,status:r.run.status,net:31500000,gross:31500000,deductions_total:0,paid:r===paid?31500000:300000}))});
    if(type!=='periods')return send({},404);
    if(req.method==='GET')return send([period,paid,part].find(r=>r.period===key) || {...period,period:key,run:null});
    let raw='';for await(const chunk of req)raw+=chunk;
    const body=JSON.parse(raw||'{}'),run=period.run;
    if(key!==current||body.version!==period.version||body.run_id!==run.id||!req.headers['idempotency-key'])return send({},409);
    if(action==='return' && role==='head_admin' && run.status==='submitted' && body.reason?.trim()){
      run.status='returned';run.return_reason=body.reason;
    } else if(action==='prepare' && run.status==='returned'){
      run.status='draft';run.lines=snapshot(roster);
    } else if(action==='submit' && run.status==='draft')run.status='submitted';
    else if(action==='approve' && role==='head_admin' && run.status==='submitted' && run.lines.length===104)run.status='approved';
    else return send({},409);
    period.version=String(Number(period.version)+1);
    return send({period:current,action,version:period.version});
  });
}};
const config={configFile:false,plugins:[fixtures],define:{'import.meta.env.VITE_API_BASE_URL':JSON.stringify('/api/v1')},
  build:{outDir,rollupOptions:{input:resolve('tests/store-harness.html')}},
  preview:{host:'127.0.0.1',port:Number(process.env.PAYROLL_TEST_PORT || 5179),strictPort:true}};
await build(config);
const server=await preview(config);
server.printUrls();
