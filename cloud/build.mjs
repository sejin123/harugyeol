import { readFileSync,writeFileSync,readdirSync,mkdirSync,cpSync,existsSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const read=p=>readFileSync(p,'utf8');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const assets={};
for(const name of readdirSync('static')){
  const type=types[extname(name)];
  if(!type)throw Error('Unexpected static asset '+name);
  assets[name]=[type,read('static/'+name)];
}
assets['index.html'][1]=assets['index.html'][1].replace('<html lang="ko">','<html lang="ko" data-hosted="true">');
const schema=JSON.parse(read('contracts/pds-schema-v2.json'));
// Bundle only local, dependency-free modules with named exports.
const modules=['static/days.js','static/metrics.js','commands.mjs','static/icons.js',
  'static/observation.js','observation.mjs','cloud/auth.mjs','cloud/diary.mjs','cloud/api.mjs','cloud/worker.mjs'];
const code=modules.map(p=>read(p).replace(/^import .*;$/gm,'').replace(/^export (?!default)/gm,'')).join('\n');
mkdirSync('dist/server',{recursive:true});
mkdirSync('dist/.openai',{recursive:true});
const manifest=existsSync('.openai/hosting.json')?read('.openai/hosting.json'):JSON.stringify({d1:'DB'});
writeFileSync('dist/.openai/hosting.json',manifest);
cpSync('drizzle','dist/drizzle',{recursive:true});
writeFileSync('dist/server/index.js','const assets='+JSON.stringify(assets)+';\nconst schema='+JSON.stringify(schema)+';\n'+code);
