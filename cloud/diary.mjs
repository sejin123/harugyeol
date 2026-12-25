import schema from '../contracts/pds-schema-v2.json' with { type: 'json' };
import { summarize, InputError } from '../commands.mjs';

const resources={
  plans:['plans','id DESC'],versions:['plan_versions','id DESC'],tasks:['tasks','due_date,id'],
  logs:['execution_logs','started_at DESC,id DESC'],completions:['completions','id DESC'],
  reviews:['reviews','id DESC'],focus:['focus','id'],journal:['journal','day DESC']
};
const columns=table=>Object.keys(schema.tables[table].columns);
const liveOwner='SELECT user_id FROM hg_sessions WHERE digest=? AND expires_at>?';

// Each SELECT uses the same live session in a single SQLite/D1 transaction.
// Explicit projections keep account details out of snapshots and exports.
export async function snapshot(db,digest){
  const now=Date.now();
  const owned=sql=>db.prepare(sql).bind(digest,now);
  const reads=Object.values(resources).map(([table,order])=>
    owned(`SELECT ${columns(table)} FROM hg_${table} WHERE user_id=(${liveOwner}) ORDER BY ${order}`));
  const [account,...tables]=await db.batch([
    owned(`SELECT id,revision,observation FROM hg_users WHERE id=(${liveOwner})`),...reads
  ]);
  const user=account.results[0];
  if(!user)return null;
  const rows=Object.fromEntries(Object.keys(resources).map((k,i)=>[k,tables[i].results]));
  return {owner:user.id,rev:user.revision,data:summarize({
    schemaVersion:'pds-schema-v2',appVersion:'3.0',timeZone:'Asia/Seoul',unit:'minutes',
    ...rows,observation:user.observation?JSON.parse(user.observation):null,serverNow:new Date(now).toISOString()
  })};
}

// The revision check, live-session check and all changes commit together.
// A stale request trips CHECK(revision>=0), rolling the entire batch back.
export function transaction(db,digest,{owner,rev}){
  const batch=[];
  function run(sql,...values){batch.push(db.prepare(sql).bind(...values))}
  async function commit(){
    const guard=db.prepare(`UPDATE hg_users SET revision=CASE
      WHEN revision=? AND id=(${liveOwner}) THEN revision+1 ELSE -1 END WHERE id=? RETURNING id`)
      .bind(rev,digest,Date.now(),owner);
    const [result]=await db.batch([guard,...batch]);
    return result.results.length===1;
  }
  return {run,commit};
}

export function integrity(data){
  const problems=new Set();
  const plans=new Map(data.plans.map(p=>[p.id,p])),tasks=new Map(data.tasks.map(t=>[t.id,t]));
  const reviews=new Set(data.reviews.map(r=>r.id));
  const done=new Set(data.completions.filter(c=>!c.reopened_at).map(c=>c.task_id));
  let planned=0,actual=0,total=0,completed=0;
  for(const t of data.tasks){
    if(!plans.has(t.plan_id))problems.add('할 일의 계획 연결 오류');
    if(t.series_id && tasks.get(t.series_id)?.plan_id!==t.plan_id)problems.add('반복 계획 연결 오류');
    if((t.status==='done')!==done.has(t.id)||(t.status==='done'&&t.doing))problems.add('완료 상태 오류');
    if(!t.deleted_at&&!plans.get(t.plan_id)?.deleted_at){
      planned+=t.expected_minutes;
      total++;
      if(t.status==='done')completed++;
    }
  }
  for(const r of [...data.reviews,...data.versions])if(!plans.has(r.plan_id))problems.add('계획 연결 오류');
  for(const p of [...data.plans,...data.versions])if(p.source_review_id&&!reviews.has(p.source_review_id))problems.add('회고 연결 오류');
  for(const r of data.reviews){
    if(r.done_count+r.late_count>r.task_count || r.blocked_count>r.task_count ||
      (r.start_date && r.end_date && r.start_date>r.end_date))problems.add('회고 집계 오류');
  }
  for(const r of [...data.completions,...data.focus,...data.logs])if(!tasks.has(r.task_id))problems.add('실행 연결 오류');
  for(const f of data.focus){
    const t=tasks.get(f.task_id);
    if(!t||t.deleted_at||plans.get(t.plan_id)?.deleted_at||t.status==='done')problems.add('진행할 수 없는 집중 기록');
  }
  for(const l of data.logs){
    const t=tasks.get(l.task_id);
    if(!l.deleted_at&&t&&!t.deleted_at&&!plans.get(t.plan_id)?.deleted_at)actual+=l.actual_minutes;
    const diff=Date.parse(l.ended_at)-Date.parse(l.started_at);
    if(l.focus_seconds?Math.ceil(l.focus_seconds/60)!==l.actual_minutes||diff<0||diff+1000<l.focus_seconds*1000:
      diff!==l.actual_minutes*60000)problems.add('실행 시간 오류');
  }
  const s=data.summary;
  if(s.taskCount!==total||s.completedTaskCount!==completed||s.expectedMinutes!==planned||s.actualMinutes!==actual)problems.add('집계 오류');
  return {ok:problems.size===0,problems:[...problems],checkedAt:new Date().toISOString()};
}

function backupRow(table,row){
  if(!row || typeof row!=='object' || Array.isArray(row))throw new InputError('백업의 기록 형식을 확인하세요.');
  const out={};
  const limits={title:120,purpose:500,tag:40,line:250,improvement:500,reason:500};
  for(const [k,type] of Object.entries(schema.tables[table].columns)){
    const v=row[k]??(k==='doing'?0:null);
    if(v==null){
      if(/NOT NULL|PRIMARY KEY/.test(type))throw new InputError('백업의 필수 값이 없습니다.');
    }else if(type.startsWith('INTEGER')){
      if(!Number.isSafeInteger(v)||v<0||((k==='id'||k.endsWith('_id'))&&(!v||v>=Number.MAX_SAFE_INTEGER))||
        (k==='priority'&&![1,2,3].includes(v)))throw new InputError('백업의 숫자를 확인하세요.');
    }else if(typeof v!=='string'||v.length>(limits[k]??1500)||
      (['title','purpose','improvement','line'].includes(k)&&!v.trim())||
      (/(_date|^day|^as_of|^repeat_until)$/.test(k)&&(!/^\d{4}-\d\d-\d\d$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v))||
      (/(_at|^running_since)$/.test(k)&&(!Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v))){
      throw new InputError('백업의 날짜 또는 값이 올바르지 않아요.');
    }
    out[k]=v;
  }
  return out;
}

export function importBackup(body,{owner,data},run){
  const b=body.backup;
  if(data.focus.length)throw new InputError('진행 중인 집중 기록을 먼저 종료해 주세요.');
  if(body.confirm!==true||b?.schemaVersion!=='pds-schema-v2'||b.unit!=='minutes'||b.timeZone!=='Asia/Seoul'||
    ![undefined,'2.0','3.0'].includes(b.appVersion))throw new InputError('하루결 전체 백업을 선택하세요.');
  const rows={};
  for(const [key,[table]] of Object.entries(resources)){
    const list=b[key]??(!b.appVersion&&['focus','journal'].includes(key)?[]:null);
    if(!Array.isArray(list))throw new InputError('누락된 표가 있습니다.');
    rows[key]=list.map(row=>backupRow(table,row));
  }
  if(!integrity(summarize(rows)).ok)throw new InputError('백업의 연결과 집계를 확인하세요.');
  // Observations are immutable server evidence. Neither the account nor
  // confirmed observations are fields the uploaded file can replace.
  run('DELETE FROM hg_restore_copy WHERE user_id=?',owner);
  for(const [key,[table]] of Object.entries(resources)){
    const pairs=columns(table).map(k=>"'"+k+"',"+k).join(',');
    run(`INSERT INTO hg_restore_copy(user_id,kind,old_id,payload)
      SELECT user_id,?,id,json_object(${pairs}) FROM hg_${table} WHERE user_id=?`,key,owner);
    run(`DELETE FROM hg_${table} WHERE user_id=?`,owner);
  }
  for(const [key,[table]] of Object.entries(resources)){
    const cols=columns(table);
    for(let i=0;i<rows[key].length;i+=32){
      run(`INSERT INTO hg_${table}(user_id,${cols})
        SELECT ?,${cols.map(k=>"json_extract(value,'$."+k+"')").join(',')} FROM json_each(?)`,
        owner,JSON.stringify(rows[key].slice(i,i+32)));
    }
  }
}
