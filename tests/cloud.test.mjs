import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync,readdirSync } from 'node:fs';
import '../cloud/build.mjs';
const {default:worker}=await import('../dist/server/index.js');

// Local SQLite adapter verifies the built Worker with atomic batches.
function setup(){
  const sqlite=new DatabaseSync(':memory:');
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
  const request=(path,body,method=body?'POST':'GET')=>worker.fetch(new Request('https://example.test/api/'+path,
    {method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),{DB});
  return {request,sqlite};
}
const task={title:'할 일',priority:2,due_date:'2026-12-25',expected_minutes:10};
const plan={...task,purpose:'테스트',start_date:'2026-12-01',target_date:'2026-12-31',tasks:Array(5).fill(task)};
test('published bundle: diary, export, restore and integrity',async()=>{
  const {request,sqlite}=setup();
  async function send(path,body,method){
    const r=await request(path,body,method);
    const v=await r.json();
    assert.ok(r.ok,v.error);
    return v;
  }
  assert.equal((await send('snapshot')).summary.planCount,0);
  const root=await send('plans',plan);
  assert.equal(root.id,1);
  assert.equal(root.data.tasks.length,5);
  await send('plans/1',{...plan,title:'수정'},'PATCH');
  await send('tasks/1',{status:'done'},'PATCH');
  await send('tasks/1',{status:'done'},'PATCH');
  for(let i=1;i<4;i++)await send('logs',{task_id:i,started_at:'2026-12-23T11:00:00.000Z',actual_minutes:15});
  await send('reviews',{plan_id:1,improvement:'기록'});
  await send('plans',{...plan,source_review_id:1});
  await send('journal',{day:'2026-12-23',mood:4,line:'기록'});
  const f=await send('focus',{action:'start',task_id:4});
  await send('focus',{action:'finish',started_at:f.data.focus[0].started_at});
  const backup=await send('export');
  assert.equal(backup.reviews[0].actual_minutes,45);
  assert.equal(backup.completions.length,1);
  await send('tasks/1',{},'DELETE');
  await send('import',{confirm:true,backup});
  const {exportedAt,...expected}=backup;
  assert.deepEqual(await send('snapshot'),expected);
  assert.ok((await send('integrity')).ok);
  assert.ok(sqlite.prepare('SELECT COUNT(*) n FROM pds_restore_copy').get().n>0);
  sqlite.close();
});
test('published bundle: stale writers cannot overwrite a newer completion',async()=>{
  const {request,sqlite}=setup();
  await request('plans',plan);
  const results=await Promise.all([1,2].map(()=>request('tasks/1',{status:'done'},'PATCH')));
  assert.ok(results.some(r=>r.ok));
  assert.equal((await (await request('snapshot')).json()).completions.length,1);
  sqlite.close();
});
