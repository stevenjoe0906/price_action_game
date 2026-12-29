import type { Session, SessionStore } from "./session";
interface Result {meta:{changes?:number};results?:{payload:string}[]}
interface Statement {
  bind(...args:unknown[]):Statement;
  first<T>():Promise<T|null>;
  all():Promise<Result>;
  run():Promise<Result>;
}
export interface Database {prepare(sql:string):Statement}
export class D1Store implements SessionStore {
  constructor(private readonly db:Database){}
  async get(owner:string,id:string) {
    const row=await this.db.prepare("SELECT payload FROM ai_games WHERE owner=? AND id=?").bind(owner,id).first<{payload:string}>();
    return row?JSON.parse(row.payload) as Session:null;
  }
  async list(owner:string) {
    const result=await this.db.prepare("SELECT payload FROM ai_games WHERE owner=? ORDER BY updated DESC LIMIT 50").bind(owner).all();
    return (result.results??[]).map(r=>JSON.parse(r.payload) as Session);
  }
  async create(owner:string,s:Session) {
    await this.db.prepare("INSERT INTO ai_games (owner,id,revision,updated,payload) VALUES (?,?,?,?,?)")
      .bind(owner,s.id,s.revision,s.updated,JSON.stringify(s)).run();
  }
  async save(owner:string,s:Session,expected:number) {
    const r=await this.db.prepare("UPDATE ai_games SET revision=?,updated=?,payload=? WHERE owner=? AND id=? AND revision=?")
      .bind(s.revision,s.updated,JSON.stringify(s),owner,s.id,expected).run();
    return r.meta.changes===1;
  }
}
