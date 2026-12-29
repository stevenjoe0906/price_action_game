import type { Session, SessionStore } from "./session";
import type { ChartEvent } from "./review";
interface Result {meta:{changes?:number};results?:{payload:string}[]}
interface Statement {
  bind(...args:unknown[]):Statement;
  first<T>():Promise<T|null>;
  all():Promise<Result>;
  run():Promise<Result>;
}
export interface Database {prepare(sql:string):Statement;batch(statements:Statement[]):Promise<Result[]>}
export class D1Store implements SessionStore {
  constructor(private readonly db:Database){}
  async get(owner:string,id:string) {
    const row=await this.db.prepare("SELECT payload FROM ai_games WHERE owner=? AND id=?").bind(owner,id).first<{payload:string}>();
    return row?JSON.parse(row.payload) as Session:null;
  }
  async list(owner:string,offset=0,limit=50) {
    const result=await this.db.prepare("SELECT payload FROM ai_games WHERE owner=? ORDER BY updated DESC,id LIMIT ? OFFSET ?").bind(owner,limit,offset).all();
    return (result.results??[]).map(r=>JSON.parse(r.payload) as Session);
  }
  async create(owner:string,s:Session,event?:ChartEvent) {
    const insert=this.db.prepare("INSERT INTO ai_games (owner,id,revision,updated,payload) VALUES (?,?,?,?,?)")
      .bind(owner,s.id,s.revision,s.updated,JSON.stringify(s));
    if(event) await this.db.batch([insert,this.db.prepare("INSERT INTO ai_chart_events(owner,game_id,chart_number,revision,payload) VALUES(?,?,?,?,?)")
      .bind(owner,s.id,event.chartNumber,event.revision,JSON.stringify(event))]);
    else await insert.run();
  }
  async save(owner:string,s:Session,expected:number,events:ChartEvent[] = []) {
    const update=this.db.prepare("UPDATE ai_games SET revision=?,updated=?,payload=? WHERE owner=? AND id=? AND revision=?")
      .bind(s.revision,s.updated,JSON.stringify(s),owner,s.id,expected);
    if(!events.length)return (await update.run()).meta.changes===1;
    // The D1 batch is one transaction. A losing CAS must not create any chart
    // events even if another writer committed the same numerical revision.
    if(!s.review?.writeId)throw Error("Missing chart write identity");
    const statements=events.map(e=>this.db.prepare("INSERT INTO ai_chart_events(owner,game_id,chart_number,revision,payload) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM ai_games WHERE owner=? AND id=? AND revision=? AND json_extract(payload,'$.review.writeId')=?)")
      .bind(owner,s.id,e.chartNumber,e.revision,JSON.stringify(e),owner,s.id,s.revision,s.review!.writeId));
    const [result]=await this.db.batch([update,...statements]);
    return result.meta.changes===1;
  }
  async chartEvents(owner:string,id:string,chartNumber:number,revision:number) {
    const result=await this.db.prepare("SELECT payload FROM ai_chart_events WHERE owner=? AND game_id=? AND chart_number=? AND revision<=? ORDER BY revision")
      .bind(owner,id,chartNumber,revision).all();
    return (result.results??[]).map(r=>JSON.parse(r.payload) as ChartEvent);
  }
}
