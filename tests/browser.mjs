// This runs only on a fresh QA database. Never point this script at the user's store.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { start } from '../server.mjs';
import { seoulDay } from '../static/metrics.js';
const {chromium}=createRequire(import.meta.url)('playwright-core');
const dir=await mkdtemp(join(tmpdir(),'harugyeol-ui-'));
const dest=process.env.PDS_EVIDENCE||dir;
await mkdir(dest,{recursive:true});
const file=join(dir,'qa.sqlite3');
let server=await start({port:0,file,host:'127.0.0.1'});
const port=server.address().port;
const url='http://127.0.0.1:'+port;
const shutdown=()=>new Promise(ok=>server.close(ok));
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
const ctx=await browser.newContext({timezoneId:'America/Los_Angeles',viewport:{width:1440,height:980},acceptDownloads:true});
const page=await ctx.newPage();
page.setDefaultTimeout(4200);
const errors=[],dialogs=[],consoleMessages=[],responses=[];
page.on('pageerror',err=>errors.push(err.message));
page.on('dialog',async d=>{dialogs.push(d.type());await d.dismiss()});
page.on('console',m=>{
  consoleMessages.push(m.text());
  if(m.type()==='error')errors.push('console error');
});
page.on('response',r=>{
  if(!r.url().startsWith(url+'/'))errors.push('external request');
  if(!r.ok())errors.push('HTTP '+r.status());
  if(!r.headers()['content-disposition'])responses.push(r.text().catch(()=>null));
});
async function shot(name){
  await $('#toast').waitFor({state:'hidden',timeout:5000});
  await page.screenshot({path:join(dest,name+'.png'),fullPage:!await $('dialog').isVisible()});
}
const $=s=>page.locator(s);
const click=act=>$('[data-act="'+act+'"]').first().click();
const fill=(name,val)=>$('dialog [name="'+name+'"]').fill(String(val));
async function submit(){
  await $('dialog [type=submit]').click();
  await $('dialog').waitFor({state:'hidden'});
}
async function snapshot(){
  const {serverNow,...data}=await (await ctx.request.get(url+'/api/snapshot')).json();
  assert.ok(serverNow);
  return data;
}
async function fit(width){
  await page.setViewportSize({width,height:width>900?980:844});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  assert.ok(overflow<=1,'overflow '+width+' '+overflow);
}
const marker='<script>window.displayTest=1</script>';
try {
  await page.goto(url);
  await $('#authForm').waitFor();
  assert.equal(await $('#diary').isVisible(),false);
  const credentials={username:'하루결테스트',password:randomUUID()};
  for(const action of ['register','login']){
    const response=await ctx.request.post(url+'/api/auth/'+action,{data:credentials});
    assert.ok(response.ok());
  }
  await page.reload();
  await $('#page h1').waitFor();
  assert.equal((await snapshot()).plans.length,0);
  await shot('01-start');
  for (const w of [320,390,768,1024,1440]){await fit(w);if(w===390)await shot('02-mobile')}
  console.log('PASS fresh DB, login gate, responsive widths');
  await click('newPlan');
  await fit(390);
  await shot('08-form-mobile');
  await fit(1440);
  await fill('title','검증용 · 다이어리 기능 확인');
  await fill('purpose','검증 DB에서 기록과 회고가 일치하는지 확인한다.');
  await fill('expected_minutes',150);
  await fill('bulk','계획 작성 확인\n할 일 연결 확인\n실행 기록 확인\n회고 작성 확인\n내보내기 확인');
  await fill('perTask',30);
  await submit();
  await $('h1').filter({hasText:'검증용'}).waitFor();
  assert.equal(await $('.task').count(),5);
  await click('editPlan');
  await fill('title','검증용 · 다이어리 기능 점검');
  await submit();
  await click('history');
  assert.match(await $('dialog').innerText(),/다이어리 기능 확인/);
  await $('dialog button[aria-label="닫기"]').click();
  await click('editTask');
  await fill('tag','모바일');
  await submit();
  await $('#query').fill('모바일');
  assert.equal(await $('.task').count(),1);
  await $('#query').fill('');
  for (const id of [1,2]) {
    await $('[data-act="toggle"][data-id="'+id+'"]').dblclick();
    await $('#task-'+id+'.done').waitFor();
  }
  for(const id of [1,2,3]){
    await $('[data-act="record"][data-id="'+id+'"]').click();
    await fill('local',seoulDay()+'T0'+id+':15');
    await fill('actual_minutes',10*id);
    await fill('note',id===3?marker:'검증용 실행 '+id);
    if(id===2)await fill('reason','검증용 대기');
    await submit();
  }
  const before=await snapshot();
  assert.equal(before.summary.actualMinutes,60);
  assert.equal(before.summary.completedTaskCount,2);
  assert.equal(before.completions.length,2);
  assert.equal(before.logs[0].started_at,new Date(seoulDay()+'T03:15:00+09:00').toISOString());
  await page.reload();
  await $('.log .note').first().waitFor();
  assert.equal(await $('.log .note').first().textContent(),marker);
  assert.equal(await $('.log script').count(),0);
  assert.equal(await page.evaluate(()=>window.displayTest),undefined);
  assert.deepEqual(dialogs,[]);
  assert.deepEqual(await snapshot(),before);
  await shot('03-plan-qa');
  await fit(390);await shot('04-tasks-mobile-qa');await fit(1440);
  console.log('PASS bulk plan, revision, task editing, search, completion, 3 logs, KST, reload, inert text');
  await click('do');
  await $('[data-act="newLog"]').waitFor();
  await shot('05-log-qa');
  await $('nav a[href^="#see"]').click();
  await $('[data-act="detail"][data-id="actual"]').click();
  assert.equal(await $('.sources .log').count(),3);
  assert.equal(await $('[data-id="actual"] b').innerText(),'60분');
  assert.equal(await $('[data-id="delta"] b').innerText(),'-90분');
  await click('newReview');
  await fill('note','검증용 회고입니다.');
  await fill('improvement','빠뜨린 항목을 먼저 확인하기');
  await submit();
  await shot('06-review-qa');
  await fit(390);await shot('07-review-mobile-qa');await fit(1440);
  const reviewed=await snapshot();
  assert.equal(reviewed.reviews.length,1);
  await shutdown();
  server=await start({file,port,host:'127.0.0.1'});
  await page.reload();
  await $('[data-act="carry"]').waitFor();
  assert.deepEqual(await snapshot(),reviewed);
  const [download]=await Promise.all([page.waitForEvent('download'),$('#export').click()]);
  const out=join(dest,'pds-export-qa.json');
  await download.saveAs(out);
  const {exportedAt,...exported}=JSON.parse(await readFile(out,'utf-8'));
  assert.ok(exportedAt);
  assert.deepEqual(exported,reviewed);
  console.log('PASS review metrics, drill-down, restart, full downloaded JSON equality',exported.summary);
  await click('carry');
  await fill('title','검증용 · 다음 계획');
  await fill('purpose','반영 확인');
  await submit();
  await $('.carry').waitFor();
  assert.match(await $('.carry').innerText(),/빠뜨린 항목/);
  assert.deepEqual(errors,[]);
  assert.deepEqual(dialogs,[]);
  const keyPattern=/(?:-----BEGIN (?:RSA |EC )?PRIVATE KEY-----|(?:ghp_|sk-|AIza)[A-Za-z0-9_-]{24,}|(?:api[_-]?key|password|secret|token)\s*[:=]\s*['"][^'"]{12,})/i;
  let checked=0;
  for(const body of await Promise.all(responses)){
    if(body===null)continue;
    checked++;
    assert.equal(keyPattern.test(body),false);
  }
  assert.ok(checked>25);
  assert.ok(!keyPattern.test(JSON.stringify([consoleMessages,exported])));
  console.log('PASS carry forward, console & response key-pattern check',checked,'responses;',consoleMessages.length,'console messages');
  console.log('Evidence:',dest);
}catch(err){
  console.error('Page errors',errors,'UI message',await $('.error').first().textContent({timeout:300}).catch(()=>''));
  await shot('debug-qa');
  throw err;
}finally{
  await browser.close();
  await shutdown();
}
