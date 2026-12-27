"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CatalogChoice } from "@/lib/db.types";
import type { PickerLayout } from "@/lib/operations-picker-layout.types";
import { cardModes } from "../../../catalog-guide";
import { catalogHierarchy } from "../../../catalog-hierarchy";
import { pickerTileColors } from "../../../picker-appearance";
import { groupOptions } from "../../../picker-display";
import { pickerLayoutCardKey } from "../../../picker-layout";
import { PickerLayoutEditor } from "../../../picker-layout-editor";
import { stationControl, stationPrimary, stationSecondary } from "../../../station-controls";
import type { CardMode, CatalogGroup } from "../../../types";
import { catalogPickerProduct, type CatalogPreviewProduct } from "../catalog-preview-product";
import { saveCatalogGroup } from "../catalog-management-actions";
import { choicesFor } from "../catalog-options";
import { InlineCatalogOption } from "../new/inline-catalog-option";

export function CatalogGroupForm({ slug, root, group, options, products, layout }: {
  slug: string; root: string; group?: CatalogGroup; options: CatalogChoice[]; products: CatalogPreviewProduct[]; layout: PickerLayout;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState({
    department: group?.department ?? "", category: group?.category ?? "", name: group?.name ?? "",
    card_by: group?.card_by ?? "item", tile_color: group?.tile_color ?? "", archived: group?.archived ?? false,
  });
  const [added, setAdded] = useState<CatalogChoice[]>([]);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, startSaving] = useTransition();
  const departments = choicesFor([...added, ...options], "department", "", draft.department);
  const categories = choicesFor([...added, ...options], "category", draft.department, draft.category);
  const groupKey = group?.id ?? "";
  const choices = groupOptions(products.map((item) => catalogPickerProduct(item, group ?? draft)));
  const hierarchy = catalogHierarchy(products.map((item) => catalogPickerProduct(item, draft)), (item) => item, layout)[0];
  const saved = layout.groups[groupKey];
  const order = new Map(saved?.cards.map((entry, index) => [entry.key, index]));
  choices.sort((a, b) => (order.get(pickerLayoutCardKey(a)) ?? Number.MAX_SAFE_INTEGER)
    - (order.get(pickerLayoutCardKey(b)) ?? Number.MAX_SAFE_INTEGER));
  function save() {
    setMessage("");
    startSaving(async () => {
      const result = await saveCatalogGroup(slug, group?.id ?? null, group?.version ?? null, draft);
      if (!result.group) return setMessage(result.error ?? "Could not save the product group.");
      router.replace(root + "/groups?group=" + result.group + "&saved=1");
      router.refresh();
    });
  }

  return <section className="rounded-xl border border-border bg-card p-4">
    <h2 className="text-lg font-semibold">{group ? "Edit " + group.name : "Add product group"}</h2>
    <form onSubmit={(event) => { event.preventDefault(); save(); }} className="mt-3 space-y-3">
      <label className="block font-medium">Group name
        <input className={stationControl} required maxLength={80} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
      </label>
      <label className="block font-medium">Department
        <select className={stationControl} value={draft.department} onChange={(event) => setDraft({ ...draft, department: event.target.value, category: "" })}>
          <option value="">No department</option>{departments.map((value) => <option key={value}>{value}</option>)}
        </select>
      </label>
      <InlineCatalogOption slug={slug} kind="department" title="department" onSave={(option) => {
        setAdded([...added, option]); setDraft({ ...draft, department: option.label, category: "" });
      }} />
      <label className="block font-medium">Category
        <select className={stationControl} required value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>
          <option value="">Select a category</option>{categories.map((value) => <option key={value}>{value}</option>)}
        </select>
      </label>
      <InlineCatalogOption slug={slug} kind="category" title="category" parent={draft.department} onSave={(option) => {
        setAdded([...added, option]); setDraft({ ...draft, category: option.label });
      }} />
      <label className="block font-medium">Show choices by
        <select className={stationControl} value={draft.card_by} onChange={(event) => setDraft({ ...draft, card_by: event.target.value as CardMode })}>
          {cardModes.map(({ value, label }) => <option value={value} key={value}>{label}</option>)}
        </select>
      </label>
      {hierarchy && <p className="text-sm text-muted-foreground">
        Inventory preview · {draft.name} → {hierarchy.children.map(({ label }) => label).join(" · ")}
      </p>}
      <label className="block font-medium">Shared tile default color
        <select className={stationControl} value={draft.tile_color} onChange={(event) => setDraft({ ...draft, tile_color: event.target.value })}>
          {pickerTileColors.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select>
      </label>
      {group && <label className="flex min-h-11 items-center gap-2"><input type="checkbox"
        checked={draft.archived} onChange={(event) => setDraft({ ...draft, archived: event.target.checked })} />
        Hide from new product setup
      </label>}
      {message && <p role="alert">{message}</p>}
      <button className={stationPrimary} disabled={pending}>{pending ? "Saving…" : "Save product group"}</button>
    </form>
    {group && choices.length > 0 && <div className="mt-4 space-y-2 border-t border-border pt-3">
      <p>These choices are shared by Receive, Send, Stock &amp; Planning, and Movements.</p>
      <Link className={stationSecondary} href={`/company/${slug}/operations/stock-planning?group=${group.id}`}>Planning settings</Link>
      <button type="button" className={stationSecondary} onClick={() => setEditing(true)}>Edit picker cards</button>
      {editing && <PickerLayoutEditor workspace={slug} groups={[{
        key: group.id, title: group.name, choices, saved, color: group.tile_color ?? undefined,
      }]} onDismiss={() => setEditing(false)} onSave={() => { setEditing(false); router.refresh(); }} />}
    </div>}
  </section>;
}
