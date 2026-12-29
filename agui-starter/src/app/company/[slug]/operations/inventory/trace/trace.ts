import type { InventoryTrace, TraceJob, TraceLine } from "@/lib/operations-trace.types";

export const titles = { card: "Stock Card", history: "History & Correction", alerts: "Discrepancy Monitoring", report: "Production Performance" };
export const labels = { opening: "Opening", receive: "Received", send: "Sent", hold: "Materials out", return: "Materials back", restock: "Restocked", ready: "Output", count: "Physical count", correction: "Output correction", linked: "Linked count" };
const days = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" });
export const day = (at: string) => days.format(new Date(at));
export const round = (n: number) => Math.round(n * 1000) / 1000;
export const short = (s: string) => s.slice(0,8).toUpperCase();
export const key = (l: TraceLine) => l.product + "/" + l.unit;
export const sum = (lines: TraceLine[]) => round(lines.reduce((n,l) => n+l.qty,0));
export const isCorrection = (l: TraceLine) => l.kind === "linked" || l.kind === "correction";
export function by<T>(lines: T[], get: (l: T) => string) {
  const result = new Map<string,T[]>();
  for (const l of lines) {
    const k = get(l);
    if (!result.has(k)) result.set(k,[]);
    result.get(k)!.push(l);
  }
  return result;
}
export function stockCard(lines: TraceLine[], from: string, to: string) {
  let opening = 0, balance = 0, incoming = 0, outgoing = 0;
  const rows: (TraceLine & {balance: number})[] = [];
  for (const l of lines) {
    const date = l.at && day(l.at);
    if (to && date && date>to) continue;
    balance = round(balance+l.qty);
    if (!date || date<from) { opening = balance; continue; }
    if (l.qty>0) incoming += l.qty;
    else outgoing -= l.qty;
    rows.push({...l,balance});
  }
  return { opening, incoming: round(incoming), outgoing: round(outgoing), balance, rows };
}
export function production(job: TraceJob, lines: TraceLine[]) {
  const outputs = Array.from(by(lines.filter(l => l.kind === "ready" || isCorrection(l)),key).values(), group => {
    const postings = group.filter(l=>l.kind === "ready");
    return { item: group[0], postings, posted: sum(postings), net: sum(group), adjusted: group.some(isCorrection) };
  });
  const inputs = Array.from(by(lines.filter(l => l.kind === "hold" || l.kind === "return"),key).values(), group =>
    ({ item: group[0], used: -sum(group) }));
  // Only compare like stock units. Packs per box are not kilograms of yield.
  const compatible = inputs.length > 0 && outputs.length > 0 && new Set([...inputs,...outputs].map(g=>g.item.unit)).size===1;
  const used = inputs.reduce((n,g)=>n+g.used,0);
  const yieldPct = compatible && used>0 ? round(outputs.reduce((n,g)=>n+g.net,0)*100/used) : null;
  return { ...job, lines, inputs, outputs, yieldPct };
}
export type Batch = ReturnType<typeof production>;
export type Finding = { title: string; detail: string; work?: string; product?: string; urgent?: boolean; at?: string; ref?: string };
export function discrepancies(data: InventoryTrace, batches: Batch[], now: number) {
  const findings: Finding[] = [];
  for (const batch of batches) {
    const common = {work:batch.id,at:batch.changed};
    if (batch.status==="open" && now-Date.parse(batch.changed)>=48*3600000)
      findings.push({...common,title:"Parked for 48+ hours",detail:batch.name});
    if (batch.status!=="finished") continue;
    if (!batch.outputs.length) findings.push({...common,title:"Finished without output",detail:batch.name});
    if (batch.yieldPct!=null && (batch.yieldPct<50 || batch.yieldPct>110))
      findings.push({...common,title:"Check yield",detail:batch.name+" · "+batch.yieldPct+"%"});
    for (const o of batch.outputs) {
      if (o.postings.length>1 && !o.adjusted)
        findings.push({...common,product:o.item.product,title:"Check staggered output",
          detail:o.postings.map(p=>p.qty).join(" + ")+" = "+o.net+" "+o.item.unit+". Confirm the last entry was extra."});
    }
  }
  const balances = new Map<string,number>();
  for (const l of data.lines) {
    const before = balances.get(key(l)) ?? 0;
    const balance = round(before+l.qty);
    balances.set(key(l),balance);
    const common = { product:l.product, at:l.at ?? undefined, ref:l.ref ?? undefined };
    if (balance<0 && before>=0) findings.push({...common,title:"Negative balance",detail:balance+" "+l.unit,urgent:true});
    if (l.kind==="count" && Math.abs(l.qty)>=Math.max(1,Math.abs(before)*0.1))
      findings.push({...common,title:"Large count change",detail:l.qty+" "+l.unit+" · "+l.detail});
  }
  for (const [product,w] of Object.entries(data.weights)) if(w.mode==="variable" && w.pending && w.pending>0)
    findings.push({product,title:"Weight incomplete",detail:w.pending+" boxes still unweighed"});
  return findings.sort((a,b)=>Number(!!b.urgent)-Number(!!a.urgent) || (b.at??"").localeCompare(a.at??""));
}
