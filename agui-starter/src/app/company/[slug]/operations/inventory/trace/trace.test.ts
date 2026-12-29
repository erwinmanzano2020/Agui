import test from "node:test";
import assert from "node:assert/strict";
import { planOutput } from "../../hq-station/processing/output-plan";
import type { WorkEvent } from "@/lib/operations-processing.types";
import type { TraceJob, TraceLine } from "@/lib/operations-trace.types";
import { discrepancies, production, stockCard } from "./trace";

const product={id:"a",name:"Carabeef",sku:null,section_order:1,caption:null,section:"Repack",category:"Frozen",unit:"pack",units:[
  {code:"carton",label:"box",factor:10,whole:true},{code:"single",label:"pack",factor:1,whole:true},
]};
const at="2026-12-21T16:00:00Z";
const first:WorkEvent={sequence:1,stage:"",action:"ready",note:"",actor:"",processors:[],recorded_at:at,lines:[
  {kind:"ready",product:"a",name:"Carabeef",unit:"pack",quantity:120,display:"12 boxes"},
]};
test("staggered tally posts only 226 additional packs, per product",()=>{
  const entry={product,entries:{carton:"34",single:"6"}};
  const other={product:{...product,id:"b"},entries:{single:"4"}};
  assert.ok(planOutput([first],[entry],null).error);
  assert.deepEqual(planOutput([first],[entry,other],"total").additions.map(l=>l.entries),[{single:"226"},{single:"4"}]);
  assert.deepEqual(planOutput([first],[entry],"additional").additions,[entry]);
  assert.deepEqual(planOutput([first],[{product,entries:{carton:"12"}}],"total").additions,[]);
  assert.ok(planOutput([first],[{product,entries:{carton:"11"}}],"total").error);
  assert.ok(planOutput([first],[{product,entries:{carton:"12.5"}}],"total").error);
  assert.equal(planOutput([first],[],null).error,"");
});
const line:TraceLine={kind:"ready",at,product:"a",unit:"pack",name:"Carabeef",detail:"",grams:null,qty:120,work:"batch",ref:"A"};
const job:TraceJob={id:"batch",name:"Repack",started:at,changed:at,status:"finished",legacy:false,steps:[]};
test("Manila dates, restocks, holds and corrections reconcile without reapplying corrections",()=>{
  const lines:TraceLine[]=[{...line,kind:"opening",at:null,qty:1},{...line,at:"2026-12-21T15:59:59Z",qty:120},{...line,qty:346},
    {...line,kind:"linked",qty:-120},{...line,kind:"send",qty:-10},{...line,kind:"restock",qty:3},
    {...line,kind:"hold",qty:-4},{...line,kind:"return",qty:2},{...line,at:"2026-12-22T16:00:00Z",qty:200}];
  const c=stockCard(lines,"2026-12-22","2026-12-22");
  assert.equal(c.opening,121); assert.equal(c.incoming,351); assert.equal(c.outgoing,134);assert.equal(c.balance,338);
  assert.deepEqual(c.rows.map(r=>r.balance),[467,347,337,340,336,338]);
  const batch=production(job,lines.slice(1,4));
  assert.equal(batch.outputs[0].net,346);
  assert.equal(discrepancies({lines,jobs:[job],weights:{}},[batch],Date.now()).length,0);
});
test("uncorrected repeated output is a review flag, incompatible units do not give yield",()=>{
  const lines:TraceLine[]=[{...line,kind:"hold",unit:"box",qty:-33},line,{...line,qty:210}];
  const batch=production(job,lines);
  assert.equal(batch.yieldPct,null);
  const alerts=discrepancies({lines,jobs:[job],weights:{}},[batch],Date.now());
  assert.equal(alerts[0].title,"Negative balance");
  assert.equal(alerts[0].urgent,true);
  assert.ok(alerts.some(i=>i.title==="Check staggered output" && i.work===job.id));
  const open=production({...job,status:"open"},lines);
  assert.ok(discrepancies({lines,jobs:[job],weights:{}},[open],Date.parse(at)+172800000)
    .some(i=>i.title==="Parked for 48+ hours" && i.work===job.id));
});
