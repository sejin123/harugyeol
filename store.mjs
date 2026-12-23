import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { commands, summarize, InputError } from './commands.mjs';
export { InputError };
import { restore, inspect } from './backup.mjs';

export function openStore(filename) {
  const db = new DatabaseSync(filename);
  const all = (sql,...params) => db.prepare(sql).all(...params);
  const one = (sql,...params) => db.prepare(sql).get(...params);
  const run = (sql,...params) => db.prepare(sql).run(...params);
  const version = one('PRAGMA user_version').user_version;
  if (![2,3].includes(version) && (version!==0 || one("SELECT 1 FROM sqlite_master WHERE type='table'"))) {
    db.close();
    throw Error('기존 형식의 DB입니다. 별도의 새 PDS_DB_PATH를 지정해 주세요. 원본은 유지됩니다.');
  }
  db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
  try{
    if(version===2)db.exec(readFileSync(new URL('./upgrade.sql',import.meta.url),'utf8'));
    db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
    db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');db.close();throw e}
  function snapshot(){
    const data = {
      schemaVersion:'pds-schema-v2', appVersion:'2.0', timeZone:'Asia/Seoul', unit:'minutes',
      journal:all('SELECT * FROM journal ORDER BY day DESC'), focus:all('SELECT * FROM focus'),
      plans:all('SELECT * FROM plans ORDER BY id DESC'),
      versions:all('SELECT * FROM plan_versions ORDER BY id DESC'),
      tasks:all('SELECT * FROM tasks ORDER BY due_date,id'),
      logs:all('SELECT * FROM execution_logs ORDER BY started_at DESC,id DESC'),
      completions:all('SELECT * FROM completions ORDER BY id DESC'),
      reviews:all('SELECT * FROM reviews ORDER BY id DESC')
    };
    return summarize(data);
  }
  function change(method,resource,id,data){
    db.exec('BEGIN IMMEDIATE');
    try{
      const result=commands(snapshot(),run)(method,resource,id,data);
      db.exec('COMMIT');
      return result;
    }catch(e){
      db.exec('ROLLBACK');
      throw e;
    }
  }
  function importData(data){
    try{return restore(db,filename,data,snapshot)}
    catch(e){throw new InputError(e.userMessage||'올바른 하루결 백업 파일인지 확인하세요. 기존 데이터는 유지됩니다.')}
  }
  return {snapshot,change,importData,check:()=>inspect(db,snapshot()),close:()=>db.close()};
}
