import type { PickerProduct } from "./types";
import { pickerCardLabel } from "./catalog-guide";

export const pinLimit = 3;

export function riceSize(label: string) {
  const weight = label.trim().match(/^(\d+(?:\.\d+)?)\s*kg$/i);
  if (weight) return { label: `${weight[1]} kg`, order: Number(weight[1]) };
  if (/^loose(?:\s|$)/i.test(label.trim())) return { label: "Loose", order: -1 };
}

export function riceHeadingSize(title: string) {
  const size = title.match(/^rice(?:\s*[·–-]\s*|\s+)(.+)$/i)?.[1];
  return size ? riceSize(size) : undefined;
}

export function isRiceGroup(item: PickerProduct) {
  return item.section.trim().toLowerCase() === "rice" || Boolean(riceHeadingSize(item.section));
}

export function readPickerPins(storageKey: string) {
  const saved: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? "null");
  return Array.isArray(saved)
    ? [...new Set(saved.filter((value): value is string => typeof value === "string"))].slice(0, pinLimit)
    : null;
}

export function collectPickerSections(products: PickerProduct[], query: string) {
  const words = query.trim().toLowerCase().split(/\s+/);
  const sections = new Map<string, { key: string; title: string; order: number; products: PickerProduct[] }>();
  for (const item of products) {
    const search = [item.name, item.brand, item.caption, item.category, item.section, item.department,
      item.product_line, item.form, item.pack_format, item.pack_size, item.pack_unit, item.sku, item.tile_label].join(" ").toLowerCase();
    const tokens = search.split(/[^\p{L}\p{N}]+/u);
    if (!words.every((word) => word.length === 1 ? tokens.includes(word) : search.includes(word))) continue;
    const key = item.group_id || JSON.stringify([item.category, item.section]);
    const section = sections.get(key) ?? { key, title: item.section, order: item.section_order, products: [] };
    section.order = Math.min(section.order, item.section_order);
    section.products.push(item);
    sections.set(key, section);
  }
  return sections;
}

export function orderedPickerSections(sections: ReturnType<typeof collectPickerSections>, include: (items: PickerProduct[]) => boolean) {
  return [...sections.values()]
    .map((section) => ({ ...section, choices: groupOptions(section.products).filter(include) }))
    .filter((section) => section.choices.length)
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title) || a.key.localeCompare(b.key));
}

export function groupOptions(items: PickerProduct[]) {
  const cardMode = items[0]?.card_by;
  const groups = new Map<string, PickerProduct[]>();
  for (const item of items) {
    const key = cardMode ? pickerCardLabel(cardMode,item.section,item).toLowerCase()
      : item.brand && item.caption ? JSON.stringify([item.caption, item.unit]) : item.id;
    const options = groups.get(key) ?? [];
    options.push(item);
    groups.set(key, options);
  }
  if (cardMode === "pack") {
    return [...groups.values()].sort(([a], [b]) => {
      const weight = (p: PickerProduct) => (p.pack_size ?? -1) * (p.pack_unit?.toLowerCase() === "kg" ? 1000 : 1);
      return weight(b) - weight(a);
    });
  }
  if (cardMode) return [...groups.values()];
  return [...groups.values()].flatMap((options) =>
    new Set(options.map((item) => item.brand)).size === options.length ? [options] : options.map((item) => [item]));
}
