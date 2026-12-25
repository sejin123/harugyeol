import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync,readFileSync,unlinkSync,rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { start } from '../server.mjs';

function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'hg-account-'));
  const file=join(dir,'fixture.sqlite3');
  t.after(()=>{unlinkSync(file);rmdirSync(dir)});
  return file;
}
test('로컬 HTTP · 재시작 후 내 계획 · 할 일 · 실행 기록과 세션 유지',async t=>{
  const file=fixture(t);
  const listen=()=>start({file,port:0,host:'127.0.0.1'});
  let server=await listen();
  const stop=()=>new Promise(resolve=>server.close(resolve));
  let cookie='';
  async function send(path,body,expected=200){
    const origin='http://127.0.0.1:'+server.address().port;
    const response=await fetch(origin+'/api/'+path,{method:body?'POST':'GET',
      headers:{cookie,origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.equal(response.status,expected);
    const set=response.headers.get('set-cookie');
    if(set){
      assert.ok(set.includes('HttpOnly')&&set.includes('SameSite=Strict'));
      cookie=set.includes('Max-Age=0')?'':set.split(';')[0];
    }
    return response.json();
  }
  try{
    const user={username:'재시작검증',password:randomUUID()};
    await send('auth/register',user,201);
    await send('auth/login',user);
    const task={title:'할 일',priority:2,due_date:'2026-12-25',expected_minutes:10};
    const plan={...task,title:'계획',purpose:'검증',start_date:'2026-12-01',target_date:'2026-12-31',tasks:[task]};
    const {data}=await send('plans',plan,201);
    await send('logs',{task_id:data.tasks[0].id,started_at:'2026-12-25T11:00:00.000Z',actual_minutes:13},201);
    const {serverNow:beforeTime,...before}=await send('snapshot');
    await stop();
    server=await listen();
    const {serverNow:afterTime,...after}=await send('snapshot');
    assert.deepEqual(before,after);
    assert.equal(after.logs[0].task_id,after.tasks[0].id);
    assert.equal(after.tasks[0].plan_id,after.plans[0].id);
    assert.equal(after.summary.actualMinutes,13);
    await send('auth/logout',{});
    await send('snapshot',undefined,401);
    t.diagnostic('임시 SQLite 재개방 · 로그인 유지 200 · 계획 1건 / 할 일 1건 / 실행 1건 13분 · 전체 기록 동일 · 로그아웃 뒤 401');
  }finally{await stop()}
});
test('로컬 HTTP · T06 데이터베이스를 새 계정용으로 열거나 수정하지 않음',async t=>{
  const file=fixture(t);
  const db=new DatabaseSync(file);
  db.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
  db.close();
  const original=readFileSync(file);
  await assert.rejects(start({file,port:0,host:'127.0.0.1'}),/이전 버전/);
  assert.ok(original.equals(readFileSync(file)));
})
