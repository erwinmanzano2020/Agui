import Link from "next/link";
import { notFound } from "next/navigation";
import type { TraceLine } from "@/lib/operations-trace.types";
import { InventoryToolbar, inventoryWorkspaceData } from "../../inventory-workspace";
import { catalogHierarchy } from "../../catalog-hierarchy";
import { formatNetKg, formatStockQuantity } from "../../quantity-format";
import { stockBranch } from "../../stock-planning/stock-report";
import { by, day, discrepancies, key, labels, production, short, stockCard, sum, titles, type Batch } from "./trace";
import { Correct } from "./correct";
import { ExportTrace } from "./export";
import css from "./trace.module.css";

export const dynamic = "force-dynamic";
const stamp = new Intl.DateTimeFormat("en-PH",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Manila"});
const time = (s:string) => stamp.format(new Date(s));
const fmt = new Intl.NumberFormat("en-PH",{maximumFractionDigits:3});
const duration = (b: Batch) => b.legacy ? "—" : fmt.format(Math.round((Date.parse(b.changed)-Date.parse(b.started))/60000))+" min";
type Params = Partial<Record<"view"|"branch"|"from"|"to"|"product"|"work"|"q"|"kind"|"status",string>>;
function Stats({values}:{values:Record<string,React.ReactNode>}) {
  return <div className={css.stats}>{Object.entries(values).map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>;
}
export default async function TracePage({params,searchParams}:{params:Promise<{slug:string}>;searchParams:Promise<Params>}) {
  const {slug}=await params, q=await searchParams;
  const {house,scope,supabase}=await inventoryWorkspaceData(slug);
  if(!scope.canManage) notFound();
  const {data:picker,error}=await supabase.rpc("operations_get_picker",{p_house:house.id});
  if(error || !picker?.can_manage) notFound();
  const branch=stockBranch(scope.branches,picker.branches,q.branch);
  if(!branch) notFound();
  const [result,layout]=await Promise.all([
    supabase.rpc("operations_inventory_trace",{p_house:house.id,p_branch:branch.id}),
    supabase.rpc("operations_get_picker_layout",{p_house:house.id}),
  ]);
  if(result.error || !result.data) return <p role="alert" className="p-6">Inventory history is unavailable. No totals were calculated.</p>;
  const data=result.data;
  const view=q.view==="history"||q.view==="report"||q.view==="alerts"?q.view:"card";
  const root="/company/"+slug+"/operations";
  const href=(v:keyof typeof titles, extra:Record<string,string>={})=>root+"/inventory/trace?"+new URLSearchParams({branch:branch.id,view:v,...extra});
  const jobLink=(id:string)=>href("history",{work:id});
  const cardLink=(id:string)=>href("card",{product:id});
  const countLink=(id:string)=>root+"/physical-count?branch="+branch.id+"&product="+id+"#count-stock";
  const from=q.from||"", to=q.to||"", term=(q.q||"").trim().toLowerCase();
  const within=(s:string)=>(!from || day(s)>=from) && (!to || day(s)<=to);
  const lineGroups=by(data.lines,l=>l.work??"");
  const batches=data.jobs.map(w=>production(w,lineGroups.get(w.id)??[]));
  const match=(s?:string|null)=>!!s?.toLowerCase().includes(term);
  const items=new Map(picker.products.map(p=>[p.id,p]));
  const names=new Map(data.lines.map(l=>[l.product,items.get(l.product)?.name || l.name || short(l.product)]));
  for(const p of picker.products) names.set(p.id,p.name);
  const productName=(id:string)=>names.get(id)??short(id);
  const hierarchy=catalogHierarchy(picker.products,p=>p,layout.data??undefined);
  const groups=hierarchy.flatMap(g=>[g,...g.children.filter(c=>c.children.length)]);
  const selected=groups.find(g=>g.key===q.product);
  const members=new Set(selected?.members.map(p=>p.id)??(q.product?[q.product]:[]));
  const allLines=by(data.lines,key);
  const selectedLines=data.lines.filter(l=>members.has(l.product));
  const sections=Array.from(by(selectedLines,l=>l.unit).values());
  const filtered=batches.filter(b=>within(b.changed) && (!term || match(b.name)||match(b.id)||b.lines.some(l=>match(l.name))||b.steps.some(s=>s.people.some(p=>match(p))))
    && (view==="report"?b.status==="finished":!q.status||q.status===b.status));
  const focus=batches.find(b=>b.id===q.work);
  const issues=discrepancies(data,batches,Date.now()).filter(i=> (!i.at || within(i.at)) &&
    (!term || [i.title,i.detail,i.work,i.product && productName(i.product)].some(match)));
  function amount(l:TraceLine,n=l.qty,pooled=false) {
    const p=items.get(l.product);
    const plain=fmt.format(n)+" "+l.unit;
    if(!p || pooled || !n) return plain;
    const counted=(n<0?"−":"")+formatStockQuantity(p,Math.abs(n),l.unit);
    return <>{counted}{counted!==plain && p.units.some(u=>(u.factor??1)>1) && <small>{plain}</small>}</>;
  }
  function batchesTable(rows:Batch[],report:boolean) {
    if(!rows.length) return <p>No matching batches.</p>;
    const outputs=rows.flatMap(b=>b.outputs);
    return <>
      {report && <><Stats values={{"Finished batches":rows.length,"With multiple postings":rows.filter(b=>b.outputs.some(o=>o.postings.length>1)).length,
        "With corrections":rows.filter(b=>b.outputs.some(o=>o.adjusted)).length,
        "Average elapsed":(()=>{const timed=rows.filter(b=>!b.legacy);return timed.length?fmt.format(Math.round(timed.reduce((n,b)=>n+Date.parse(b.changed)-Date.parse(b.started),0)/60000/timed.length))+" min":"—";})()}}/>
        <h2>Finished output by product</h2>
        <div className={css.sheet}><table><thead><tr><th>Product</th><th>Batches</th><th>Posted</th><th>Corrections</th><th>Net output</th></tr></thead>
        <tbody>{Array.from(by(outputs,g=>key(g.item)),([k,list])=>{
          const l=list[0].item, gross=list.reduce((n,g)=>n+g.posted,0), net=list.reduce((n,g)=>n+g.net,0);
          return <tr key={k}><td><Link href={cardLink(l.product)}>{productName(l.product)}</Link></td>
            <td>{list.length}</td><td>{amount(l,gross)}</td><td>{amount(l,net-gross)}</td><td><strong>{amount(l,net)}</strong></td></tr>;
        })}</tbody></table></div>
        <small>By finish date, including all linked adjustments to date. Elapsed time includes parked time. Yield compares identical units only.</small>
        <h2>Batch performance</h2></>}
      <div className={css.sheet}><table><thead><tr><th>Batch</th><th>{report?"Finished":"Last update"}</th><th>Processed by</th><th>Materials less returns</th><th>Net output</th>
        {report?<><th>Elapsed</th><th>Yield</th></>:<th>Status</th>}</tr></thead><tbody>
        {rows.map(b=><tr key={b.id}><td><Link href={jobLink(b.id)}>{b.name}<small>{short(b.id)}</small></Link></td>
          <td>{time(b.changed)}</td><td>{[...new Set(b.steps.flatMap(s=>s.people))].join(", ")||"—"}</td>
          <td>{b.inputs.map(g=><div key={key(g.item)}>{g.item.name} · {amount(g.item,g.used)}</div>)}</td>
          <td>{b.outputs.map(g=><div key={key(g.item)}>{g.item.name} · {amount(g.item,g.net)}{g.adjusted&&<small>Adjusted</small>}</div>)}</td>
          {report?<><td>{duration(b)}</td><td>{b.yieldPct==null?"—":fmt.format(b.yieldPct)+"%"}</td></>:<td>{b.status}<small>{b.legacy?"Legacy":b.steps.length+" updates"}</small></td>}</tr>)}
      </tbody></table></div>
    </>;
  }
  function batchDetail(b:Batch) {
    return <>
      <Link href={href("history")}>← All batches</Link>
      <h2>{b.name} · {short(b.id)} · {b.status}</h2>
      <small>{time(b.started)} – {time(b.changed)} · {b.legacy?"Legacy batch":b.steps.length+" updates"}</small>
      {b.outputs.map(g=>{
        const l=g.item, balance=sum(allLines.get(key(l))??[]);
        return <section key={key(l)}>
          <h3><Link href={cardLink(l.product)}>{productName(l.product)} → Stock Card</Link></h3>
          <Stats values={{"Originally posted":amount(l,g.posted),"Adjustments":amount(l,g.net-g.posted),"Net produced":amount(l,g.net),"Available now":amount(l,balance)}}/>
          {g.adjusted && <p>Already adjusted. Review linked counts below before making another change.</p>}
          {b.status==="finished" && (!b.legacy && data.weights[l.product]?.mode!=="variable"
            ? <Correct key={b.id+"/"+l.product+"/"+g.net+"/"+balance} slug={slug} work={b.id} branch={branch!.id} product={l.product} unit={l.unit} balance={balance} output={g.net}/>
            : <Link href={countLink(l.product)}>Verify with Physical Count →</Link>)}
        </section>;
      })}
      {b.status==="open" && <Link href={root+"/hq-station/processing?batch="+b.id}>Continue batch →</Link>}
      <h2>Activity and adjustments</h2>
      <div className={css.sheet}><table><thead><tr><th>When</th><th>Action</th><th>Who / reason</th><th>Stock changes</th></tr></thead>
        <tbody>
        {b.steps.map(s=><tr key={s.id}><td>{time(s.at)}</td><td>{s.action} · {short(s.id)}<small>{s.stage}</small></td>
          <td>{s.people.join(", ")}<small>{s.note}</small></td>
          <td>{b.lines.filter(l=>l.ref===s.id).map(l=><div key={l.kind+key(l)}>{labels[l.kind]} · {l.name} · {amount(l)}</div>)}</td></tr>)}
        {b.lines.filter(l=>b.legacy || l.kind==="linked" || l.kind==="correction").map(l=><tr key={String(l.ref)+key(l)}>
          <td>{l.at && time(l.at)}</td><td>{labels[l.kind]} · {short(l.ref!)}</td><td>{l.detail}</td><td>{l.name} · {amount(l)}</td></tr>)}
        </tbody></table></div>
    </>;
  }
  function card(lines:TraceLine[]) {
    const first=lines[0], pooled=new Set(lines.map(l=>l.product)).size>1;
    const c=stockCard(lines,from,to);
    const rows=c.rows.filter(l=>(!q.kind || q.kind===l.kind) && (!term||[l.detail,l.name,l.ref,l.work].some(match)));
    const display=(n:number)=>amount(first,n,pooled);
    return <div className="grid min-w-0 gap-3" key={first.unit}>
      <h2>{selected?.label || productName(first.product)} · {first.unit}</h2>
      <Stats values={{Opening:display(c.opening),In:display(c.incoming),Out:display(c.outgoing),Closing:display(c.balance)}}/>
      <small>All posted changes determine balances. Search and movement filters only hide rows. Weights appear when recorded.</small>
      {!rows.length?<p>No matching movements in this period.</p>:<div className={css.sheet}>
      <table><thead><tr><th>When</th><th>Movement</th><th>Product / reference</th><th className={css.num}>In</th><th className={css.num}>Out</th><th className={css.num}>Balance</th></tr></thead>
        <tbody>{rows.map((l,i)=>{
          const ref=l.work||l.ref;
          const source=l.source;
          const link=l.work?jobLink(l.work):source?root+"/inventory?"+new URLSearchParams({branch:branch!.name,movement:source+l.ref}):null;
          return <tr id={"ref-"+l.ref} key={String(l.ref)+l.product+i}>
            <td>{l.at && time(l.at)}</td><td>{link?<Link prefetch={false} href={link}>{labels[l.kind]} ↗</Link>:labels[l.kind]}<small>{l.detail}</small></td>
            <td>{l.name}<small>{ref&&short(ref)}{l.work && l.ref!==l.work && " / "+short(l.ref!)}</small></td>
            <td className={css.num}>{l.qty>0?amount(l):"—"}{l.grams!=null&&l.grams>0&&<small>{formatNetKg(l.grams)}</small>}</td>
            <td className={css.num}>{l.qty<0?amount(l,-l.qty):"—"}{l.grams!=null&&l.grams<0&&<small>{formatNetKg(-l.grams)}</small>}</td>
            <td className={css.num}><strong>{display(l.balance)}</strong></td>
          </tr>;
        })}</tbody></table></div>}
    </div>;
  }
  return <>
    <InventoryToolbar title={titles[view]}><ExportTrace view={view}/></InventoryToolbar>
    <div className={css.body} data-trace>
      <small>{branch.name} · Manila time · {from || "Beginning"} – {to || "Latest"}</small>
      {!(view==="history" && q.work) && <form className={css.filters} key={JSON.stringify(q)}>
        <input type="hidden" name="view" value={view}/><input type="hidden" name="branch" value={branch.id}/>
        {view==="card" && <>
          <label>Group, variant or item<select name="product" defaultValue={q.product??""} required>
            <option value="">Choose a product</option>
            <optgroup label="Groups and variants">{hierarchy.map(g=><option key={g.key} value={g.key}>{g.label} · All</option>)}
            {hierarchy.flatMap(g=>g.children.filter(c=>c.children.length).map(c=><option key={c.key} value={c.key}>{g.label} · {c.label}</option>))}</optgroup>
            <optgroup label="Items">{Array.from(names).sort((a,b)=>a[1].localeCompare(b[1])).map(([id,name])=><option key={id} value={id}>{name}</option>)}</optgroup>
          </select></label>
          <label>Movement<select name="kind" defaultValue={q.kind}><option value="">All movements</option>
            {Object.entries(labels).filter(([k])=>k!=="opening").map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        </>}
        {view==="history" && <label>Status<select name="status" defaultValue={q.status}><option value="">All batches</option>
          <option value="open">Parked</option><option value="finished">Finished</option><option value="cancelled">Cancelled</option></select></label>}
        <label>Search<input type="search" name="q" defaultValue={q.q} placeholder={view==="card"?"Reference or destination":"Product or batch"}/></label>
        <label>From<input type="date" name="from" defaultValue={from}/></label>
        <label>Through<input type="date" name="to" defaultValue={to}/></label>
        <button>Apply</button><Link className="p-2" href={href(view)}>Reset</Link>
      </form>}
      {from && to && from>to?<p role="alert">Choose an end date on or after the start date.</p>:
        view==="card" ? (!q.product?<p>Choose a group, variant or item to see its running balance.</p>:sections.length?sections.map(card):<p>No posted stock for this selection.</p>):
        view==="alerts"?<>
          <h2>{issues.length} to review</h2>
          <small>Flags never change stock. Review multiple output postings, idle batches (48 hours), missing output, yield outside 50–110%, count changes of at least 10% and one unit, and negative balances. Pending weights show current status.</small>
          {!!issues.length && <div className={css.sheet}><table><thead><tr><th>When</th><th>Review</th><th>Item or batch</th><th>What to check</th><th>Inspect</th></tr></thead>
            <tbody>{issues.map((i,n)=><tr key={n}><td>{i.at?time(i.at):"Current"}</td><td><strong>{i.title}</strong></td>
              <td>{i.product && productName(i.product)}<small>{i.work&&short(i.work)}</small></td><td>{i.detail}</td>
              <td>{i.work?<Link href={jobLink(i.work)}>Review batch</Link>:i.product && <Link href={cardLink(i.product)+(i.ref?"#ref-"+i.ref:"")}>Stock Card</Link>}</td>
            </tr>)}</tbody></table></div>}
        </>:view==="history" && q.work ? (focus?batchDetail(focus):<p>Batch unavailable for this branch.</p>):batchesTable(filtered,view==="report")}
    </div>
  </>;
}
