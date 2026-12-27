import assert from "node:assert/strict";
import { test } from "node:test";
import type { OperationsMovementLine, PlanningProduct, PlanningWeights } from "@/lib/db.types";
import type { PickerProduct } from "./types";
import { countingTotal, postingStockLine } from "./quantity-format";
import { movementLines, planningLines } from "./dual-units";
import { summarizePlanning } from "./stock-planning/planning-summary";

const eggs = { id:"Eggs", unit:"Pcs", units: [
  { label:"Case", code:"case", factor:360, whole:true }, { label:"Tray", code:"tray", factor:30, whole:true },
  { label:"Pcs", code:"base", factor:1, whole:true },
] } as PickerProduct;
const record = (id:string, quantity:number, weightG:number|null, unit="Box") =>
  ({ item:{ id }, quantity, weightG, unit } as OperationsMovementLine);
const item = (id:string, available:number, unit="Box") =>
  ({ id, available, unit, dailyUse:2, supply:[] } as unknown as PlanningProduct);
const group = { id:"hamleg", name:"Hamleg", category:"Meat", substitutes:true, restockDays:5, bufferDays:0, breakdown:"form" as const };
const today = "2026-12-27";

test("Eggs show configured counting units and base pieces across stock, movement and draft", () => {
  const members = [{ item:item("Eggs",3762,"Pcs"), catalog:eggs }];
  const summary = summarizePlanning(members, group, today);
  const lines = ["10 cases · 5 trays · 12 pieces", "3,762 pieces"];
  assert.deepEqual(planningLines(members, {}, summary).stock,lines);
  assert.deepEqual(movementLines([record("Eggs",3762,null,"Pcs")],new Map([["Eggs",eggs]])),lines);
  assert.equal(countingTotal({product:eggs, entries:{ case:"10",tray:"5",base:"12" }}),lines[1]);
});

test("Hamleg stock counts first and rounds estimated box targets up across brands", () => {
  const members = [{ item:item("AJC",10) },{ item:item("Aurora",10) }];
  const weights = { AJC:{fixedKg:20,availableKg:200,dailyKg:20}, Aurora:{fixedKg:25,availableKg:250,dailyKg:30} };
  const summary = summarizePlanning(members,group,today,weights);
  const labels = planningLines(members,weights,summary);
  assert.deepEqual(labels.stock,["20 boxes","450 kg"]);
  assert.equal(summary.days,9);
  assert.deepEqual(labels.target(summary.minimum!),["≈ 12 boxes","250 kg"]);
  assert.deepEqual(labels.target(summary.maximum!),["≈ 23 boxes","500 kg"]);
});

test("Gradual tracking shows partial kg, permits box coverage, and keeps origin on submit", () => {
  const members = [{item:item("Aurora",90)}];
  const weights: PlanningWeights = { Aurora:{fixedKg:null,availableKg:null,dailyKg:40,pendingBoxes:80,knownKg:220} };
  const summary = summarizePlanning(members,group,today,weights);
  assert.deepEqual(planningLines(members,weights,summary).stock,["90 boxes","220 kg recorded · 80 boxes unweighed"]);
  assert.equal(summary.unit,"Box");
  assert.equal(summary.days,45);
  const line = {product:{id:"Aurora"} as PickerProduct, entries:{base:"2"},boxWeightsG:[21000,23000]};
  assert.equal(postingStockLine({...line,unweighedBoxes:0}).unweighed_boxes,0);
  assert.equal(postingStockLine(line).unweighed_boxes,undefined);
});

test("Movements sum recorded weights only, and preserve signed changes", () => {
  const sent = [record("AJC",1,25000),record("Aurora",1,25000)];
  assert.deepEqual(movementLines(sent,new Map()),["2 boxes","50 kg"]);
  assert.deepEqual(movementLines(sent,new Map(),[record("Aurora",3,65000)]),["-1 box","-15 kg"]);
  assert.deepEqual(movementLines([...sent,record("older",1,null)],new Map()),["3 boxes","Weight incomplete"]);
});
