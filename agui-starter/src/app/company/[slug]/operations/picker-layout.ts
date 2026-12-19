import type { PickerTileAppearance } from "@/lib/operations-picker-layout.types";
import { pickerCardLabel } from "./catalog-guide";
import { defaultPickerTileLabel } from "./picker-appearance";
import type { PickerProduct } from "./types";

export function pickerLayoutGroupKey(key: string, product: PickerProduct) {
  return product.group_id ?? "legacy:" + key;
}

export function pickerLayoutCardKey(options: PickerProduct[]) {
  const item = options[0];
  if (item.card_by) return item.card_by + ":" + pickerCardLabel(item.card_by, item.section, item).toLowerCase();
  return options.length > 1 ? JSON.stringify([item.caption, item.unit]) : item.id;
}

export function pickerLayoutCardName(options: PickerProduct[]) {
  const item = options[0];
  return item.card_by ? pickerCardLabel(item.card_by, item.section, item)
    : options.length > 1 ? item.caption || item.name : item.name;
}

export function pickerLayoutAppearance(title: string, options: PickerProduct[], override?: PickerTileAppearance, groupColor?: string) {
  const item = options[0];
  const defaultLabel = (product: PickerProduct) => defaultPickerTileLabel(title, product.form, product.caption, product.name);
  const labelFor = (product: PickerProduct) => product.tile_label || defaultLabel(product);
  const commonLabel = options.every((product) => labelFor(product) === labelFor(item)) ? labelFor(item) : "";
  const commonColor = options.every((product) => (product.tile_color ?? "") === (item.tile_color ?? "")) ? item.tile_color ?? "" : "";
  if (!override) return { label: commonLabel, color: options.length > 1 && item.group_id ? groupColor ?? "" : commonColor };
  const automatic = options.every((product) => defaultLabel(product) === defaultLabel(item)) ? defaultLabel(item) : "";
  return { label: override.label || automatic, color: override.color };
}
