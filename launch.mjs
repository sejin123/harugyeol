import { execFile } from 'node:child_process';
import { start } from './server.mjs';

const url='http://127.0.0.1:8765/';
try {
  const server=await start({port:8765,host:'127.0.0.1'});
  console.log('하루결을 실행 중입니다. 종료하려면 이 창을 닫으세요.');
  process.once('SIGINT',()=>server.close());
} catch (error) {
  if(error.code!=='EADDRINUSE')throw error;
  const r=await fetch(url,{signal:AbortSignal.timeout(2000),redirect:'error'});
  if(!r.ok || !(await r.text()).includes('id="welcome"'))throw Error('8765 포트를 다른 프로그램에서 사용하고 있어요.');
}
console.log(url);
if(process.platform==='win32')execFile('explorer.exe',[url]);
