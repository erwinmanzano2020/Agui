import type { PickerLayout } from "@/lib/operations-picker-layout.types";
import { pickerCardLabel } from "./catalog-guide";
import { eggPickerSize } from "./picker-appearance";
import type { PickerProduct } from "./types";

export type InventoryNode<T> = { key: string; label: string; members: T[]; children: InventoryNode<T>[] };

export type HierarchyProduct = Pick<PickerProduct, "id" | "name" | "section"> &
  Partial<Pick<PickerProduct, "group_id" | "card_by" | "brand" | "form" | "pack_size" | "pack_unit" | "pack_format">>;

export function catalogHierarchy<T>(members: T[], product: (member: T) => HierarchyProduct, layout?: PickerLayout) {
  const groups = new Map<string, InventoryNode<T>>();
  for (const member of members) {
    const item = product(member);
    const key = item.group_id ?? `legacy:${item.section}`;
    const group = groups.get(key) ?? { key, label: item.section || item.name, members: [], children: [] };
    group.members.push(member);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    const cards = new Map<string, InventoryNode<T>>();
    const exact = new Map<string, InventoryNode<T>>();
    for (const member of group.members) {
      const item = product(member);
      const mode = item.card_by;
      const form = item.form?.trim().replace(/^slice\s+(?=#)/i, "Sliced ");
      const label = mode === "form" && form && form.toLowerCase() !== "standard" ? form
        : mode === "brand" || mode === "pack" ? pickerCardLabel(mode, group.label, item) : "";
      const optionKey = JSON.stringify([group.key, mode, label.toLowerCase()]);
      const parent = label ? cards.get(optionKey) ?? { key: optionKey, label, members: [], children: [] } : null;
      const leaf = exact.get(item.id) ?? { key: item.id, label: label && mode === "form" && item.brand
        ? [item.brand, item.pack_size && item.pack_unit ? `${item.pack_size} ${item.pack_unit}` : ""].filter(Boolean).join(" · ")
        : item.name, members: [], children: [] };
      leaf.members.push(member);
      if (!exact.has(item.id)) {
        exact.set(item.id, leaf);
        (parent?.children ?? group.children).push(leaf);
      }
      if (parent) {
        parent.members.push(member);
        cards.set(optionKey, parent);
      }
    }
    group.children.push(...[...cards.values()].map((card) => card.children.length === 1
      && (product(card.members[0]).card_by !== "form" || /^eggs?$/i.test(group.label))
      ? { ...card.children[0], label: card.label } : card));
    const positions = new Map(layout?.groups[group.key]?.cards.map(({ key }, index) => [key, index]));
    const rank = (node: InventoryNode<T>) => Math.min(...node.members.map((member) => {
      const item = product(member);
      const key = item.card_by ? item.card_by + ":" + pickerCardLabel(item.card_by, group.label, item).toLowerCase() : item.id;
      return positions.get(key) ?? Number.MAX_SAFE_INTEGER;
    }));
    const eggRank = (node: InventoryNode<T>) => /^eggs?$/i.test(group.label)
      ? eggPickerSize([node.label, product(node.members[0]).form]).rank : 0;
    group.children.sort((a, b) => rank(a) - rank(b) || eggRank(a) - eggRank(b) || a.label.localeCompare(b.label));
  }
  const positions = new Map(layout?.group_order?.keys.map((key, index) => [key, index]));
  return [...groups.values()].sort((a, b) => (positions.get(a.key) ?? Infinity) - (positions.get(b.key) ?? Infinity)
    || a.label.localeCompare(b.label));
}
