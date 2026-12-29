import { DatabaseSync } from "node:sqlite";
import type { Session, SessionStore } from "./session";
import type { ChartEvent } from "./review";
export class SqliteStore implements SessionStore {
  private db:DatabaseSync;
  constructor(path:string) {
    this.db=new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS ai_games(owner TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,updated INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(owner,id)); CREATE TABLE IF NOT EXISTS ai_chart_events(owner TEXT NOT NULL,game_id TEXT NOT NULL,chart_number INTEGER NOT NULL,revision INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(owner,game_id,chart_number,revision));");
  }
  async get(owner:string,id:string) {
    const row=this.db.prepare("SELECT payload FROM ai_games WHERE owner=? AND id=?").get(owner,id);
    return row?JSON.parse(String(row.payload)) as Session:null;
  }
  async list(owner:string,offset=0,limit=50) {
    return this.db.prepare("SELECT payload FROM ai_games WHERE owner=? ORDER BY updated DESC,id LIMIT ? OFFSET ?").all(owner,limit,offset).map(r=>JSON.parse(String(r.payload)) as Session);
  }
  private insertEvents(owner:string,id:string,events:ChartEvent[]) {
    const q=this.db.prepare("INSERT INTO ai_chart_events(owner,game_id,chart_number,revision,payload) VALUES(?,?,?,?,?)");
    for(const e of events) q.run(owner,id,e.chartNumber,e.revision,JSON.stringify(e));
  }
  private transaction<T>(fn:()=>T) {
    this.db.exec("BEGIN IMMEDIATE");
    try {const result=fn();this.db.exec("COMMIT");return result;}
    catch(e){this.db.exec("ROLLBACK");throw e;}
  }
  async create(owner:string,s:Session,event?:ChartEvent) {
    this.transaction(()=>{
      this.db.prepare("INSERT INTO ai_games (owner,id,revision,updated,payload) VALUES (?,?,?,?,?)").run(owner,s.id,s.revision,s.updated,JSON.stringify(s));
      if(event) this.insertEvents(owner,s.id,[event]);
    });
  }
  async save(owner:string,s:Session,expected:number,events:ChartEvent[] = []) {
    return this.transaction(()=>{
      const r=this.db.prepare("UPDATE ai_games SET revision=?,updated=?,payload=? WHERE owner=? AND id=? AND revision=?").run(s.revision,s.updated,JSON.stringify(s),owner,s.id,expected);
      if(Number(r.changes)!==1)return false;
      this.insertEvents(owner,s.id,events);
      return true;
    });
  }
  async chartEvents(owner:string,id:string,chartNumber:number,revision:number) {
    return this.db.prepare("SELECT payload FROM ai_chart_events WHERE owner=? AND game_id=? AND chart_number=? AND revision<=? ORDER BY revision")
      .all(owner,id,chartNumber,revision).map(r=>JSON.parse(String(r.payload)) as ChartEvent);
  }
}
