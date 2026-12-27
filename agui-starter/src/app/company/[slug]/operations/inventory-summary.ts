export type InventoryIdentity = {
  id: string;
  name: string;
  groupId?: string | null;
  group?: string | null;
  category?: string | null;
  brand?: string | null;
  line?: string | null;
  form?: string | null;
  packFormat?: string | null;
  packSize?: number | null;
  packUnit?: string | null;
};

export function matchesInventory(item: InventoryIdentity, query: string, category: string) {
  if (category && item.category !== category) return false;
  const text = [item.name, item.group, item.category, item.brand, item.line, item.form, item.packSize, item.packUnit]
    .join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}
