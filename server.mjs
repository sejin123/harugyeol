import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { dirname, join, extname, resolve } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { openStore, InputError } from './store.mjs';
import { seoulDay } from './static/metrics.js';

const base = process.platform==='win32' && process.env.LOCALAPPDATA || process.env.XDG_DATA_HOME || join(homedir(),'.local','share');
export const defaultPath=join(base,'HaruGyeol','diary-v2.sqlite3');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const assets=new Set(['index.html','app.js','metrics.js','styles.css','desk.svg','mark.svg','forms.js','icons.js',
  'days.js','views.js','insights.js','report.js','report.css','v2.css']);
function send(res,status,body,type='application/json'){
  res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Content-Length':Buffer.byteLength(body)});
  res.end(body);
}
async function body(req) {
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) throw new InputError('JSON 형식으로 보내 주세요.');
  const chunks=[];
  let size=0;
  for await(const chunk of req){
    size+=chunk.length;
    if(size>(req.url==='/api/import'?32*1024*1024:128*1024)) throw new InputError('입력 내용이 너무 깁니다.');
    chunks.push(chunk);
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
  catch{throw new InputError('입력 내용을 확인해 주세요.')}
}
export async function start({file=process.env.PDS_DB_PATH || defaultPath,port=Number(process.env.PORT||8765),
  host=process.env.PDS_HOST||'127.0.0.1'}={}){
  await mkdir(dirname(resolve(file)),{recursive:true});
  const db=openStore(file);
  const server=createServer(async (req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    try{
      const path=new URL(req.url,'http://localhost').pathname;
      if(req.method==='GET'){
        if(path==='/api/snapshot')return send(res,200,JSON.stringify(db.snapshot()));
        if(path==='/api/integrity')return send(res,200,JSON.stringify(db.check()));
        if(path==='/api/report'){
          const {pdf}=await import('./pdf.mjs');
          const file=await pdf(db.snapshot(),new URL(req.url,'http://localhost').searchParams);
          res.setHeader('Content-Disposition',`attachment; filename="harugyeol-${seoulDay()}.pdf"`);
          return send(res,200,file,'application/pdf');
        }
        if(path==='/api/export'){
          res.setHeader('Content-Disposition',`attachment; filename="pds-${seoulDay()}.json"`);
          return send(res,200,JSON.stringify({...db.snapshot(),exportedAt:new Date().toISOString()},null,2));
        }
        const name=path==='/'?'index.html':path.slice(1);
        if(assets.has(name))return send(res,200,await readFile(new URL('./static/'+name,import.meta.url)),types[extname(name)]);
      }
      if(path==='/api/import'&&req.method==='POST'){
        const payload=await body(req);
        if(payload?.confirm!==true)throw new InputError('복원 확인이 필요합니다.');
        return send(res,200,JSON.stringify({data:db.importData(payload.backup)}));
      }
      const match=/^\/api\/(plans|tasks|logs|reviews|focus|journal)(?:\/([1-9]\d*))?$/.exec(path);
      if(match && (req.method==='POST' && !match[2] || ['PATCH','DELETE'].includes(req.method) && match[2])){
        const id=db.change(req.method,match[1],match[2]?Number(match[2]):null,await body(req));
        return send(res,req.method==='POST'?201:200,JSON.stringify({id,data:db.snapshot()}));
      }
      send(res,404,JSON.stringify({error:'요청한 페이지가 없습니다.'}));
    } catch(error) {
      const known=error instanceof InputError;
      send(res,known?400:500,JSON.stringify({error:known?error.message:'서버에서 요청을 처리하지 못했어요. 다시 시도해 주세요.'}));
    }
  });
  server.on('close',db.close);
  await new Promise((ok,fail)=>server.once('error',fail).listen(port,host,ok));
  return server;
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const server=await start();
  console.log(`하루결 http://${server.address().address}:${server.address().port}`);
  for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>server.close());
}
