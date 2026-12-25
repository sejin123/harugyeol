import { aggregate, seoulDay } from './static/metrics.js';
import { elapsed, occurrence, recurrence } from './static/days.js';

export class InputError extends Error {}
const fail = message => {throw new InputError(message);};
function text(value, limit=120, required=false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) {
    fail(`입력 내용을 확인해 주세요. 최대 ${limit}자까지 저장할 수 있어요.`);
  }
  return value;
}
function number(value,min=0,max=999999) {
  if (!Number.isSafeInteger(value) || value<min || value>max) fail(`${min}~${max} 사이의 정수로 입력해 주세요.`);
  return value;
}
function date(d) {
  if (typeof d!=='string'|| !/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(Date.parse(d)) ||
     new Date(d).toISOString().slice(0,10)!==d) fail('올바른 날짜를 입력해 주세요.');
  return d;
}
function interval(start,end){
  if(start && end && start>end) fail('시작일이 종료일보다 늦어요.');
}


export function summarize(data){
    const m=aggregate(data);
    data.summary={planCount:data.plans.filter(p=>!p.deleted_at).length,taskCount:m.total,completedTaskCount:m.done,
      logCount:m.logs.length,expectedMinutes:m.expected,actualMinutes:m.actual,lateCount:m.late,
      blockedCount:m.blocked,differenceMinutes:m.delta};
    return data;
  }

// The legacy SQLite test/conversion store has no owner. HTTP requests always
// supply a server-resolved owner and use the composite keys in 0002_accounts.
export function commands(state, run, owner){
  const scoped=owner!==undefined;
  const table=name=>scoped?'hg_'+name:name;
  const lastId={};
  if(scoped){
    if(!Number.isSafeInteger(owner)||owner<1)throw new Error('Invalid owner');
    // Keep imported record IDs stable. Fresh accounts start in separate ranges.
    for(const [key,name] of Object.entries({plans:'plans',versions:'plan_versions',tasks:'tasks',logs:'execution_logs',
      completions:'completions',reviews:'reviews',journal:'journal'})){
      lastId[name]=state[key].reduce((n,row)=>Math.max(n,row.id),(owner-1)*10000000);
    }
  }
  function insert(name,columns,...values){
    let id;
    if(scoped){
      id=name==='focus'?1:number(++lastId[name],1,Number.MAX_SAFE_INTEGER);
      columns='user_id,id,'+columns;
      values.unshift(owner,id);
    }else if(name==='focus'){
      columns='id,'+columns;
      values.unshift(1);
    }
    const result=run(`INSERT INTO ${table(name)}(${columns}) VALUES(${values.map(()=>'?').join(',')})`,...values);
    return scoped?id:result.lastInsertRowid;
  }
  function modify(name,set,where,...values){
    const op=set?`UPDATE ${table(name)} SET ${set}`:`DELETE FROM ${table(name)}`;
    if(scoped)values.push(owner);
    run(`${op} WHERE (${where})`+(scoped?' AND user_id=?':''),...values);
  }
  function active(key,id){
    number(id,1,Number.MAX_SAFE_INTEGER);
    return state[key].find(r=>r.id===id&&!r.deleted_at);
  }
  function duplicate(taskId,stamp,except){
    return state.logs.some(l=>l.task_id===taskId && l.started_at===stamp && !l.deleted_at && l.id!==except);
  }
  function getPlan(id){
    return active('plans',id) || fail('휴지통에서 계획을 먼저 복원하세요.');
  }
  function getTask(id){
    const task=active('tasks',id) ||
      fail('할 일을 찾을 수 없습니다. 새로고침해 주세요.');
    getPlan(task.plan_id);
    return task;
  }
  function taskValues(d){
    return [text(d.title,120,true),date(d.due_date),number(d.priority,1,3),text(d.tag,40),number(d.expected_minutes)];
  }
  function insertTask(planId,d,stamp){
    if(!d || typeof d!=='object') fail('할 일을 확인해 주세요.');
    const rule=d.repeat_rule||null,until=rule?date(d.repeat_until):null;
    if(rule && !Object.hasOwn(recurrence,rule))fail('반복 주기를 확인하세요.');
    const values=taskValues(d);
    let first=null;
    if(rule && until<values[1])fail('반복 종료일을 마감일 이후로 설정하세요.');
    for(let i=0; ;i++){
      const due=i?occurrence(values[1],rule,i):values[1];
      if(i && due>until) break;
      if(i>=366)fail('한 번에 최대 366개까지 반복할 수 있습니다.');
      const key=insert('tasks','plan_id,title,due_date,priority,tag,expected_minutes,created_at,updated_at,series_id,repeat_rule,repeat_until',planId,values[0],due,...values.slice(2),
        stamp,stamp,first,rule,until);
      first??=key;
      if(!rule || due===until) break;
    }
    return first;
  }
  function write(method,resource,id,d){
    const stamp=new Date().toISOString();
    const post=method==='POST' && id===null, patch=method==='PATCH' && id, remove=method==='DELETE' && id;
    if(!d || typeof d!=='object' || Array.isArray(d)) fail('요청을 확인해 주세요.');
    if(post && resource==='journal'){
      const existing=state.journal.find(j=>j.day===d.day);
      const fields=[number(d.mood,1,5),text(d.line,250,true),stamp];
      if(!existing)return insert('journal','day,mood,line,updated_at',date(d.day),...fields);
      modify('journal','mood=?,line=?,updated_at=?','id=?',...fields,existing.id);
      return existing.id;
    }
    if(remove && resource==='journal'){
      modify('journal',null,'id=?',id);
      return id;
    }
    if(post && resource==='focus'){
      const f=state.focus[0];
      if(d.action==='start'){
        if(f)fail('이미 집중 중입니다. 새로고침해 주세요.');
        const t=getTask(d.task_id);
        if(t.status==='done')fail('완료한 할 일은 다시 열고 시작해 주세요.');
        insert('focus','task_id,started_at,running_since,elapsed_ms',t.id,stamp,stamp,0);
        modify('tasks','doing=1,updated_at=?','id=?',stamp,t.id);
        return t.id;
      }
      if(!f||f.started_at!==d.started_at)fail('타이머가 변경됐어요. 새로고침해 주세요.');
      const ms=elapsed(f,Date.parse(stamp));
      if(d.action==='pause' && f.running_since)modify('focus','running_since=NULL,elapsed_ms=?','id=1',ms);
      else if(d.action==='resume' && !f.running_since)modify('focus','running_since=?','id=1',stamp);
      else if(d.action==='cancel')modify('focus',null,'id=1');
      else if(d.action==='finish'){
        const seconds=Math.max(1,Math.floor(ms/1000));
        insert('execution_logs','task_id,started_at,ended_at,actual_minutes,note,reason,created_at,updated_at,focus_seconds',f.task_id,f.started_at,stamp,Math.ceil(seconds/60),text(d.note,1500),text(d.reason,500),stamp,stamp,seconds);
        modify('focus',null,'id=1');
      }else fail('현재 타이머 상태를 확인하세요.');
      return f.task_id;
    }
    if(patch && d.restore===true){
      const table=({plans:'plans',tasks:'tasks',logs:'execution_logs'})[resource];
      if(!table)fail('복원할 수 없는 항목입니다.');
      const row=state[resource].find(r=>r.id===id && r.deleted_at);
      if(!row)fail('이미 복원된 항목입니다.');
      if(resource==='tasks')getPlan(row.plan_id);
      if(resource==='logs'){
        getTask(row.task_id);
        if(duplicate(row.task_id,row.started_at))fail('같은 시각에 기록이 있어요. 먼저 해당 기록의 시간을 수정하세요.');
      }
      modify(table,'deleted_at=NULL,updated_at=?','id=?',stamp,id);
      return id;
    }
    if(remove && resource==='plans'){
      getPlan(id);
      if(state.focus.some(f=>state.tasks.some(t=>t.id===f.task_id && t.plan_id===id)))fail('먼저 집중을 종료하세요.');
      modify('plans','deleted_at=?,updated_at=?','id=?',stamp,stamp,id);
      return id;
    }
    if(resource==='plans' && (post || patch)){
      const fields=[text(d.title,120,true),date(d.start_date),date(d.target_date),number(d.priority,1,3),
        text(d.purpose,500,true),number(d.expected_minutes)];
      interval(d.start_date,d.target_date);
      if(patch){
        const old=getPlan(id);
        const cols='title,start_date,target_date,priority,purpose,expected_minutes,source_review_id,created_at,updated_at';
        insert('plan_versions','plan_id,'+cols+',archived_at',id,...cols.split(',').map(k=>old[k]),stamp);
        modify('plans','title=?,start_date=?,target_date=?,priority=?,purpose=?,expected_minutes=?,updated_at=?','id=?',...fields,stamp,id);
        return id;
      }
      const source=d.source_review_id ?? null;
      if(source!==null){
        if(!active('reviews',source)) fail('회고가 없습니다.');
        if(state.plans.some(p=>p.source_review_id===source)) fail('이미 다음 계획으로 이어진 회고입니다.');
      }
      const pid=insert('plans','title,start_date,target_date,priority,purpose,expected_minutes,source_review_id,created_at,updated_at',
        ...fields,source,stamp,stamp);
      if(d.tasks!==undefined && (!Array.isArray(d.tasks)||d.tasks.length>50)) fail('한 번에 50개까지 추가할 수 있어요.');
      for(const t of d.tasks ?? []) insertTask(pid,t,stamp);
      return pid;
    }
    if(resource==='tasks'){
      if(post) return insertTask(getPlan(d.plan_id).id,d,stamp);
      const t=getTask(id);
      if((remove||d.status!==undefined)&&state.focus.some(f=>f.task_id===id))fail('먼저 집중을 종료하세요.');
      if(remove){
        modify('tasks','deleted_at=?,updated_at=?','id=?',stamp,stamp,id);
      } else if(patch && d.status!==undefined){
        if(!['done','todo','doing'].includes(d.status)) fail('잘못된 완료 상태입니다.');
        const done=d.status==='done';
        if(done && t.status!=='done')insert('completions','task_id,completed_at',id,stamp);
        if(!done && t.status==='done')modify('completions','reopened_at=?','task_id=? AND reopened_at IS NULL',stamp,id);
        modify('tasks','status=?,doing=?,updated_at=?','id=?',done?'done':'todo',Number(d.status==='doing'),stamp,id);
      } else if(patch){
        modify('tasks','title=?,due_date=?,priority=?,tag=?,expected_minutes=?,updated_at=?','id=?',
          ...taskValues(d),stamp,id);
      } else fail('요청을 확인해 주세요.');
      return id;
    }
    if(resource==='logs'){
      const previous=id && active('logs',id);
      if(!post && !previous) fail('기록을 찾을 수 없습니다.');
      if(remove){
        modify('execution_logs','deleted_at=?,updated_at=?','id=?',stamp,stamp,id);
        return id;
      }
      const task=getTask(d.task_id);
      if(previous?.focus_seconds){
        modify('execution_logs','note=?,reason=?,updated_at=?','id=?',text(d.note,1500),text(d.reason,500),stamp,id);
        return id;
      }
      if(previous && getTask(previous.task_id).plan_id!==task.plan_id) fail('같은 계획의 할 일을 선택해 주세요.');
      if(typeof d.started_at!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:00(?:\.000)?Z$/.test(d.started_at)
        || !Number.isFinite(Date.parse(d.started_at))) fail('시작 시각을 확인해 주세요.');
      const started=new Date(d.started_at).toISOString();
      if(started!==d.started_at.replace(/:00Z$/,':00.000Z')) fail('시작 시각을 확인해 주세요.');
      const minutes=number(d.actual_minutes,1,1440);
      const ended=new Date(Date.parse(started)+minutes*60000).toISOString();
      if(duplicate(task.id,started,id)) fail('같은 할 일에 같은 시작 시각의 기록이 있어요.');
      const fields=[task.id,started,ended,minutes,text(d.note,1500),text(d.reason,500)];
      if(post) return insert('execution_logs','task_id,started_at,ended_at,actual_minutes,note,reason,created_at,updated_at',...fields,stamp,stamp);
      if(patch){
        modify('execution_logs','task_id=?,started_at=?,ended_at=?,actual_minutes=?,note=?,reason=?, updated_at=?','id=?',...fields,stamp,id);
        return id;
      }
    }
    if(resource==='reviews' && post){
      const pid=getPlan(d.plan_id).id, start=d.start_date?date(d.start_date):null,end=d.end_date?date(d.end_date):null;
      interval(start,end);
      const today=seoulDay(stamp),m=aggregate(state,pid,start,end,today);
      return insert('reviews','plan_id,start_date,end_date,as_of,task_count,done_count,late_count,blocked_count,expected_minutes,actual_minutes,note,improvement,created_at',
        pid,start,end,today,m.total,m.done,m.late,m.blocked,m.expected,m.actual,text(d.note,1500),
        text(d.improvement,500,true),stamp);
    }
    fail('지원하지 않는 요청입니다.');
  }

  return write;
}
