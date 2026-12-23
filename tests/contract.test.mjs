import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../store.mjs';

test('계약서의 테이블, 컬럼, 자료형, 외래 키, 특수 인덱스와 내보내기 키가 DB와 일치한다',()=>{
  const doc=JSON.parse(readFileSync(new URL('../contracts/pds-schema-v2.json',import.meta.url),'utf8'));
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,doc.database.user_version);
  const rows=db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all();
  assert.deepEqual(rows.map(t=>t.name).sort(),Object.keys(doc.tables).sort());
  const refs=[];
  for(const {name} of rows){
    const columns=Object.fromEntries(db.prepare('PRAGMA table_info('+name+')').all().map(c=>[
      c.name,c.type+(c.pk?' PRIMARY KEY':c.notnull?' NOT NULL':' NULL')+(c.dflt_value!=null?' DEFAULT '+c.dflt_value:'')
    ]));
    assert.deepEqual(columns,doc.tables[name].columns);
    for(const fk of db.prepare('PRAGMA foreign_key_list('+name+')').all()){
      refs.push({from:name+'.'+fk.from,to:fk.table+'.'+fk.to,onDelete:fk.on_delete,onUpdate:fk.on_update});
    }
  }
  assert.deepEqual(refs,doc.relationships);
  assert.deepEqual(db.prepare("SELECT sql FROM sqlite_schema WHERE type='index' AND sql IS NOT NULL").all().map(r=>r.sql),doc.indexes);
  db.close();
  const store=openStore(':memory:');
  const data=store.snapshot();
  assert.equal(data.schemaVersion,doc.version);
  for(const key of Object.keys(doc.export.collections))assert.ok(Array.isArray(data[key]));
  store.close();
});
