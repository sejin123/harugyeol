import { test } from 'node:test';
import assert from 'node:assert/strict';
import { start } from '../server.mjs';
import { compareObservation, observationNotes, observationPage } from '../static/observation.js';

// Test-only clock. No external host, live account, real files, or client date overrides.
test('isolated diary: five dated confirmations, one rule change, comparison and export',async t=>{
  const instant=(day,time='20:00')=>Date.parse('2031-03-0'+day+'T'+time+':00+09:00');
  t.mock.timers.enable({apis:['Date'],now:instant(1,'08:00')});
  const server=await start({host:'127.0.0.1',port:0,file:':memory:'});
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port+'/api/';
  let cookie='';
  async function send(path,body,expected=200){
    const response=await fetch(base+path,{
      method:body?'POST':'GET',headers:{'Content-Type':'application/json',cookie},
      body:body?JSON.stringify(body):undefined
    });
    if(response.headers.has('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
    const data=await response.json();
    assert.equal(response.status,expected,path+' '+(data.error||response.status));
    return data;
  }
  const account={username:'qa_observation',password:crypto.randomUUID()};
  await send('auth/register',account,201);
  await send('auth/login',account);
  const initial={question:'관찰용 테스트 질문입니다.',rule:'첫 활동 25분을 계획한다.'};
  await send('observation/start',initial);
  const task={title:'비공개 할 일',priority:2,due_date:'2031-03-07',expected_minutes:25};
  const {data}=await send('plans',{...task,start_date:'2031-03-01',target_date:task.due_date,purpose:'비공개 목표',tasks:[task]},201);
  const times=[21,30,17,21,24];
  const days=[1,2,4,5,6];
  for(const [index,day] of days.entries()){
    t.mock.timers.setTime(instant(day));
    await send('logs',{task_id:data.tasks[0].id,started_at:new Date(instant(day,'10:00')).toISOString(),
      actual_minutes:times[index],note:'비공개 메모'},201);
    const {data:updated}=await send('observation/day',{});
    assert.equal(updated.observation.days.length,index+1);
    await send('observation/day',{},400);
    if(index===1){
      t.mock.timers.setTime(instant(day,'20:02'));
      const update={rule:'첫 활동 15분을 계획한다.',reason:'테스트용 사유'};
      const {data:{observation:o}}=await send('observation/change',update);
      assert.deepEqual(o.change.references.map(r=>r.minutes),times.slice(0,2));
      assert.ok(o.days[1].confirmed_at<o.change.changed_at);
      await send('observation/change',update,400);
    }
  }
  const backup=await send('export');
  const o=backup.observation;
  assert.ok(o.change.changed_at<o.days[2].confirmed_at);
  assert.deepEqual(o.days.map(day=>day.date),days.map(day=>'2031-03-0'+day));
  assert.deepEqual(o.days.map(day=>day.minutes),times);
  assert.deepEqual(o,await send('observation'));
  assert.equal(backup.logs.length,5);
  const comparison=compareObservation(o.days);
  assert.equal(comparison.before.total,51);
  assert.equal(comparison.after.total,62);
  assert.equal(comparison.all.total,113);
  assert.equal(comparison.all.average,22.6);
  const html=observationPage(backup);
  assert.match(html,/113/);
  assert.match(html,/22\.6/);
  assert.match(html,/-4\.8/);
  const notes=observationNotes(o);
  assert.deepEqual(notes.map(n=>n.key),['start','day1','day2','change','day3','day4','day5','result']);
  assert.doesNotMatch(JSON.stringify(notes),/비공개|qa_observation/);
  assert.ok(!JSON.stringify(backup).includes(account.password));
  await send('auth/logout',{});
  await send('export',undefined,401);
});
