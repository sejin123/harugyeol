import { commands, InputError } from '../commands.mjs';
import { applyObservation } from '../observation.mjs';
import { seoulDay } from '../static/metrics.js';
import { sessionDigest, authRoute } from './auth.mjs';
import { snapshot, transaction, integrity, importBackup } from './diary.mjs';

export const headers={
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
};
const json=(payload,status=200,extra={})=>new Response(JSON.stringify(payload),{status,
  headers:{...headers,'Content-Type':'application/json; charset=utf-8',...extra}});

async function readJson(request,limit){
  const tooBig=()=>new InputError('파일 또는 요청이 너무 커요.');
  if(Number(request.headers.get('content-length'))>limit)throw tooBig();
  const decoder=new TextDecoder();
  let size=0,raw='';
  if(request.body){
    const reader=request.body.getReader();
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>limit){await reader.cancel();throw tooBig()}
      raw+=decoder.decode(value,{stream:true});
    }
  }
  const body=JSON.parse(raw+decoder.decode());
  if(!body||typeof body!=='object'||Array.isArray(body))throw new InputError('입력 내용을 확인해 주세요.');
  return body;
}

export async function handleApi(request,db,{secure=true,report,importLimit=2*1024*1024}={}){
  try{
    const method=request.method,url=new URL(request.url),path=url.pathname.slice(5);
    const missing=()=>json({error:'요청한 페이지가 없습니다.'},404);
    const unauthorized=()=>json({error:'로그인이 필요합니다.'},401);
    const digest=await sessionDigest(request,secure);
    const auth=path.startsWith('auth/');
    if(!auth&&!digest)return unauthorized();
    let body;
    if(method!=='GET'){
      const origin=request.headers.get('origin');
      if((origin&&origin!==url.origin)||request.headers.get('sec-fetch-site')==='cross-site')
        return json({error:'같은 사이트에서 다시 시도해 주세요.'},403);
      if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return json({error:'JSON 형식으로 보내 주세요.'},415);
      body=await readJson(request,path==='import'?importLimit:128*1024);
    }
    if(auth)return await authRoute({db,path,method,secure,digest,body,json});
    const current=await snapshot(db,digest);
    if(!current)return unauthorized();
    const {data,owner}=current;
    const match=/^(plans|versions|tasks|logs|completions|reviews|focus|journal)(?:\/([1-9]\d*))?$/.exec(path);
    const key=match?.[1],itemId=match?.[2]?Number(match[2]):null;
    const item=itemId && data[key].find(r=>r.id===itemId);
    if(itemId&&!item)return missing();
    if(method==='GET'){
      if(match)return json(item??data[key]);
      if(path==='snapshot')return json(data);
      if(path==='observation')return json(data.observation);
      if(path==='integrity')return json(integrity(data));
      if(path==='report'&&report){
        const file=await report(data,url.searchParams);
        return new Response(file,{headers:{...headers,'Content-Type':'application/pdf',
          'Content-Disposition':`attachment; filename="harugyeol-${seoulDay()}.pdf"`}});
      }
      if(path==='export'){
        const {serverNow,...backup}=data;
        return json({...backup,exportedAt:serverNow},200,
          {'Content-Disposition':`attachment; filename="pds-${seoulDay()}.json"`});
      }
      return missing();
    }
    const {run,commit}=transaction(db,digest,current);
    const observe=/^observation\/(start|day|change)$/.exec(path);
    let id;
    if(path==='import'&&method==='POST')importBackup(body,current,run);
    else if(observe&&method==='POST'){
      const next=applyObservation(data.observation,observe[1],body,data,new Date());
      run('UPDATE hg_users SET observation=? WHERE id=?',JSON.stringify(next),owner);
    }else if(match&&!['versions','completions'].includes(key)&&
      (method==='POST'&&!itemId||['PATCH','DELETE'].includes(method)&&itemId)){
      id=commands(data,run,owner)(method,key,itemId,body);
    }else return missing();
    try{if(!await commit())return unauthorized()}catch{
      return json({error:'저장할 수 없어요. 다른 변경이 있었거나 중복된 값입니다. 새로고침 후 다시 시도하세요.'},409);
    }
    const saved=await snapshot(db,digest);
    return saved?json({id,data:saved.data},id&&method==='POST'?201:200):unauthorized();
  }catch(e){
    if(e instanceof InputError || e instanceof SyntaxError)return json({error:e instanceof InputError?e.message:'요청 형식 오류'},400);
    return json({error:'서버 연결을 확인하고 다시 시도해 주세요.'},500);
  }
}
