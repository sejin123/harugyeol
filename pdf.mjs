import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { join, dirname, resolve, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { evidence } from './static/report.js';
import { InputError } from './store.mjs';

let printing=false;
export async function pdf(data,params){
  const id=Number(params.get('plan')),start=params.get('start')||'',end=params.get('end')||'';
  if(!data.plans.some(p=>p.id===id&&!p.deleted_at)||[start,end].some(d=>d&&!/^\d{4}-\d{2}-\d{2}$/.test(d)))throw new InputError('계획과 기간을 확인하세요.');
  if(printing)throw new InputError('다른 보고서를 만드는 중입니다.');
  const chrome=[process.env.PDS_CHROME,'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(f=>f&&existsSync(f));
  if(!chrome)throw new InputError('브라우저의 인쇄 메뉴에서 PDF로 저장하세요.');
  const base=resolve(tmpdir());
  printing=true;
  let dir;
  try{
    dir=await mkdtemp(join(base,'harugyeol-print-'));
    const src=join(dir,'index.html'),out=join(dir,'report.pdf');
    const css=await readFile(new URL('./static/report.css',import.meta.url),'utf8');
    const html=`<!doctype html><html lang="ko"><meta charset="UTF-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
      <title>하루결 · 회고 보고서</title><style>${css}</style><body>${evidence(data,id,start,end)}</body></html>`;
    await writeFile(src,html);
    await promisify(execFile)(chrome,['--headless','--no-first-run','--no-default-browser-check','--disable-background-networking',
      '--user-data-dir='+join(dir,'profile'),'--no-pdf-header-footer','--print-to-pdf='+out,pathToFileURL(src).href],
      {windowsHide:true,timeout:30000});
    return await readFile(out);
  }finally{
    printing=false;
    if(dir&&dirname(dir)===base&&/^harugyeol-print-[a-zA-Z0-9]{6}$/.test(basename(dir))){
      await rm(dir,{recursive:true,maxRetries:4,retryDelay:100}).catch(()=>{});
    }
  }
}
