import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { readFileSync,readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join, extname, resolve } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { headers, handleApi } from './cloud/api.mjs';

const base = process.platform==='win32' && process.env.LOCALAPPDATA || process.env.XDG_DATA_HOME || join(homedir(),'.local','share');
export const defaultPath=join(base,'HaruGyeol','diary-v3.sqlite3');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const assets=new Set(readdirSync(new URL('./static/',import.meta.url)).filter(f=>types[extname(f)]));

function openDatabase(filename){
  const db=new DatabaseSync(filename);
  try{
    const version=db.prepare('PRAGMA user_version').get().user_version;
    if(version===0&&!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table'").get()){
      const migration=readFileSync(new URL('./drizzle/0002_accounts.sql',import.meta.url),'utf8');
      db.exec('BEGIN IMMEDIATE;\n'+migration+'\nPRAGMA user_version=4; COMMIT;');
    }else if(version!==4||!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='hg_users'").get()){
      throw Error('이전 버전 데이터베이스는 그대로 보존합니다. 새 PDS_DB_PATH를 지정한 뒤 로그인하여 JSON 백업을 복원하세요.');
    }
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  }catch(e){db.close();throw e}
  return {
    prepare(sql){return {sql,params:[],bind(...params){return {sql,params}}}},
    async batch(statements){
      db.exec('BEGIN IMMEDIATE');
      try{
        const results=statements.map(({sql,params})=>({results:db.prepare(sql).all(...params)}));
        db.exec('COMMIT');
        return results;
      }catch(e){db.exec('ROLLBACK');throw e}
    },
    close:()=>db.close()
  };
}
const report=async(data,params)=>(await import('./pdf.mjs')).pdf(data,params);

export async function start({file=process.env.PDS_DB_PATH || defaultPath,port=Number(process.env.PORT||8765),
  host=process.env.PDS_HOST||'127.0.0.1'}={}){
  if(file!==':memory:')await mkdir(dirname(resolve(file)),{recursive:true});
  const db=openDatabase(file);
  const server=createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://'+req.headers.host);
      if(url.pathname.startsWith('/api/')){
        const options={method:req.method,headers:req.headers};
        if(!['GET','HEAD'].includes(req.method))Object.assign(options,{body:req,duplex:'half'});
        const response=await handleApi(new Request(url,options),db,{secure:false,report,importLimit:32*1024*1024});
        res.writeHead(response.status,Object.fromEntries(response.headers));
        return res.end(Buffer.from(await response.arrayBuffer()));
      }
      const name=url.pathname==='/'?'index.html':url.pathname.slice(1);
      if(req.method==='GET'&&assets.has(name)){
        const file=await readFile(new URL('./static/'+name,import.meta.url));
        res.writeHead(200,{...headers,'Content-Type':types[extname(name)]+'; charset=utf-8'});
        return res.end(file);
      }
      res.writeHead(404,headers);
      res.end();
    }catch{
      if(!res.headersSent)res.writeHead(500,headers);
      res.end();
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
