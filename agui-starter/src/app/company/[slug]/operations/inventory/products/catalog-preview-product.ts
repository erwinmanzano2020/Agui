import type { CardMode, PickerProduct, PickerSettings } from "../../types";

export type CatalogPreviewProduct = Pick<PickerSettings, "id" | "name" | "sku" | "group_id" | "brand" | "product_line"
  | "form" | "pack_format" | "pack_size" | "pack_unit" | "base_unit" | "caption" | "tile_label" | "tile_color">;

export function catalogPreviewProduct(item: CatalogPreviewProduct): CatalogPreviewProduct {
  const { id, name, sku, group_id, brand, product_line, form, pack_format, pack_size, pack_unit, base_unit, caption, tile_label, tile_color } = item;
  return { id, name, sku, group_id, brand, product_line, form, pack_format, pack_size, pack_unit, base_unit, caption, tile_label, tile_color };
}

export function catalogPickerProduct(item: CatalogPreviewProduct, group: {
  name: string; category: string; department: string; card_by: CardMode;
}): PickerProduct {
  return { ...item, pack_size: item.pack_size ? Number(item.pack_size) : null, unit: item.base_unit, units: [],
    section: group.name, category: group.category, department: group.department, card_by: group.card_by, section_order: 100 };
}
