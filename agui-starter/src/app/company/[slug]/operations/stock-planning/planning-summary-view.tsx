"use client";

import { Fragment, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { WorkspacePanel } from "@/components/layout/workspace-frame";
import type { PlanningGroup, PlanningWeights, StockPlanning } from "@/lib/db.types";
import type { PickerLayout } from "@/lib/operations-picker-layout.types";
import type { PickerProduct } from "../types";
import { catalogHierarchy, type InventoryNode } from "../catalog-hierarchy";
import { DualLabel } from "../dual-label";
import { movementLines, planningLines } from "../dual-units";
import { formatUnitLabel } from "../quantity-format";
import { GroupSettings } from "./planning-groups";
import { planningCoverage, summarizePlanning, type Member } from "./planning-summary";
import { indexColumn, missingWeight, movementKinds, reportColumns, stockMembers, type Report, type StockView } from "./stock-report";
import { MovementPanel, StockPanel } from "./stock-panel";
import { StockIcon } from "./stock-icons";
import css from "./stocks.module.css";

const views = { summary: "Summary", planning: "Planning", movements: "Movements" };
const statuses = { all: "All stock", low: "Reorder soon", empty: "Out of stock", pending: "Weight pending", attention: "Needs attention", missing: "Needs data" };
const days = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 1 });
const amount = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 });
const dateFields = { from: "Selected from", to: "Selected through", compareFrom: "Compare from", compareTo: "Compare through" };
type StockNode = InventoryNode<Member>;
type Sheet = { key: string; column?: number } | "dates" | undefined;
const flatten = (tree: StockNode[]): StockNode[] => tree.flatMap(n => [n, ...flatten(n.children)]);
const keys = <T extends object>(o: T) => Object.keys(o) as Array<keyof T>;

export function PlanningSummary({ slug, data, catalog, groups, initialGroup, openProduct, layout, weights, lead, report, recordUsage }: {
  slug: string; data: StockPlanning; catalog: PickerProduct[]; groups: PlanningGroup[];
  initialGroup?: string; openProduct: (id: string) => void; layout?: PickerLayout; weights: PlanningWeights;
  lead: Record<string, number>; report: Report; recordUsage: () => void;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [loading, transition] = useTransition();
  const viewParam = params.get("view");
  const view: StockView = viewParam === "movements" || viewParam === "planning" || viewParam === "summary"
    ? viewParam : initialGroup || params.get("filter") === "attention" ? "planning" : "summary";
  const [basis, setBasis] = useState("groups");
  const [category, setCategory] = useState(params.get("category") ?? "");
  const [query, setQuery] = useState((params.get("q") ?? "").slice(0, 120));
  const [filter, setFilter] = useState(() => {
    const value = params.get("filter");
    return value && Object.prototype.hasOwnProperty.call(statuses, value) ? value : "all";
  });
  const [focus, setFocus] = useState<{title: string; ids: Set<string>}>();
  const [sort, setSort] = useState<{ key: string; direction: number }>();
  const [marked, setMarked] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const byId = useMemo(() => new Map(catalog.map(p => [p.id,p])), [catalog]);
  const byGroup = useMemo(() => new Map(groups.map(g => [g.id,g])), [groups]);
  const all = useMemo(() => stockMembers(data.products, byId, report), [data.products, byId, report]);
  const columns = useMemo(() => reportColumns(report, view).map(c => ({ ...c, read: indexColumn(report,c) })), [report,view]);
  const custom = view === "movements" && columns.length === 2;
  const calculate = planningCoverage(catalog, groups, weights, lead);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const found = all.filter(({ item, catalog: p }) => {
    if (focus && !focus.ids.has(item.id)) return false;
    const text = [item.name, item.sku, p?.category, p?.section, p?.brand, p?.form, p?.product_line, p?.pack_size, p?.pack_unit].join(" ").toLowerCase();
    return terms.every(t => text.includes(t));
  });
  const categories = new Map<string,number>();
  for (const { catalog: p } of found) if (p?.category) categories.set(p.category, (categories.get(p.category) ?? 0) + 1);
  const matching = found.filter(m => !category || m.catalog?.category === category);
  function flags(m: Member) {
    const { item } = m;
    const coverage = calculate(item, data.today);
    return { all: true, low: !coverage.outOfStock && coverage.shortage !== null, empty: coverage.outOfStock,
      pending: missingWeight(m, weights), attention: coverage.attention,
      missing: (item.available !== null || item.usageDays > 0 || !!item.supply.length) && item.dailyUse === null };
  }
  const flagged = matching.map(m => ({ m, flags: flags(m) }));
  const filtered = flagged.filter(row => row.flags[filter as keyof typeof statuses] ?? true).map(r => r.m);
  const tree = catalogHierarchy(filtered, m => m.catalog ?? { id: m.item.id, name: m.item.name, section: m.item.name }, layout);
  const roots = basis === "groups" ? tree : basis === "variants" ? tree.flatMap(g => g.children) : flatten(tree).filter(n => !n.children.length);
  const titles = new Map<string,string>();
  function nameNodes(nodes: StockNode[], prefix = "") {
    for (const node of nodes) {
      const title = prefix && !node.label.startsWith(prefix) ? prefix + " · " + node.label : node.label;
      titles.set(node.key, title);
      nameNodes(node.children, title);
    }
  }
  nameNodes(tree);
  const [expanded, setExpanded] = useState(() => {
    const open = new Set<string>(initialGroup ? [initialGroup] : []);
    const key = params.get("row");
    if (key) for (const n of flatten(tree)) if (flatten(n.children).some(c => c.key === key)) open.add(n.key);
    return open;
  });
  const [sheet, setSheet] = useState<Sheet>(() => {
    const key = params.get("row"), column = columns.findIndex(c => c.period.id === params.get("period"));
    return key && column >= 0 ? { key, column } : initialGroup ? { key: initialGroup } : undefined;
  });
  const selected = typeof sheet === "object" && flatten(tree).find(n => n.key === sheet.key);
  const selectedColumn = typeof sheet === "object" && sheet.column != null ? columns[sheet.column] : undefined;
  const selection = selected && selectedColumn?.read?.(selected.members);
  function url(changes: Record<string,string>) {
    const next = new URLSearchParams(params.toString());
    for (const k of ["row","period","group","item"]) next.delete(k);
    for (const [k,v] of Object.entries({ view, q: query, category, filter, ...changes })) {
      if (v) next.set(k,v); else next.delete(k);
    }
    return `/company/${slug}/operations/stock-planning?${next}`;
  }
  function local(changes: Record<string,string>) { window.history.replaceState(null, "", url(changes)); }
  function reload(changes: Record<string,string>) {
    setSheet(undefined);
    transition(() => router.replace(url(changes), { scroll: false }));
  }
  function show(next: StockView) {
    setSheet(undefined);
    if (sort && !["name","available"].includes(sort.key)) setSort(undefined);
    local({view: next});
  }
  function close() {
    setSheet(undefined);
    if (initialGroup || params.has("row")) local({});
  }
  function toggle(row: StockNode) {
    setMarked(row.key);
    const next = new Set(expanded);
    if (!next.delete(row.key)) next.add(row.key);
    else for (const child of flatten(row.children)) next.delete(child.key);
    setExpanded(next);
  }
  function inspect(row: StockNode, column?: number) {
    setMarked(row.key);
    setSheet({ key: row.key, column });
  }
  function resetScroll(){ scroller.current?.scrollTo(0,0); }
  function summary(row: StockNode) {
    const group = byGroup.get(row.members[0].catalog?.group_id ?? "");
    return summarizePlanning(row.members, group, data.today, weights, true, lead, row.key !== group?.id);
  }
  function metric(row: StockNode, key: string) {
    const s = summary(row);
    if (key === "name") return titles.get(row.key)!;
    if (key === "days" || key === "action") return s.days;
    if (key === "available" || key === "rate" || key === "minimum" || key === "maximum") return s[key];
    return columns[Number(key)]?.read?.(row.members).reduce((sum,r) => sum + r.quantity,0) ?? null;
  }
  if (sort) {
    const values = new Map(roots.map(r => [r.key,metric(r,sort.key)]));
    roots.sort((a,b) => {
      const x=values.get(a.key), y=values.get(b.key);
      return x == null ? y == null ? 0 : 1 : y == null ? -1 :
        sort.direction * (typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y));
    });
  }
  function head(key: string, title: string, sub?: string) {
    const direction = sort?.key === key ? sort.direction : 0;
    const first = ["name","days","action"].includes(key) ? 1 : -1;
    return <th scope="col" key={key} aria-sort={direction === 1 ? "ascending" : direction ? "descending" : undefined}>
      <button type="button" onClick={() => { resetScroll(); setSort(direction === -first ? undefined : { key, direction: direction ? -direction : first }); }}>
        <span>{title}{sub && <small>{sub}</small>}</span>{direction ? <span aria-hidden>{direction === 1 ? "↑" : "↓"}</span> : <StockIcon name="sort"/>}
      </button>
    </th>;
  }
  function rows(nodes: StockNode[], depth=0): ReactNode {
    return nodes.map(row => {
      const s=summary(row), labels=planningLines(row.members,weights,s);
      const open=expanded.has(row.key), branch=!!row.children.length;
      const cells=columns.map(c=>c.read?.(row.members));
      const title=titles.get(row.key)!;
      const earliest = row.children.map(c=>({label:c.label, days:summary(c).days})).filter(c=>c.days!=null).sort((a,b)=>a.days!-b.days!)[0];
      const status = s.unknownSupply ? "Review incoming weight" : earliest && s.days != null && earliest.days! < s.days ? "Review "+earliest.label
        : s.suggested > 0 ? "Restock " + labels.target(s.suggested).join(" · ") : s.minimum != null ? "Target covered"
        : s.available === 0 ? "Out of stock" : s.mixedLead ? "Different lead times" : !s.pooled && branch ? "Review items"
        : s.days != null ? "Set lead time" : "Check stock or usage";
      const zero = s.available === 0;
      const missing = s.available === null ? "Unavailable" : s.rate === 0 ? "No usage" : s.useKg && data.source === "recorded" ? "Set dispatch source" : "Need history";
      return <Fragment key={row.key}>
        <tr data-level={depth} data-open={open && branch} data-selected={row.key===marked}>
          <th scope="row"><button type="button" style={{paddingInlineStart:`${1+depth*1.4}rem`}} aria-expanded={branch ? open : undefined}
            onClick={() => branch ? toggle(row) : inspect(row)}>
            {branch ? <StockIcon name={open?"down":"chevron"}/> : <i aria-hidden/>}
            <span>{!depth && basis!=="groups" ? title : row.label}
              {branch && <small>{row.members.length} {row.members.length===1?"item":"items"}</small>}</span>
          </button></th>
          <td><button type="button" onClick={()=>inspect(row)} aria-label={title+", available now, "+labels.stock.join(", ")}>
            <DualLabel lines={labels.stock}/></button></td>
          {view!=="movements" && <td>{s.days===null && !zero ? <small>{missing}</small> :
            <><span className={css.days} data-tone={zero?"empty":s.suggested>0 || s.days!=null && s.days<7?"low":"ok"}>
              {zero ? "0" : days.format(s.days!)} {s.days===1?"day":"days"}</span>
              {s.countFallback && !zero && <small>By box{row.members.some(m=>missingWeight(m,weights))?" · kg pending":""}</small>}</>}</td>}
          {view==="planning" ? <>
            <td>{s.rate==null?"—":amount.format(s.rate)+" "+formatUnitLabel(s.unit,s.rate)}</td>
            <td>{s.minimum==null?"—":<DualLabel lines={labels.target(s.minimum)}/>}</td>
            <td>{s.maximum==null?"—":<DualLabel lines={labels.target(s.maximum)}/>}</td>
            <td><button type="button" onClick={()=>inspect(row)}>{status} <StockIcon name="chevron"/></button></td>
          </> : cells.map((lines,i) => <td key={i}>{!lines ? "Unavailable" : !lines.length ? <small>0</small> :
            <button type="button" onClick={()=>inspect(row,i)} aria-label={title+", "+columns[i].title+", "+movementLines(lines,byId).join(", ")}>
              <DualLabel lines={movementLines(lines,byId)}/></button>}</td>)}
          {custom && <td>{cells[0] && cells[1] ? <DualLabel lines={movementLines(cells[0],byId,cells[1])}/> : "Unavailable"}</td>}
        </tr>
        {open && rows(row.children,depth+1)}
      </Fragment>;
    });
  }
  const viewButtons = keys(views).map(key => <button type="button" key={key} aria-pressed={view===key} onClick={()=>show(key)}>
    <StockIcon name={key}/>{views[key]}</button>);
  const clearDates = () => reload({ from:"",to:"",compareFrom:"",compareTo:"" });
  const group=selected ? byGroup.get(selected.members[0].catalog?.group_id ?? "") : undefined;
  const chosen=selected && summary(selected);
  const isFiltered=filter!=="all" || query || category || !!focus;
  return <div className={css.stocks}>
    <WorkspacePanel>
      <section><h2>Stock views</h2>{viewButtons}</section>
      {view==="movements" && <section><h2>Movement type</h2>{keys(movementKinds).map(key=>
        <button type="button" key={key} aria-pressed={key===report.kind} disabled={loading}
          onClick={()=>reload({kind:key})}><StockIcon name={key}/>{movementKinds[key]}</button>)}</section>}
      <section><h2>Stock status · items</h2>{keys(statuses).map(key=>
        <button type="button" key={key} aria-pressed={filter===key} onClick={()=>{setFilter(key);resetScroll();local({filter:key})}}>
          <StockIcon name={key}/>{statuses[key]}<small>{flagged.filter(f=>f.flags[key]).length}</small></button>)}</section>
      <section><h2>Categories</h2>{["",...Array.from(categories.keys()).sort()].map(c=>
        <button type="button" key={c} aria-pressed={category===c} onClick={()=>{setCategory(c);resetScroll();local({category:c})}}>
          {!c && <StockIcon name="category"/>}{c||"All categories"}<small>{c?categories.get(c):found.length}</small></button>)}</section>
    </WorkspacePanel>
    <header className={css.tools}>
      <h1>{view==="summary"?"Stock summary":view==="planning"?"Stock planning":"Movements"}</h1>
      {view==="movements" && <strong>{movementKinds[report.kind]}</strong>}
      <div>
        <label className={css.search}><StockIcon name="search"/>
          <input type="search" aria-label="Search stock" placeholder="Search products, brands, variants" maxLength={120}
            value={query} onChange={e=>{setQuery(e.target.value);resetScroll()}} onBlur={()=>{if(query!==(params.get("q")??"")) local({})}}/></label>
        <select aria-label="Show rows by" value={basis} onChange={e=>{setBasis(e.target.value);resetScroll()}}>
          <option value="groups">Product groups</option><option value="variants">Variants</option><option value="items">Items</option>
        </select>
        {view==="movements" && <button onClick={()=>setSheet("dates")}>{custom?"Edit dates":"Compare dates"}</button>}
        {view==="planning" && data.source==="recorded" && <button onClick={recordUsage}>Record daily usage</button>}
        {basis!=="items" && <button onClick={()=>{setExpanded(new Set());resetScroll()}} title="Collapse all groups" aria-label="Collapse all groups"><StockIcon name="collapse"/></button>}
      </div>
    </header>
    <nav className={css.mini} aria-label="Stock views">{viewButtons}</nav>
    {(isFiltered || custom || report.error) && <div className={css.tags}>
      {focus && <button onClick={()=>{setFocus(undefined);resetScroll()}}>{focus.title} ×</button>}
      {category && <span>{category}</span>}{filter!=="all" && <span>{statuses[filter as keyof typeof statuses]}</span>}
      {isFiltered && <button onClick={()=>{setFocus(undefined);setFilter("all");setCategory("");setQuery("");resetScroll();local({filter:"all",q:"",category:""})}}>Clear filters ×</button>}
      {report.error && <span role="alert">{report.error}</span>}
      {(custom||report.error) && <button onClick={clearDates}>Reset dates ×</button>}
    </div>}
    {columns.some(c=>!c.read) && <p role="alert" className="p-2">Some movements could not load. Unavailable totals are not zero.</p>}
    <div className={css.scroll} ref={scroller} aria-busy={loading} tabIndex={0} role="region" aria-label="Stock table">
      <table aria-label={views[view]}><thead><tr>{head("name",basis==="groups"?"Product group":basis==="variants"?"Variant":"Item")}
        {head("available","Available now")}{view!=="movements" && head("days","Days left")}
        {view==="planning"?<>{head("rate","Daily avg.")}{head("minimum","Min")}{head("maximum","Max")}{head("action","Suggested action")}</>:
          columns.map((c,i)=>head(String(i),c.title,c.period.caption.replace(/, 20\d\d/g,"").replace("through ","")))}
        {custom && <th>Difference</th>}</tr></thead>
        <tbody>{rows(roots)}</tbody>
      </table>
      {!roots.length && <p role="status" className="p-5">No matching stock. Try changing the filters.</p>}
    </div>
    <footer><span>{loading?"Loading…":`${filtered.length} ${isFiltered?"matching ":""}items · ${data.branch.name}`}</span>
      <span>{view==="planning" ? "≈ Estimated from net weight · Forecast from "+(data.source==="dispatch"?"dispatches":"recorded usage")
        : "Posted movements · Manila time"}</span></footer>
    {sheet==="dates" && <StockPanel title="Compare dates" subtitle="Manila time · Up to 31 days per period" close={close}>
      <form onSubmit={e=>{e.preventDefault();const values=new FormData(e.currentTarget);reload(Object.fromEntries(keys(dateFields).map(k=>[k,String(values.get(k))])));}}>
        {keys(dateFields).map(key=><label key={key}>{dateFields[key]}<input type="date" name={key} required min="2000-01-01" max={data.today} defaultValue={params.get(key)??""}/></label>)}
        <button className={css.primary}>Apply dates</button>
        {custom && <button type="button" onClick={clearDates}>Standard periods</button>}
      </form>
    </StockPanel>}
    {selected && chosen && (selectedColumn && selection ?
      <MovementPanel name={titles.get(selected.key)!} column={selectedColumn} lines={selection} close={close} slug={slug} branch={data.branch.name} catalog={byId}/> :
      <StockPanel title={titles.get(selected.key)!} subtitle={data.branch.name+" · Current stock"} close={close}>
        <div className={css.total}>Available now <DualLabel lines={planningLines(selected.members,weights,chosen).stock}/></div>
        <p>{chosen.days==null?"Coverage unavailable":days.format(chosen.days)+" days left"} · {chosen.countFallback?"By box":"By "+formatUnitLabel(chosen.unit,1)}</p>
        <h3>Stock by item</h3>
        {selected.members.map(m=><div key={m.item.id} className={css.pair}>
          {data.products.some(p=>p.id===m.item.id)?<button type="button" className={css.link}
            onClick={()=>{close();openProduct(m.item.id)}}>{m.item.name} →</button>:<span>{m.item.name}</span>}
          <button type="button" className={css.link} onClick={()=>router.push("/company/"+slug+"/operations/inventory/trace?view=card&branch="+data.branch.id+"&product="+m.item.id)}>Stock Card</button>
          <DualLabel lines={planningLines([m],weights,summarizePlanning([m],group,data.today,weights)).stock}/>
        </div>)}
        {group && <GroupSettings slug={slug} group={group}/>}
        <button className={css.primary} onClick={()=>{close();setFocus({title:titles.get(selected.key)!,ids:new Set(selected.members.map(m=>m.item.id))});show("movements");resetScroll()}}>View movements →</button>
      </StockPanel>)}
  </div>;
}
