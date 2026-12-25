import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync,readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import '../cloud/build.mjs';
import { snapshot as ownedSnapshot } from '../cloud/diary.mjs';
const {default:worker}=await import('../dist/server/index.js');

// Every test uses a separate in-memory fixture and the built Worker. These
// requests never leave this process. A client keeps only its own current cookie.
function setup(t){
  const sqlite=new DatabaseSync(':memory:');
  t.after(()=>sqlite.close());
  sqlite.exec('PRAGMA foreign_keys=ON');
  for(const file of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort()){
    sqlite.exec(readFileSync('drizzle/'+file,'utf8'));
  }
  const DB={
    prepare(sql){return {sql,params:[],bind(...params){return {...this,params}}}},
    async batch(statements){
      sqlite.exec('BEGIN IMMEDIATE');
      try{
        const rows=statements.map(({sql,params})=>({results:sqlite.prepare(sql).all(...params)}));
        sqlite.exec('COMMIT');
        return rows;
      }catch(e){sqlite.exec('ROLLBACK');throw e}
    }
  };
  function client(){
    let cookie='';
    return async(path,body,method=body?'POST':'GET',expected=200,metadata={})=>{
      const headers={...metadata,'Content-Type':'application/json',Origin:'https://example.test'};
      if(cookie)headers.Cookie=cookie;
      const r=await worker.fetch(new Request('https://example.test/api/'+path,
        {method,headers,body:JSON.stringify(body)}),{DB});
      const set=r.headers.get('set-cookie');
      if(set){
        assert.ok(set.startsWith('__Host-hg_session=')&&set.includes('HttpOnly')&&set.includes('SameSite=Strict')&&
          set.includes('Secure')&&set.includes('Path=/')&&set.includes('Max-Age='));
        cookie=set.includes('Max-Age=0')?'':set.split(';')[0];
      }
      assert.equal(r.headers.get('Cache-Control'),'no-store');
      assert.equal(r.status,expected,method+' '+path+' HTTP '+r.status);
      const value=await r.json();
      if(expected>=400)assert.ok(typeof value.error==='string');
      return value;
    };
  }
  const count=(table,where='1')=>sqlite.prepare('SELECT count(*) n FROM '+table+' WHERE '+where).get().n;
  return {client,sqlite,count,DB};
}
const task={title:'할 일',priority:2,due_date:'2026-12-25',expected_minutes:10};
const plan={...task,purpose:'테스트',start_date:'2026-12-01',target_date:'2026-12-31',tasks:Array(5).fill(task)};
const account=(username='검증용_A')=>({username,password:randomUUID()});
async function signUp(send,user=account()){
  const created=await send('auth/register',user,'POST',201);
  assert.deepEqual(created,{username:user.username});
  await send('auth/login',user);
}
function withoutTime(data){
  const {serverNow,exportedAt,...rest}=data;
  return rest;
}
test('Worker · 등록, 중복, 로그인 실패 응답, 비밀번호 저장 형식, 로그아웃과 만료',async t=>{
  const {client,sqlite,count,DB}=setup(t);
  const send=client(),user=account();
  assert.deepEqual(await send('auth/status'),{username:null});
  for(const path of ['auth/me','snapshot','plans','integrity','report','export','observation']){
    await send(path,undefined,'GET',401);
  }
  await send('plans',plan,'POST',401);
  await send('auth/register',{...user,password:'짧음'},'POST',400);
  await send('auth/register',user,'POST',201);
  await send('auth/me',undefined,'GET',401);
  await send('auth/register',{...user,username:user.username.toLowerCase()},'POST',409);
  await send('auth/register',{...user,username:'검증용_B'},'POST',201);
  const unknown=await send('auth/login',{...user,username:'미등록계정'},'POST',401);
  const incorrect=await send('auth/login',account(),'POST',401);
  assert.deepEqual(unknown,incorrect);
  const rows=sqlite.prepare('SELECT salt,password_hash,iterations FROM hg_users').all();
  assert.equal(rows.length,2);
  for(const row of rows){
    assert.ok(/^[a-f0-9]{32}$/.test(row.salt));
    assert.ok(/^[a-f0-9]{64}$/.test(row.password_hash));
    assert.ok(row.password_hash!==user.password);
    assert.equal(row.iterations,600000);
  }
  assert.ok(rows[0].salt!==rows[1].salt&&rows[0].password_hash!==rows[1].password_hash);
  await send('auth/login',user);
  assert.deepEqual(await send('auth/me'),{username:user.username});
  await send('snapshot');
  const session=sqlite.prepare('SELECT digest,expires_at FROM hg_sessions').get();
  assert.ok(/^[a-f0-9]{64}$/.test(session.digest));
  assert.ok(Math.abs((session.expires_at-Date.now())-7*86400000)<5000);
  assert.ok((await ownedSnapshot(DB,session.digest))?.owner===1);
  await send('auth/logout',{});
  assert.ok((await ownedSnapshot(DB,session.digest))===null);
  assert.equal(count('hg_sessions'),0);
  await send('snapshot',undefined,'GET',401);
  await send('auth/login',user);
  sqlite.exec('UPDATE hg_sessions SET expires_at=0');
  await send('snapshot',undefined,'GET',401);
  await send('auth/me',undefined,'GET',401);
  t.diagnostic('가입 201 · 중복 409 · 미등록/불일치 401/401 동일 문구 · 로그인 200 · 내 기록 200 · 로그아웃 200 · 서버 세션 0개 · DB 세션 조회 존재→없음 · 같은 경로 401 · 만료 401');
  t.diagnostic('PBKDF2-HMAC-SHA256 × 600000 · 무작위 salt 16바이트 · 해시 32바이트 · 같은 비밀번호 2건의 salt/해시는 서로 다름 · 쿠키 Secure/HttpOnly/SameSite=Strict · DB에 세션 요약값만 저장');
});
test('Worker · 두 사용자의 목록, 상세, 변경, 복원, 내보내기와 계정 삭제 범위',async t=>{
  const {client,sqlite,count}=setup(t);
  const a=client(),b=client(),aUser=account(),bUser=account('검증용_B');
  await signUp(a,aUser);
  await signUp(b,bUser);
  const root=await a('plans',plan,'POST',201);
  assert.equal(root.id,1);
  assert.equal(root.data.tasks.length,5);
  await a('plans/1',{...plan,title:'수정'},'PATCH');
  await a('tasks/1',{status:'done'},'PATCH');
  await a('tasks/1',{status:'done'},'PATCH');
  for(let i=1;i<4;i++)await a('logs',{task_id:i,started_at:'2026-12-23T11:00:00.000Z',actual_minutes:15},'POST',201);
  await a('reviews',{plan_id:1,improvement:'기록'},'POST',201);
  await a('plans',{...plan,source_review_id:1},'POST',201);
  await a('journal',{day:'2026-12-23',mood:4,line:'검증 일기'},'POST',201);
  const f=await a('focus',{action:'start',task_id:4},'POST',201);
  const observation=(await a('observation/start',{question:'기록은 어떻게 달라질까?',rule:'집중 시간 지키기'})).data.observation;
  assert.equal(observation.days.length,0);
  assert.equal((await b('snapshot')).observation,null);
  for(const resource of ['plans','tasks','versions','completions','logs','reviews','journal','focus']){
    assert.ok((await a(resource)).length>0);
    assert.deepEqual(await b(resource),[]);
    assert.equal((await a(resource+'/1')).id,1);
    await b(resource+'/1',undefined,'GET',404);
  }
  await a('focus',{action:'finish',started_at:f.data.focus[0].started_at},'POST',201);
  const second=await b('plans',{...plan,title:'다른 계정의 계획'},'POST',201);
  assert.notEqual(root.id,second.id);
  await b('plans/1',plan,'PATCH',404);
  await b('plans/1',{},'DELETE',404);
  await b('tasks',{...task,plan_id:root.id},'POST',400);
  await b('journal',{day:'2026-12-23',mood:3,line:'다른 계정의 일기'},'POST',201);
  const bData=withoutTime(await b('export'));
  const backup=await a('export');
  assert.equal(backup.reviews[0].actual_minutes,45);
  assert.equal(backup.completions.length,1);
  assert.deepEqual(backup.observation,observation);
  const raw=JSON.stringify(backup);
  assert.ok(!raw.includes('다른 계정')&&!raw.includes(aUser.password)&&!raw.includes(aUser.username));
  assert.ok(!/username|password|user_id|salt|digest|session|cookie|token/i.test(raw));
  assert.ok(!JSON.stringify(bData).includes('검증 일기'));
  await a('tasks/1',{},'DELETE');
  await a('import',{confirm:true,backup:{...backup,observation:null}});
  assert.deepEqual(withoutTime(await a('snapshot')),withoutTime(backup));
  assert.ok((await a('integrity')).ok);
  assert.ok(count('hg_restore_copy','user_id=1')>0);
  assert.equal(count('hg_restore_copy','user_id=2'),0);
  const invalid=structuredClone(backup);
  invalid.logs[0].task_id=second.data.tasks[0].id;
  await a('import',{confirm:true,backup:invalid},'POST',400);
  const duplicate=structuredClone(backup);
  duplicate.tasks.push(duplicate.tasks[0]);
  await a('import',{confirm:true,backup:duplicate},'POST',409);
  assert.deepEqual(withoutTime(await a('snapshot')),withoutTime(backup));
  const legacy={...backup,appVersion:'2.0'};
  delete legacy.observation;
  await a('import',{confirm:true,backup:legacy});
  assert.deepEqual(withoutTime(await a('snapshot')),withoutTime(backup));
  assert.deepEqual(withoutTime(await b('snapshot')),bData);
  await a('auth/account',{password:randomUUID()},'DELETE',403);
  await a('focus',{action:'start',task_id:4},'POST',201);
  await a('auth/account',{password:aUser.password},'DELETE');
  await a('snapshot',undefined,'GET',401);
  for(const {name} of sqlite.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name GLOB 'hg_*'").all()){
    assert.equal(count(name,(name==='hg_users'?'id':'user_id')+'=1'),0,name);
  }
  assert.deepEqual(withoutTime(await b('snapshot')),bData);
  assert.equal(count('plans'),0);
  assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);
  t.diagnostic('동일한 상세 경로 · 소유자 200 / 다른 회원 404 (8종) · 다른 회원의 수정/삭제 404/404 · 목록과 JSON 분리 · 인증 필드 없음');
  t.diagnostic('계정별 복원 200 · 잘못된 연결 400 · 중복 원자적 취소 409 · 기존 관찰 보존 · 탈퇴 재인증 403/200 · 해당 회원·세션·기록·복원 사본 0개 · 다른 회원 불변');
});
test('Worker · 비밀번호 변경 시 여러 기기 세션 종료',async t=>{
  const {client,count}=setup(t);
  const a=client(),device=client(),user=account();
  await signUp(a,user);
  await device('auth/login',user);
  assert.equal(count('hg_sessions'),2);
  const newPassword=randomUUID();
  await a('auth/password',{password:randomUUID(),newPassword},'POST',403);
  await a('auth/password',{password:user.password,newPassword});
  assert.equal(count('hg_sessions'),0);
  await a('auth/me',undefined,'GET',401);
  await device('snapshot',undefined,'GET',401);
  await a('auth/login',user,'POST',401);
  await a('auth/login',{username:user.username,password:newPassword});
  t.diagnostic('변경 재인증 403/200 · 세션 2개 → 0개 · 두 기기 401/401 · 이전/새 비밀번호 로그인 401/200');
});
test('Worker · 동시 완료 요청에도 유효한 완료 기록은 하나',async t=>{
  const {client}=setup(t);
  const send=client();
  await signUp(send);
  await send('plans',plan,'POST',201);
  const results=await Promise.allSettled([1,2].map(()=>send('tasks/1',{status:'done'},'PATCH')));
  assert.ok(results.some(r=>r.status==='fulfilled'));
  for(const result of results)if(result.status==='rejected')assert.match(result.reason.message,/HTTP 409/);
  assert.equal((await send('snapshot')).completions.length,1);
});


test('Worker · 두 계정 양방향 계획 권한 · 본문, 쿼리, X-User-Id 헤더와 무관한 서버 기준 소유자 확인',async t=>{
  const {client}=setup(t);
  const a=client(),b=client();
  await signUp(a,account('임시회원A'));
  await signUp(b,account('임시회원B'));
  const doc={...plan,tasks:[task]};
  const A=await a('plans',{...doc,title:'첫 계획',user_id:2},'POST',201);
  const B=await b('plans',{...doc,title:'둘째 계획',user_id:1},'POST',201);
  assert.deepEqual([A.id,B.id],[1,10000001]);
  const captures=async()=>Promise.all([a,b].map(async send=>withoutTime(await send('snapshot'))));
  const cases=[[a,A,B,'첫 계획',2],[b,B,A,'둘째 계획',1]];
  for(const [send,own,other,title,otherOwner] of cases){
    const metadata={'X-User-Id':String(otherOwner)};
    assert.equal((await send('plans/'+own.id)).title,title);
    assert.deepEqual((await send('plans?user_id='+otherOwner,undefined,'GET',200,metadata)).map(p=>p.title),[title]);
    await send('plans/'+own.id,{...doc,title:title+' 수정'},'PATCH');
    const before=await captures();
    await send('plans/'+other.id,undefined,'GET',404,metadata);
    await send('plans/'+other.id,doc,'PATCH',404,metadata);
    await send('plans/'+other.id,{},'DELETE',404,metadata);
    assert.deepEqual(await captures(),before);
    assert.equal((await send('plans/'+own.id)).title,title+' 수정');
  }
  for(const [send,own,other] of cases){
    assert.equal((await send('plans/'+own.id,{},'DELETE')).data.summary.planCount,0);
    assert.equal((await send('plans/'+own.id,{restore:true},'PATCH')).data.summary.planCount,1);
    t.diagnostic('계획 #'+own.id+' 본인 조회/수정/삭제 200/200/200 · 상대 계획 #'+other.id+
      ' 조회/수정/삭제 404/404/404 · 두 회원 각각 계획 1건, 할 일 1건 · 거절 전후 전체 내용 동일');
  }
  t.diagnostic('요청 본문 및 쿼리의 user_id와 X-User-Id 헤더와 무관하게 서버가 현재 로그인한 회원을 기준으로 등록과 목록을 처리함');
});
test('Worker · PBKDF2 실행 환경이 100000회까지만 지원하면 계정에 해당 설정을 보관',async t=>{
  const {client,sqlite}=setup(t);
  const send=client(),derive=crypto.subtle.deriveBits.bind(crypto.subtle);
  t.mock.method(crypto.subtle,'deriveBits',(algorithm,...args)=>{
    if(algorithm.name==='PBKDF2'&&algorithm.iterations>100000)
      throw new DOMException('PBKDF2 iteration count exceeds runtime limit','NotSupportedError');
    return derive(algorithm,...args);
  });
  await signUp(send);
  assert.equal(sqlite.prepare('SELECT iterations FROM hg_users').get().iterations,100000);
  await send('snapshot');
});
