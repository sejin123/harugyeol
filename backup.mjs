import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const tables={plans:'plans',versions:'plan_versions',tasks:'tasks',completions:'completions',logs:'execution_logs',reviews:'reviews',journal:'journal',focus:'focus'};
function invalid(userMessage){throw Object.assign(new Error('invalid backup'),{userMessage})}
function validDate(v){
  return /^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
}
function validate(row,columns){
  for(const {name,type,notnull,pk} of columns){
    const v=row[name];
    if(v==null){
      if(notnull||pk)return false;
      continue;
    }
    if(type==='INTEGER' && (!Number.isSafeInteger(v)||v<0||((pk||name.endsWith('_id'))&&!v)))return false;
    if(type==='TEXT' && (typeof v!=='string'||v.length>1500))return false;
    if((name.endsWith('_at')||name==='running_since')&&(!Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v))return false;
    if((name.endsWith('_date')||['day','as_of','repeat_until'].includes(name))&&!validDate(v))return false;
    if(['title','purpose','line','improvement'].includes(name)&&!v.trim())return false;
    if(name==='priority'&&![1,2,3].includes(v))return false;
    if(typeof v==='string' && v.length>({title:120,purpose:500,tag:40,line:250,improvement:500,reason:500}[name]??1500))return false;
  }
  return true;
}

function reviewDatabase(db){
  const query=sql=>db.prepare(sql).all();
  const problems=[];
  if(query('PRAGMA integrity_check')[0].integrity_check!=='ok')problems.push('SQLite 파일 손상');
  if(query('PRAGMA foreign_key_check').length)problems.push('연결되지 않은 계획 또는 기록');
  for(const table of Object.values(tables)){
    const columns=query('PRAGMA table_info('+table+')');
    if(query('SELECT * FROM '+table).some(row=>!validate(row,columns)))problems.push(table+' 날짜 또는 값 오류');
  }
  const checks=[
    [`SELECT 1 FROM tasks t WHERE (status='done') != EXISTS(SELECT 1 FROM completions WHERE task_id=t.id AND reopened_at IS NULL)
      OR (status='done' AND doing=1)`,'완료 상태 불일치'],
    [`SELECT 1 FROM tasks t JOIN tasks first ON first.id=t.series_id WHERE first.plan_id<>t.plan_id`,'반복 할 일의 계획 불일치'],
    [`SELECT 1 FROM focus f JOIN tasks t ON f.task_id=t.id JOIN plans p ON p.id=t.plan_id
      WHERE t.deleted_at IS NOT NULL OR p.deleted_at IS NOT NULL OR t.status='done'`,'진행 불가능한 타이머'],
    [`SELECT 1 FROM reviews WHERE done_count+late_count>task_count OR blocked_count>task_count OR start_date>end_date`,'저장된 회고 건수 또는 기간 불일치']
  ];
  for(const [sql,msg] of checks)if(query(sql).length)problems.push(msg);
  if(query('SELECT * FROM execution_logs').some(l=>{
    const duration=Date.parse(l.ended_at)-Date.parse(l.started_at);
    return l.focus_seconds ? (Math.ceil(l.focus_seconds/60)!==l.actual_minutes||duration+1000<l.focus_seconds*1000) :
      duration!==l.actual_minutes*60000;
  }))problems.push('실행 시간 불일치');
  return problems;
}
export function inspect(db,data){
  const problems=reviewDatabase(db);
  const row=db.prepare(`SELECT COUNT(*) n,COALESCE(SUM(t.status='done'),0) done,COALESCE(SUM(t.expected_minutes),0) expected,
    COALESCE(SUM((SELECT SUM(l.actual_minutes) FROM execution_logs l WHERE l.task_id=t.id AND l.deleted_at IS NULL)),0) actual
    FROM tasks t JOIN plans p ON p.id=t.plan_id WHERE t.deleted_at IS NULL AND p.deleted_at IS NULL`).get();
  const s=data.summary;
  if(row.n!==s.taskCount||row.done!==s.completedTaskCount||row.expected!==s.expectedMinutes||row.actual!==s.actualMinutes)
    problems.push('합계 불일치');
  return {ok:!problems.length,problems,checkedAt:new Date().toISOString()};
}

function replace(db,source){
  db.exec('BEGIN IMMEDIATE; PRAGMA defer_foreign_keys=ON;');
  try{
    for(const table of Object.values(tables))db.exec('DELETE FROM '+table);
    for(const [key,table] of Object.entries(tables)){
      const cols=db.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name);
      const insert=db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES(${cols.map(()=>'?').join(',')})`);
      for(const row of source[key]??[]){
        if(!Number.isSafeInteger(row.id))invalid('ID가 없는 기록이 있어 복원할 수 없습니다.');
        insert.run(...cols.map(k=>row[k]??(k==='doing'?0:null)));
      }
    }
    const errors=reviewDatabase(db);
    if(errors.length)invalid('복원 중단 · '+errors.join(', '));
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error}
}
export function restore(db,file,source,snapshot){
  if(source?.schemaVersion!=='pds-schema-v2'||source.unit!=='minutes'||source.timeZone!=='Asia/Seoul'
    ||(source.appVersion&&source.appVersion!=='2.0')
    ||Object.keys(tables).some(key=>!(source.appVersion==null && ['journal','focus'].includes(key))&&!Array.isArray(source[key]))){
    invalid('하루결에서 내보낸 전체 JSON을 선택하세요.');
  }
  if(db.prepare('SELECT id FROM focus').get())invalid('먼저 집중을 종료해 주세요.');
  // Validate in a disposable database before touching the user's file.
  const trial=new DatabaseSync(':memory:');
  try {
    trial.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
    replace(trial,source);
  }finally{trial.close()}
  if(file!==':memory:')db.prepare('VACUUM INTO ?').run(file+'.before-restore-'+randomUUID()+'.bak');
  replace(db,source);
  return snapshot();
}
