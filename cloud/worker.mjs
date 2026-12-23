import { summarize, commands, InputError } from '../commands.mjs';
import { seoulDay } from '../static/metrics.js';

const resources={
  plans:['plans','id DESC'],versions:['plan_versions','id DESC'],tasks:['tasks','due_date,id'],
  logs:['execution_logs','started_at DESC,id DESC'],completions:['completions','id DESC'],
  reviews:['reviews','id DESC'],focus:['focus','id'],journal:['journal','day DESC']
};
const headers={
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
};
const json=(payload,status=200,extra={})=>new Response(JSON.stringify(payload),{status,
  headers:{...headers,'Content-Type':'application/json; charset=utf-8',...extra}});
async function snapshot(db){
  const reads=Object.values(resources).map(([table,order])=>db.prepare(`SELECT * FROM ${table} ORDER BY ${order}`));
  const [rev,...tables]=await db.batch([db.prepare('SELECT revision FROM pds_revision WHERE id=1'),...reads]);
  const rows=Object.fromEntries(Object.keys(resources).map((k,i)=>[k,tables[i].results]));
  return {rev:rev.results[0]?.revision??0,data:summarize({
    schemaVersion:'pds-schema-v2',appVersion:'2.0',timeZone:'Asia/Seoul',unit:'minutes',...rows
  })};
}

// D1 executes the guard and all mutations in one transaction. A stale write
// violates the positive revision check, rolling the entire batch back.
function transaction(db,{rev,data}){
  const batch=[db.prepare(`INSERT INTO pds_revision(id,revision) VALUES(1,1)
    ON CONFLICT(id) DO UPDATE SET revision=CASE WHEN revision=? THEN revision+1 ELSE -1 END`).bind(rev)];
  const sequence=Object.fromEntries(Object.entries(resources).map(([k,[table]])=>
    [table,data[k].reduce((n,row)=>Math.max(n,row.id),0)]));
  function run(sql,...values){
    const q=db.prepare(sql);
    batch.push(values.length?q.bind(...values):q);
    const table=/^INSERT INTO (\w+)/i.exec(sql)?.[1];
    return {lastInsertRowid:table?++sequence[table]:0};
  }
  return {run,commit:()=>db.batch(batch)};
}
function integrity(data){
  const problems=new Set();
  const tasks=new Map(data.tasks.map(t=>[t.id,t])),plans=new Set(data.plans.map(p=>p.id));
  const done=new Set(data.completions.filter(c=>!c.reopened_at).map(c=>c.task_id));
  let planned=0,actual=0;
  for(const t of data.tasks){
    if(!plans.has(t.plan_id))problems.add('할 일의 계획 연결 오류');
    if((t.status==='done')!==done.has(t.id))problems.add('완료 상태 오류');
    if(!t.deleted_at&&!data.plans.find(p=>p.id===t.plan_id)?.deleted_at)planned+=t.expected_minutes;
  }
  for(const r of [...data.reviews,...data.versions])if(!plans.has(r.plan_id))problems.add('계획 연결 오류');
  for(const r of [...data.completions,...data.focus,...data.logs])if(!tasks.has(r.task_id))problems.add('실행 연결 오류');
  for(const l of data.logs){
    const t=tasks.get(l.task_id);
    if(!l.deleted_at&&t&&!t.deleted_at&&!data.plans.find(p=>p.id===t.plan_id)?.deleted_at)actual+=l.actual_minutes;
    const diff=Date.parse(l.ended_at)-Date.parse(l.started_at);
    if(l.focus_seconds?Math.ceil(l.focus_seconds/60)!==l.actual_minutes:diff!==l.actual_minutes*60000)problems.add('실행 시간 오류');
  }
  if(data.summary.expectedMinutes!==planned||data.summary.actualMinutes!==actual)problems.add('집계 오류');
  return {ok:problems.size===0,problems:[...problems],checkedAt:new Date().toISOString()};
}

function importBackup(body,data,run){
  const b=body.backup;
  if(data.focus.length)throw new InputError('진행 중인 집중 기록을 먼저 종료해 주세요.');
  if(body.confirm!==true||b?.schemaVersion!=='pds-schema-v2'||b?.unit!=='minutes'||b?.timeZone!=='Asia/Seoul')
    throw new InputError('하루결 전체 백업을 선택하세요.');
  const rows={};
  for(const [key,[table]] of Object.entries(resources)){
    const list=b[key]??(!b.appVersion&&['focus','journal'].includes(key)?[]:null);
    if(!Array.isArray(list))throw new InputError('누락된 표가 있습니다.');
    rows[key]=list.map(row=>{
      const out={};
      for(const [k,type] of Object.entries(schema.tables[table].columns)){
        const v=row[k]??(k==='doing'?0:null);
        if((v===null&&/NOT NULL|PRIMARY KEY/.test(type))||
          (v!==null && (type.startsWith('INTEGER')?(!Number.isSafeInteger(v)||v<0):typeof v!=='string'||v.length>1500))||
          (v!==null && /(_date|^day|^as_of|^repeat_until)$/.test(k)&&(!/^\d{4}-\d\d-\d\d$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v))||
          (v!==null && /(_at|^running_since)$/.test(k)&&(!Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v)))
          throw new InputError('백업의 날짜 또는 값이 올바르지 않아요.');
        out[k]=v;
      }
      if(!out.id)throw new InputError('백업 ID를 확인해 주세요.');
      return out;
    });
  }
  if(!integrity(summarize(rows)).ok)throw new InputError('백업의 연결과 집계를 확인하세요.');
  run('PRAGMA defer_foreign_keys = ON');
  run('DELETE FROM pds_restore_copy');
  for(const [key,[table]] of Object.entries(resources)){
    run(`INSERT INTO pds_restore_copy (kind,old_id,payload) SELECT ?,id,json_object(${Object.keys(schema.tables[table].columns).map(k=>"'"+k+"',"+k).join(',')}) FROM ${table}`,key);
  }
  for(const [table] of Object.values(resources))run('DELETE FROM '+table);
  for(const [key,[table]] of Object.entries(resources)){
    const cols=Object.keys(schema.tables[table].columns);
    for(let i=0;i<rows[key].length;i+=8){
      run(`INSERT INTO ${table}(${cols.join(',')}) SELECT ${cols.map(k=>"json_extract(value,'$."+k+"')").join(',')} FROM json_each(?)`,
        JSON.stringify(rows[key].slice(i,i+8)));
    }
  }
}
export default {
  async fetch(request,env){
    try{
      const {pathname}=new URL(request.url);
      const file=pathname==='/'?'index.html':pathname.slice(1);
      if(request.method==='GET'&&Object.hasOwn(assets,file)){
        const [type,body]=assets[file];
        return new Response(body,{headers:{...headers,'Content-Type':type+'; charset=utf-8'}});
      }
      if(!pathname.startsWith('/api/'))return json({error:'없는 경로입니다.'},404);
      const db=env.DB;
      const path=pathname.slice(5);
      if(request.method==='GET'){
        const {data}=await snapshot(db);
        if(path==='snapshot')return json(data);
        if(path==='integrity')return json(integrity(data));
        if(path==='export')return json({...data,exportedAt:new Date().toISOString()},200,
          {'Content-Disposition':`attachment; filename="pds-${seoulDay()}.json"`});
        return json({error:'없는 경로입니다.'},404);
      }
      if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return json({error:'JSON만 허용합니다.'},415);
      const text=await request.text();
      if(text.length>(path==='import'?2*1024*1024:128*1024))throw new InputError('파일 또는 요청이 너무 커요.');
      const body=JSON.parse(text);
      const match=/^(plans|tasks|logs|reviews|focus|journal)(?:\/([1-9]\d*))?$/.exec(path);
      const current=await snapshot(db);
      const {run,commit}=transaction(db,current);
      let id;
      if(path==='import'&&request.method==='POST')importBackup(body,current.data,run);
      else if(match && (request.method==='POST'&&!match[2]||['PATCH','DELETE'].includes(request.method)&&match[2])){
        id=commands(current.data,run)(request.method,match[1],match[2]?Number(match[2]):null,body);
      }else return json({error:'없는 경로입니다.'},404);
      try{await commit()}catch{
        return json({error:'저장할 수 없어요. 다른 변경이 있었거나 중복된 값입니다. 새로고침 후 다시 시도하세요.'},409);
      }
      return json({id,data:(await snapshot(db)).data},request.method==='POST'?201:200);
    }catch(e){
      if(e instanceof InputError || e instanceof SyntaxError)return json({error:e instanceof InputError?e.message:'요청 형식 오류'},400);
      return json({error:'서버 연결을 확인하고 다시 시도해 주세요.'},500);
    }
  }
};
