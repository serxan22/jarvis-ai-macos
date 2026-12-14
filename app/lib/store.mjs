import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';
import { defaults, checkedSettings } from './config.mjs';
export class Store {
  constructor(path) {
    if (path!==':memory:') mkdirSync(dirname(path),{recursive:true,mode:0o700});
    this.db=new DatabaseSync(path);
    if(path!==':memory:') chmodSync(path,0o600);
    this.db.exec(`
      PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS reminders(id INTEGER PRIMARY KEY, body TEXT NOT NULL, due INTEGER NOT NULL, fired INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS usage(id INTEGER PRIMARY KEY, provider TEXT NOT NULL, seconds REAL NOT NULL, usd REAL NOT NULL, created INTEGER NOT NULL);
    `);
  }
  get(key,fallback=null) {
    const row=this.db.prepare('SELECT value FROM kv WHERE key=?').get(key);
    return row?JSON.parse(row.value):fallback;
  }
  set(key,value) {
    this.db.prepare('INSERT INTO kv VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,JSON.stringify(value));
  }
  settings(){ return checkedSettings(this.get('settings', {}), defaults); }
  saveSettings(input){ const value=checkedSettings(input,this.settings()); this.set('settings',value); return value; }
  add(kind,text){
    text=String(text).trim().slice(0,8000);
    if(!text)return null;
    return Number(this.db.prepare('INSERT INTO records(kind,body,created) VALUES(?,?,?)').run(kind,text,Date.now()).lastInsertRowid);
  }
  list(kind, limit=150) {
    return kind?this.db.prepare('SELECT * FROM records WHERE kind=? ORDER BY id DESC LIMIT ?').all(kind,limit)
      :this.db.prepare('SELECT * FROM records ORDER BY id DESC LIMIT ?').all(limit);
  }
  exportRecords(){return this.db.prepare('SELECT * FROM records ORDER BY id').all();}
  edit(id,body){return this.db.prepare('UPDATE records SET body=? WHERE id=?').run(String(body).slice(0,8000),id).changes;}
  remove(id){return this.db.prepare('DELETE FROM records WHERE id=?').run(id).changes;}
  remind(body,due){return Number(this.db.prepare('INSERT INTO reminders(body,due) VALUES(?,?)').run(body,due).lastInsertRowid);}
  reminders(){return this.db.prepare('SELECT id,body,due FROM reminders WHERE fired=0 ORDER BY due LIMIT 100').all();}
  due(at=Date.now()) {
    return this.db.prepare('UPDATE reminders SET fired=1 WHERE fired=0 AND due<=? RETURNING id,body,due').all(at);
  }
  addUsage(provider,seconds=0,usd=0){
    this.db.prepare('INSERT INTO usage(provider,seconds,usd,created) VALUES(?,?,?,?)').run(provider,seconds,usd,Date.now());
  }
  usage(at=new Date()){
    const since=(date)=>this.db.prepare(`SELECT round(coalesce(sum(seconds),0),1) AS seconds,
      round(coalesce(sum(usd),0),5) AS usd, count(CASE WHEN provider='lyria' THEN 1 END) AS songs,
      count(CASE WHEN provider='search' THEN 1 END) AS searches
      FROM usage WHERE created>=?`).get(+date);
    return {day:since(new Date(at.getFullYear(),at.getMonth(),at.getDate())),month:since(new Date(at.getFullYear(),at.getMonth(),1))};
  }
}
