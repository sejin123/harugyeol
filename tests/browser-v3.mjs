// Sign in only on a fresh, loopback-only in-memory test server.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir,mkdtemp,readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright-core';
import { start } from '../server.mjs';

const dest=process.env.PDS_EVIDENCE||await mkdtemp(join(tmpdir(),'harugyeol-ui-v3-'));
await mkdir(dest,{recursive:true});
const server=await start({host:'127.0.0.1',port:0,file:':memory:'});
const url='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
const context=await browser.newContext({viewport:{width:1440,height:940},locale:'ko-KR',timezoneId:'America/Los_Angeles'});
const page=await context.newPage();
context.setDefaultTimeout(5500);
const errors=[],requests=[];
context.on('request',request=>{
  if(!request.url().startsWith(url+'/')&&!request.url().startsWith('blob:'+url+'/'))errors.push('external request');
  requests.push(new URL(request.url()).pathname);
});
context.on('weberror',event=>errors.push(event.error().message));
page.on('console',msg=>{
  if(msg.type()==='error'&&!/Failed to load resource.*40[139]/.test(msg.text()))errors.push(msg.text().slice(0,80));
});
const $=selector=>page.locator(selector);
const act=name=>$('[data-act="'+name+'"]').first().click();
const field=(name,target='#authForm')=>$(target+' [name="'+name+'"]');
const submit=(target='#authForm')=>$(target+' [type="submit"]').click();
async function nav(name){
  const selector='nav a[href^="#'+name+'"]';
  await $(selector).click();
  await $(selector+'[aria-current]').waitFor();
}
async function fit(width){
  await page.setViewportSize({width,height:width>=1000?940:844});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  assert.ok(overflow<=1,'Overflow at '+width+'px by '+overflow);
}
async function screenshot(name){
  await $('#toast').waitFor({state:'hidden'});
  await page.screenshot({path:join(dest,'v3-'+name+'.png'),fullPage:!await $('dialog').isVisible()});
}
async function signup(name,password){
  await $('#authSwitch').click();
  await field('username').fill(name);
  await field('password').fill(password);
  await field('confirmation').fill(password);
  await submit();
  await $('#auth .callout').waitFor();
  assert.equal(await field('username').inputValue(),name);
  assert.equal(await field('password').inputValue(),'');
  assert.equal(await $('#diary').isVisible(),false);
}
async function login(name,password,ok=true){
  await field('username').fill(name);
  await field('password').fill(password);
  await submit();
  await $(ok?'#diary':'#authForm .error').waitFor();
  if(ok)assert.equal(await $('#username').textContent(),name);
}
async function cleared(target=page){
  await target.locator('#authForm').waitFor();
  assert.equal(await target.locator('#diary').isVisible(),false);
  assert.equal(await target.locator('#page, #editor, #username, #ongoing').evaluateAll(els=>els.every(el=>!el.childNodes.length)),true);
}
const first='하루결연습',second='두번째다이어리',secret=randomUUID(),replacement=randomUUID(),other=randomUUID();
const marker='첫 계정의 기록';
try{
  await page.goto(url+'/#observation');
  await cleared();
  assert.equal(await $('#auth h1').innerText(),'로그인');
  assert.equal(requests.includes('/api/snapshot'),false);
  await screenshot('login');
  for(const width of [320,390,768,1024,1440]){
    await fit(width);
    if(width===390)await screenshot('login-mobile');
  }
  await $('#authSwitch').click();
  await screenshot('register');
  await fit(320);
  await fit(390);
  await screenshot('register-mobile');
  await fit(1440);
  await field('username').fill(first);
  await field('password').fill(secret);
  await field('confirmation').fill(other);
  await submit();
  assert.ok(await $('#authForm .error').isVisible());
  assert.equal(requests.includes('/api/auth/register'),false);
  await $('#authSwitch').click();
  await signup(first,secret);
  await login(first,other,false);
  await login(first,secret);
  await $('#observation-start').waitFor();
  await screenshot('observation-start');
  for(const width of [320,390,768,1024,1440]){
    await fit(width);
    if(width===390)await screenshot('observation-mobile');
  }
  await submit('#observation-start');
  await $('[data-process-copy=start]').waitFor();
  assert.equal(await $('#observation-day').count(),0);
  await nav('home');
  await act('journal');
  await field('line','dialog').fill(marker);
  await submit('dialog');
  await $('.noteBox').waitFor();
  await act('newPlan');
  await field('title','dialog').fill('검증용 계획');
  await field('purpose','dialog').fill('테스트에서 집중 시간과 관찰 기록 확인');
  await field('bulk','dialog').fill('테스트에서 실행할 일');
  await submit('dialog');
  await $('.task').first().waitFor();
  await nav('focus');
  await $('[data-id=start]').click();
  await $('[data-id=finish]').click();
  await $('[data-id=start]').waitFor();
  await nav('observation');
  await act('retry');
  await $('#observation-day').waitFor();
  await field('note','#observation-day').fill('화면 검증용 관찰 메모');
  await submit('#observation-day');
  await $('[data-process-copy=day1]').waitFor();
  await page.reload();
  await $('[data-process-copy=day1]').waitFor();
  assert.equal(await $('#observation-day').count(),0);
  await screenshot('observation-day1');
  for(const width of [320,390,768,1024,1440])await fit(width);
  console.log('PASS gated deep link, signup, login, observation, real focus timer, first-day confirmation, reload and widths');
  await nav('settings');
  await screenshot('settings');
  const [download]=await Promise.all([page.waitForEvent('download'),$('.panel [download]').click()]);
  const exported=JSON.parse(await readFile(await download.path(),'utf8'));
  assert.equal(exported.observation.days.length,1);
  assert.equal(exported.journal[0].line,marker);
  assert.ok(!JSON.stringify(exported).includes(first));
  const {observation,...legacy}=exported;
  legacy.appVersion='2.0';
  legacy.journal=[];
  await $('#importFile').setInputFiles({name:'legacy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacy))});
  await $('dialog [type=checkbox]').check();
  await submit('dialog');
  await $('.garden').waitFor();
  assert.equal(await $('.noteBox').count(),0);
  await nav('observation');
  await $('[data-process-copy=day1]').waitFor();
  await nav('settings');
  await act('changePassword');
  await field('password','dialog').fill(secret);
  await field('newPassword','dialog').fill(replacement);
  await field('confirmation','dialog').fill(replacement);
  await submit('dialog');
  await cleared();
  await login(first,secret,false);
  await login(first,replacement);
  await nav('observation');
  await $('[data-process-copy=day1]').waitFor();
  const sibling=await context.newPage();
  await sibling.goto(url+'/#settings');
  await sibling.locator('[data-act=changePassword]').click();
  await sibling.locator('dialog').waitFor();
  await $('#logout').click();
  await cleared();
  await cleared(sibling);
  await sibling.close();
  await page.goBack();
  await cleared();
  await signup(second,other);
  await login(second,other);
  await nav('home');
  assert.equal(await $('.task,.noteBox').count(),0);
  await nav('observation');
  await $('#observation-start').waitFor();
  await nav('settings');
  await act('deleteAccount');
  await screenshot('delete-warning');
  assert.match(await $('dialog').innerText(),/다이어리 기록이 영구 삭제/);
  await field('password','dialog').fill(other);
  await submit('dialog');
  assert.equal(requests.includes('/api/auth/account'),false);
  await $('dialog [type=checkbox]').check();
  await field('password','dialog').fill(replacement);
  await submit('dialog');
  await $('dialog .error').waitFor();
  assert.ok(await $('dialog .delete-warning').isVisible());
  await field('password','dialog').fill(other);
  await submit('dialog');
  await cleared();
  await login(second,other,false);
  await login(first,replacement);
  await nav('observation');
  await $('[data-process-copy=day1]').waitFor();
  // The next authenticated request should lock the entire page on a revoked session.
  const signout=await page.request.post(url+'/api/auth/logout',{data:{}});
  assert.ok(signout.ok());
  await act('retry');
  await cleared();
  await login(first,replacement);
  await $('#logout').click();
  await cleared();
  await page.reload();
  await cleared();
  assert.deepEqual(errors,[]);
  console.log('PASS JSON export, T06 import, retained observation, password change, sign-out across tabs, back navigation, isolated accounts, deletion, expired-session lock');
  console.log('Evidence:',dest);
}finally{
  await browser.close();
  await new Promise(done=>server.close(done));
}
