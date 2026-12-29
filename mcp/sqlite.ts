import { DatabaseSync } from "node:sqlite";
import type { Session, SessionStore } from "./session";
export class SqliteStore implements SessionStore {
  private db:DatabaseSync;
  constructor(path:string) {
    this.db=new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS ai_games(owner TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,updated INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(owner,id));");
  }
  async get(owner:string,id:string) {
    const row=this.db.prepare("SELECT payload FROM ai_games WHERE owner=? AND id=?").get(owner,id);
    return row?JSON.parse(String(row.payload)) as Session:null;
  }
  async list(owner:string) {
    return this.db.prepare("SELECT payload FROM ai_games WHERE owner=? ORDER BY updated DESC LIMIT 50").all(owner).map(r=>JSON.parse(String(r.payload)) as Session);
  }
  async create(owner:string,s:Session) {
    this.db.prepare("INSERT INTO ai_games (owner,id,revision,updated,payload) VALUES (?,?,?,?,?)").run(owner,s.id,s.revision,s.updated,JSON.stringify(s));
  }
  async save(owner:string,s:Session,expected:number) {
    const r=this.db.prepare("UPDATE ai_games SET revision=?,updated=?,payload=? WHERE owner=? AND id=? AND revision=?").run(s.revision,s.updated,JSON.stringify(s),owner,s.id,expected);
    return Number(r.changes)===1;
  }
}
