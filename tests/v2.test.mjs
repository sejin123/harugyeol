import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../store.mjs';
import { aggregate } from '../static/metrics.js';
import { growth, analyze, timeline, requirements } from '../static/insights.js';
import { elapsed } from '../static/days.js';
import { mkdtempSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const task={title:'검증용',priority:2,due_date:'2028-01-31',expected_minutes:10};
const plan={...task,start_date:'2028-01-01',target_date:'2028-08-01',purpose:'검증',tasks:[task]};
const log={task_id:1,started_at:'2028-01-31T03:00:00.000Z',actual_minutes:12,reason:'대기'};
function fresh(file=':memory:'){
  const s=openStore(file);
  s.change('POST','plans',null,plan);
  return s;
}
test('매일, 매주, 매월 반복의 종료일 및 윤년 월말 보정',()=>{
  for(const [repeat_rule,until,expected] of [['monthly','2028-03-31',['01-31','02-29','03-31']],['weekly','2028-02-13',['01-31','02-07']],['daily','2028-02-02',['01-31','02-01','02-02']]]){
    const s=fresh();
    s.change('POST','tasks',null,{...task,plan_id:1,repeat_rule,repeat_until:'2028-01-31'});
    s.change('POST','tasks',null,{...task,plan_id:1,repeat_rule,repeat_until:until});
    assert.deepEqual(s.snapshot().tasks.slice(2).map(t=>t.due_date.slice(5)),expected);
    assert.throws(()=>s.change('POST','tasks',null,{...task,plan_id:1,repeat_rule,repeat_until:'2027-01-01'}));
    s.close();
  }
});
test('타이머 재시작과 멈춤, 종료 재전송 거부, 연결된 작업 보호',()=>{
  const file=join(mkdtempSync(join(tmpdir(),'hg-timer-')),'qa.db');
  let s=fresh(file);
  const timer=(action,started_at)=>s.change('POST','focus',null,{action,task_id:1,started_at});
  timer('start');
  const {started_at}=s.snapshot().focus[0];
  assert.throws(()=>timer('start'));
  assert.throws(()=>s.change('DELETE','plans',1,{}));
  assert.throws(()=>s.change('DELETE','tasks',1,{}));
  timer('pause',started_at);
  const paused=s.snapshot().focus[0];
  assert.equal(elapsed(paused,Date.now()+200000),paused.elapsed_ms);
  s.close();
  s=openStore(file);
  assert.deepEqual(s.snapshot().focus[0],paused);
  timer('resume',started_at);
  timer('finish',started_at);
  assert.throws(()=>timer('finish',started_at));
  assert.equal(s.snapshot().logs.length,1);
  assert.equal(s.snapshot().focus.length,0);
  assert.equal(s.check().ok,true);
  s.close();
});
test('단계 이동, 휴지통과 복원, 성장 점수, 추세와 막힘 분석',()=>{
  const s=fresh();
  const step=status=>s.change('PATCH','tasks',1,{status});
  step('doing');step('done');step('done');
  s.change('POST','logs',null,log);
  s.change('POST','journal',null,{day:'2028-01-31',mood:3,line:'일기'});
  s.change('POST','journal',null,{day:'2028-01-31',mood:5,line:'일기 수정'});
  const d=s.snapshot(),m=aggregate(d,1);
  assert.equal(d.journal.length,1);
  assert.equal(growth(d,'2028-02-01').xp,30);
  assert.equal(growth(d,'2028-02-01').streak,1);
  assert.deepEqual(analyze(m).common,[['대기',1]]);
  assert.equal(analyze(m).accuracy,100);
  assert.equal(timeline(d,1,'2028-01-31','month').activeMinutes,12);
  assert.equal(timeline(d,1,'2028-01-31','week').slots[0].rate,100);
  assert.equal(requirements(d,1)[1][1],1);
  for(const key of ['plans','tasks','logs']){
    s.change('DELETE',key,1,{});
    assert.equal(s.snapshot().summary.actualMinutes,0);
    s.change('PATCH',key,1,{restore:true});
    assert.equal(s.snapshot().summary.actualMinutes,12);
  }
  step('doing');assert.equal(s.snapshot().summary.completedTaskCount,0);
  s.close();
});
test('전체 백업 재입력과 직전 자동 백업, 잘못된 복원 원자성',()=>{
  const dir=mkdtempSync(join(tmpdir(),'hg-restore-'));
  const s=fresh(join(dir,'qa.db'));
  s.change('POST','logs',null,log);
  s.change('POST','reviews',null,{plan_id:1,improvement:'검증'});
  s.change('POST','plans',null,{...plan,source_review_id:1});
  const original=s.snapshot();
  for(const edit of [x=>x.logs[0].task_id=999,x=>x.tasks[0].due_date='2028-02-31',x=>x.tasks[0].status='done',
    x=>x.logs[0].actual_minutes=999,x=>x.journal=[{id:1}]]){
    const bad=structuredClone(original);
    edit(bad);
    assert.throws(()=>s.importData(bad));
    assert.deepEqual(s.snapshot(),original);
  }
  s.change('DELETE','logs',1,{});
  s.importData(JSON.parse(JSON.stringify(original)));
  assert.deepEqual(s.snapshot(),original);
  const copy=readdirSync(dir).find(n=>n.endsWith('.bak'));
  assert.ok(copy);
  const old=openStore(join(dir,copy));
  assert.equal(old.snapshot().summary.actualMinutes,0);
  old.close();
  s.close();
});
