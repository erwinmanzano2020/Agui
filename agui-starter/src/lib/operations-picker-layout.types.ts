export type PickerTileAppearance = { label: string; color: string };
export type PickerLayoutCard = { key: string; appearance?: PickerTileAppearance };
export type PickerGroupLayout = { revision: number; cards: PickerLayoutCard[] };
export type PickerGroupOrder = { revision: number; keys: string[] };
export type PickerLayout = {
  can_edit: boolean; groups: Record<string, PickerGroupLayout>;
  group_order?: PickerGroupOrder | null; group_colors?: Record<string, string>;
};

export const emptyPickerLayout: PickerLayout = { can_edit: false, groups: {} };
