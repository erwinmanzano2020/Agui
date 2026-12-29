// src/lib/db.types.ts
// NOTE: Hand-maintained subset. Replace with CLI-generated types when available.
export type StockReturnDetails = {
  destination: string; branch: string;
  lines: { product: string; name: string; unit: string; sent: number; remaining: number; display: string; whole: boolean;
    weightMode?: "fixed" | "variable" | null; fixedWeightG?: number | null }[];
};
export type StockReturnHistory = {
  id: string; release: string; at: string; branch: string; destination: string; reason: string; receiver: string;
  items: { name: string; unit: string; restocked: number; held: number; restockedWeightG?: number | null; heldWeightG?: number | null }[];
};

export type StationReturns = {
  receivers: { id: string; name: string }[];
  checkers: { id: string; name: string }[];
  queue: HeldReturn[];
};
export type HeldReturn = {
  receipt: string; release: string; product: string; name: string; unit: string;
  pending: number; reason: string; at: string; destination: string; whole: boolean;
};
export type ReturnRelease = { id: string; destination: string; at: string };
export type ReturnDecisionHistory = {
  id: string; receipt: string; release: string; at: string; branch: string; destination: string;
  checker: string; reason: string; name: string; unit: string; restocked: number; writtenOff: number;
};
type PairedReturnAuth = { p_slug: string; p_session: string; p_employee: string; p_pin: string };
type PairedReturnResult = { status: "device" | "forbidden" | "locked" | "pin" } | { status: "saved"; id: string };

export type PlanningSupply = {
  id: string; kind: "delivery" | "batch"; day: string; label: string;
  quantity: number; unit: string; matchesUnit: boolean; scheduled?: boolean; batch?: string | null;
};
export type PlanningWeights = Record<string, { availableKg: number | null; dailyKg: number | null; fixedKg: number | null; knownKg?: number; pendingBoxes?: number }>;
export type CatalogChoice = {
  kind: "unit" | "department" | "category" | "brand" | "form" | "product_line"; parent: string; label: string; archived?: boolean;
};

export type CatalogBulkRow = {
  id: string; version: string; name: string; sku: string; group_id: string; brand: string;
  form: string; pack_format: string; pack_size: string; pack_unit: string;
};

export type PlanningProduct = {
  id: string; name: string; sku: string | null; unit: string; available: number | null;
  mixed: boolean; dailyUse: number | null; usageDays: number; activeDays?: number; usageRecent?: boolean; historyModel?: "recent" | "weekly" | "four-week" | "yearly" | null; supply: PlanningSupply[];
};
export type PlanningGroup = {
  id: string; name: string; category: string; breakdown: "brand" | "form" | "variant";
  substitutes: boolean; cardSubstitutes?: boolean; basis?: "auto" | "count" | "kg"; restockDays: number | null; bufferDays: number;
};
export type PlanningReceipt = { id: string; delivery: string; at: string; quantity: number; free: number };
export type PlanningUsageDay = { product: string; unit: string; quantity: number }[];
export type StockPlanning = {
  today: string; branch: { id: string; name: string }; source: "dispatch" | "recorded";
  products: PlanningProduct[]; batches: { id: string; name: string; output: string | null }[];
};

export type SavedReleaseReceipt = {
  id: string; branch: string; destination: string; released_at: string; dispatcher: string | null;
  handoff: { prepared_by: string; checked_by: string; mode: "pickup" | "delivery"; to: string } | null;
  lines: { name: string; display: string; net_weight_g?: number | null }[];
};

export type StationStockForecast = {
  today: string;
  groups?: Record<string, { breakdown: "brand" | "form" | "variant"; substitutes?: boolean; totalState?: "known" | "out" | "unknown" | "variants"; available: number | null; unit: string; days: number | null; alerts: number }>;
  products: Record<string, { coverageReason?: "out" | "stock" | "no_usage" | "stale" | "history" | null; dailyUse?: number | null; days: number | null; attention: boolean | null; available?: number | null; mixed?: boolean; shortOn?: string | null; next: { day: string; kind: "delivery" | "batch" } | null }>;
};

export type StationStockQuantity = { quantity: number; unit: string };
export type OperationsMovementLine = StationStockQuantity & {
  reference: string; at: string; label: string; context: string | null; weightG: number | null;
  item: {
    id: string; name: string; groupId: string | null; group: string | null; category: string | null;
    brand: string | null; line: string | null; form: string | null; packSize: number | null;
    packUnit: string | null; packFormat: string | null;
  };
};
export type StationStockMovement = StationStockQuantity & { at: string; label: string; destination: string | null; weightG?: number | null };
export type StationStockItem = {
  checking: StationStockQuantity[];
  processing: StationStockQuantity[];
  latest: StationStockMovement | null;
  recent?: StationStockMovement[];
};

export type PhysicalCountLine = { name: string; unit: string; expected: number; counted: number;
  tracksWeight?: boolean; expectedWeightG?: number | null; countedWeightG?: number | null };

export type PhysicalCountUnit = { code: string; label: string; factor: number; whole: boolean };

export type PhysicalCountProduct = {
  id: string; name: string; sku: string | null; unit: string; expected: number; whole: boolean; mixed: boolean;
  tracksWeight?: boolean; expectedWeightG?: number | null;
};

export type PhysicalCountWorkspace = {
  canManage: boolean;
  branches: { id: string; name: string }[];
  products: PhysicalCountProduct[];
  pending: { id: string; submittedAt: string; countedBy: string; lines: PhysicalCountLine[] }[];
};

export type PhysicalCountUnitWorkspace = Omit<PhysicalCountWorkspace, "products"> & {
  products: (PhysicalCountProduct & { units: PhysicalCountUnit[] })[];
};

export type PairedCountItem = { status: "forbidden" | "mixed" } | {
  status: "ready"; people: { id: string; name: string }[];
  unit: string; expected: number; units: PhysicalCountUnit[];
};

export type PhysicalCountHistory = {
  id: string; branch: string; at: string; reason: string; reviewedBy: string; items: PhysicalCountLine[];
};

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type AppInboxRow = {
  id: string;
  entity_id: string;
  kind: string;
  title: string;
  body: string | null;
  ref: Json | null;
  created_at: string;
  read_at: string | null;
};

export type AppRow = {
  key: string;
  name: string;
  category: string | null;
  tags: string[];
  default_settings: Json;
  created_at: string;
  updated_at: string;
};

export type TileAssignmentRow = {
  id: string;
  entity_id: string;
  app_key: string;
  context: Json | null;
  visible: boolean;
  created_at: string;
};

export type AppVisibilityRuleRow = {
  app_key: string;
  min_role: "customer" | "employee" | "owner" | "gm" | null;
  require_policies: string[];
  created_at: string;
};

export type AppInboxInsert = {
  id?: string;
  entity_id: string;
  kind: string;
  title: string;
  body?: string | null;
  ref?: Json | null;
  created_at?: string;
  read_at?: string | null;
};

export type AppInboxUpdate = {
  id?: string;
  entity_id?: string;
  kind?: string;
  title?: string;
  body?: string | null;
  ref?: Json | null;
  created_at?: string;
  read_at?: string | null;
};

export type IdentityEntityRow = {
  id: string;
  kind: "person" | "business" | "gm";
  primary_identifier: string | null;
  profile: Json | null;
  created_at: string;
};

export type IdentityEntityInsert = {
  id?: string;
  kind: IdentityEntityRow["kind"];
  primary_identifier?: string | null;
  profile?: Json | null;
  created_at?: string;
};

export type IdentityEntityUpdate = Partial<IdentityEntityInsert>;

export type IdentifierRow = {
  id: string;
  entity_id: string;
  kind: "phone" | "email" | "qr" | "gov_id";
  value: string;
  verified_at: string | null;
};

export type IdentifierInsert = {
  id?: string;
  entity_id: string;
  kind: IdentifierRow["kind"];
  value: string;
  verified_at?: string | null;
};

export type IdentifierUpdate = Partial<IdentifierInsert>;

export type EntitlementRow = {
  entity_id: string;
  code: string;
  source: string | null;
  granted_at: string;
};

export type EntitlementInsert = {
  entity_id: string;
  code: string;
  source?: string | null;
  granted_at?: string;
};

export type EntitlementUpdate = Partial<EntitlementInsert>;

export type EntityIdentifierRow = {
  id: string;
  entity_id: string;
  identifier_type: "EMAIL" | "PHONE" | string | null;
  identifier_value: string | null;
  issuer: string | null;
  value_norm: string;
  is_primary?: boolean | null;
  fingerprint: string;
  value_hash?: string | null;
  meta: Json | null;
  verified_at: string | null;
  added_by_entity_id: string | null;
  created_at: string;
  updated_at: string | null;
};

export type EntityIdentifierInsert = {
  id?: string;
  entity_id: string;
  identifier_type?: EntityIdentifierRow["identifier_type"];
  identifier_value?: string | null;
  issuer?: string | null;
  value_norm: string;
  is_primary?: boolean | null;
  value_hash?: string | null;
  meta?: Json | null;
  verified_at?: string | null;
  added_by_entity_id?: string | null;
  fingerprint?: string;
  created_at?: string;
  updated_at?: string | null;
};

export type EntityIdentifierUpdate = Partial<EntityIdentifierInsert>;

export type EntityApplicationRow = {
  id: string;
  applicant_entity_id: string;
  kind: string;
  payload: Json | null;
  status: "pending" | "approved" | "rejected";
  decided_by_entity_id: string | null;
  decided_at: string | null;
  processed_at: string | null;
  created_at: string;
  target_brand_id: string | null;
};

export type EntityApplicationInsert = {
  id?: string;
  applicant_entity_id: string;
  kind: string;
  payload?: Json | null;
  status?: EntityApplicationRow["status"];
  decided_by_entity_id?: string | null;
  decided_at?: string | null;
  processed_at?: string | null;
  created_at?: string;
  target_brand_id?: string | null;
};

export type EntityApplicationUpdate = Partial<EntityApplicationInsert>;

export type BrandMembershipRow = {
  id: string;
  entity_id: string;
  brand_id: string;
  created_at: string;
};

export type BrandMembershipInsert = {
  id?: string;
  entity_id: string;
  brand_id: string;
  created_at?: string;
};

export type BrandMembershipUpdate = Partial<BrandMembershipInsert>;

export type StaffEnrollment = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  submitted_at: string;
};

export type EmployeeRow = {
  id: string;
  house_id: string;
  staff_enrollment_id?: string | null;
  code: string;
  entity_id: string | null;
  full_name: string;
  photo_url?: string | null;
  photo_path?: string | null;
  rate_per_day: number;
  status: "active" | "inactive";
  branch_id: string | null;
  position_title?: string | null;
  created_at: string;
  updated_at: string | null;
};

export type EmployeeInsert = {
  id?: string;
  house_id: string;
  staff_enrollment_id?: string | null;
  code?: string;
  entity_id?: string | null;
  full_name?: string;
  photo_url?: string | null;
  photo_path?: string | null;
  rate_per_day?: number;
  status?: EmployeeRow["status"];
  branch_id?: string | null;
  position_title?: string | null;
  created_at?: string;
  updated_at?: string | null;
};

export type EmployeeUpdate = Partial<EmployeeInsert>;

export type DtrSegmentRow = {
  id: string;
  house_id: string;
  employee_id: string;
  work_date: string;
  time_in: string | null;
  time_out: string | null;
  hours_worked: number | null;
  overtime_minutes: number;
  source: "manual" | "bulk" | "pos" | "system";
  status: "open" | "closed" | "corrected";
  created_at: string;
};

export type DtrSegmentInsert = {
  id?: string;
  house_id?: string;
  employee_id: string;
  work_date: string;
  time_in?: string | null;
  time_out?: string | null;
  hours_worked?: number | null;
  overtime_minutes?: number;
  source?: DtrSegmentRow["source"];
  status?: DtrSegmentRow["status"];
  created_at?: string;
};

export type DtrSegmentUpdate = Partial<DtrSegmentInsert>;

export type HrScheduleTemplateRow = {
  id: string;
  house_id: string;
  name: string;
  timezone: string;
  created_at: string;
};

export type HrScheduleTemplateInsert = {
  id?: string;
  house_id: string;
  name: string;
  timezone?: string;
  created_at?: string;
};

export type HrScheduleTemplateUpdate = Partial<HrScheduleTemplateInsert>;

export type HrScheduleWindowRow = {
  id: string;
  house_id: string;
  schedule_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  break_start: string | null;
  break_end: string | null;
  created_at: string;
};

export type HrScheduleWindowInsert = {
  id?: string;
  house_id: string;
  schedule_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  break_start?: string | null;
  break_end?: string | null;
  created_at?: string;
};

export type HrScheduleWindowUpdate = Partial<HrScheduleWindowInsert>;

export type HrBranchScheduleAssignmentRow = {
  id: string;
  house_id: string;
  branch_id: string;
  schedule_id: string;
  effective_from: string;
  created_at: string;
};

export type HrBranchScheduleAssignmentInsert = {
  id?: string;
  house_id: string;
  branch_id: string;
  schedule_id: string;
  effective_from: string;
  created_at?: string;
};

export type HrBranchScheduleAssignmentUpdate = Partial<HrBranchScheduleAssignmentInsert>;

export type HrOvertimePolicyRow = {
  house_id: string;
  timezone: string;
  ot_mode: string;
  min_ot_minutes: number;
  rounding_minutes: number;
  rounding_mode: string;
  created_at: string;
};

export type HrOvertimePolicyInsert = {
  house_id: string;
  timezone?: string;
  ot_mode?: string;
  min_ot_minutes?: number;
  rounding_minutes?: number;
  rounding_mode?: string;
  created_at?: string;
};

export type HrOvertimePolicyUpdate = Partial<HrOvertimePolicyInsert>;

export type HrPayPolicyRow = {
  house_id: string;
  minutes_per_day_default: number;
  derive_minutes_from_schedule: boolean;
  ot_multiplier: number;
  created_at: string;
};

export type HrPayPolicyInsert = {
  house_id: string;
  minutes_per_day_default?: number;
  derive_minutes_from_schedule?: boolean;
  ot_multiplier?: number;
  created_at?: string;
};

export type HrPayPolicyUpdate = Partial<HrPayPolicyInsert>;

export type HrPayrollRunRow = {
  id: string;
  house_id: string;
  period_start: string;
  period_end: string;
  status: "draft" | "finalized" | "posted" | "paid" | "cancelled";
  created_by: string | null;
  created_at: string;
  finalized_at: string | null;
  finalized_by: string | null;
  finalize_note: string | null;
  posted_at: string | null;
  posted_by: string | null;
  post_note: string | null;
  paid_at: string | null;
  paid_by: string | null;
  payment_method: string | null;
  payment_note: string | null;
  reference_code: string | null;
  adjusts_run_id: string | null;
};

export type HrPayrollRunInsert = {
  id?: string;
  house_id: string;
  period_start: string;
  period_end: string;
  status?: HrPayrollRunRow["status"];
  created_by?: string | null;
  created_at?: string;
  finalized_at?: string | null;
  finalized_by?: string | null;
  finalize_note?: string | null;
  posted_at?: string | null;
  posted_by?: string | null;
  post_note?: string | null;
  paid_at?: string | null;
  paid_by?: string | null;
  payment_method?: string | null;
  payment_note?: string | null;
  reference_code?: string | null;
  adjusts_run_id?: string | null;
};

export type HrPayrollRunUpdate = Partial<HrPayrollRunInsert>;

export type HrPayrollRunItemRow = {
  id: string;
  run_id: string;
  house_id: string;
  employee_id: string;
  work_minutes: number;
  overtime_minutes_raw: number;
  overtime_minutes_rounded: number;
  missing_schedule_days: number;
  open_segment_days: number;
  corrected_segment_days: number;
  notes: Json;
  created_at: string;
};

export type HrPayrollRunItemInsert = {
  id?: string;
  run_id: string;
  house_id: string;
  employee_id: string;
  work_minutes?: number;
  overtime_minutes_raw?: number;
  overtime_minutes_rounded?: number;
  missing_schedule_days?: number;
  open_segment_days?: number;
  corrected_segment_days?: number;
  notes?: Json;
  created_at?: string;
};

export type HrPayrollRunItemUpdate = Partial<HrPayrollRunItemInsert>;

export type HrPayrollRunDeductionRow = {
  id: string;
  run_id: string;
  house_id: string;
  employee_id: string;
  label: string;
  amount: number;
  created_by: string;
  created_at: string;
};

export type HrPayrollRunDeductionInsert = {
  id?: string;
  run_id: string;
  house_id: string;
  employee_id: string;
  label: string;
  amount: number;
  created_by: string;
  created_at?: string;
};

export type HrPayrollRunDeductionUpdate = Partial<HrPayrollRunDeductionInsert>;

export type HrReferenceCounterRow = {
  year: number;
  last_value: number;
};

export type HrReferenceCounterInsert = {
  year: number;
  last_value?: number;
};

export type HrReferenceCounterUpdate = Partial<HrReferenceCounterInsert>;

export type BrandOwnerRow = {
  id: string;
  entity_id: string;
  brand_id: string;
  created_at: string;
};

export type BrandOwnerInsert = {
  id?: string;
  entity_id: string;
  brand_id: string;
  created_at?: string;
};

export type BrandOwnerUpdate = Partial<BrandOwnerInsert>;

export type ProfileRow = {
  id: string;
  is_gm: boolean | null;
};

export type ProfileInsert = {
  id: string;
  is_gm?: boolean | null;
};

export type ProfileUpdate = Partial<ProfileInsert>;

export type EntityRow = {
  id: string;
  display_name: string | null;
  profile: Json | null;
  is_gm: boolean | null;
  created_at: string;
  updated_at: string | null;
};

export type EntityInsert = {
  id?: string;
  display_name?: string | null;
  profile?: Json | null;
  is_gm?: boolean | null;
  created_at?: string;
  updated_at?: string | null;
};

export type EntityUpdate = Partial<EntityInsert>;

export type GuildRow = {
  id: string;
  slug: string;
  name: string;
  guild_type: string;
  created_at: string;
  updated_at: string | null;
};

export type GuildInsert = {
  id?: string;
  slug: string;
  name: string;
  guild_type: string;
  created_at?: string;
  updated_at?: string | null;
};

export type GuildUpdate = Partial<GuildInsert>;

export type HouseRow = {
  id: string;
  guild_id: string | null;
  slug: string;
  name: string;
  brand_name?: string | null;
  house_type: string | null;
  created_at: string;
  logo_url?: string | null;
  tagline?: string | null;
};

export type HouseInsert = {
  id?: string;
  guild_id?: string | null;
  slug: string;
  name: string;
  brand_name?: string | null;
  house_type?: string | null;
  created_at?: string;
  logo_url?: string | null;
  tagline?: string | null;
};

export type HouseUpdate = Partial<HouseInsert>;

export type GuildRoleRow = {
  id: string;
  guild_id: string;
  entity_id: string;
  role: string;
  created_at: string;
};

export type GuildRoleInsert = {
  id?: string;
  guild_id: string;
  entity_id: string;
  role: string;
  created_at?: string;
};

export type GuildRoleUpdate = Partial<GuildRoleInsert>;

export type ItemRow = {
  id: string;
  house_id: string | null;
  slug: string | null;
  name: string;
  short_name: string | null;
  brand: string | null;
  category: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  is_sellable: boolean;
  is_raw_material: boolean;
  is_repacked: boolean;
  is_bundle: boolean;
  allow_in_pos: boolean;
  global_item_id: string | null;
  track_inventory: boolean;
  meta: Json;
  created_at: string;
  updated_at: string | null;
};

export type ItemInsert = {
  id?: string;
  house_id?: string | null;
  slug?: string | null;
  name: string;
  short_name?: string | null;
  brand?: string | null;
  category?: string | null;
  category_id?: string | null;
  subcategory_id?: string | null;
  is_sellable?: boolean;
  is_raw_material?: boolean;
  is_repacked?: boolean;
  is_bundle?: boolean;
  allow_in_pos?: boolean;
  global_item_id?: string | null;
  track_inventory?: boolean;
  meta?: Json;
  created_at?: string;
  updated_at?: string | null;
};

export type ItemUpdate = Partial<ItemInsert>;

export type ItemUomRow = {
  id: string;
  house_id: string;
  item_id: string;
  code: string;
  name: string | null;
  is_base: boolean;
  factor_to_base: number;
  variant_label: string | null;
  allow_branch_override: boolean;
  created_at: string;
  updated_at: string | null;
};

export type ItemUomInsert = {
  id?: string;
  house_id: string;
  item_id: string;
  code: string;
  name?: string | null;
  is_base?: boolean;
  factor_to_base?: number;
  variant_label?: string | null;
  allow_branch_override?: boolean;
  created_at?: string;
  updated_at?: string | null;
};

export type ItemUomUpdate = Partial<ItemUomInsert>;

export type ItemBarcodeRow = {
  id: string;
  house_id: string;
  item_id: string;
  uom_id: string | null;
  barcode: string;
  is_primary: boolean;
  created_at: string;
};

export type ItemBarcodeInsert = {
  id?: string;
  house_id: string;
  item_id: string;
  uom_id?: string | null;
  barcode: string;
  is_primary?: boolean;
  created_at?: string;
};

export type ItemBarcodeUpdate = Partial<ItemBarcodeInsert>;

export type ItemPriceRow = {
  id: string;
  house_id: string;
  item_id: string;
  uom_id: string | null;
  unit_price: number;
  currency: string;
  price_type: string;
  tier_tag: string | null;
  cost_cents: number | null;
  markup_percent: number | null;
  suggested_price_cents: number | null;
  metadata: Json;
  created_at: string;
  updated_at: string | null;
};

export type ItemPriceInsert = {
  id?: string;
  house_id: string;
  item_id: string;
  uom_id?: string | null;
  unit_price: number;
  currency?: string;
  price_type?: string;
  tier_tag?: string | null;
  cost_cents?: number | null;
  markup_percent?: number | null;
  suggested_price_cents?: number | null;
  metadata?: Json;
  created_at?: string;
  updated_at?: string | null;
};

export type ItemPriceUpdate = Partial<ItemPriceInsert>;

export type ItemPriceTierRow = {
  id: string;
  house_id: string;
  item_price_id: string;
  min_quantity: number;
  unit_price: number;
  created_at: string;
};

export type ItemPriceTierInsert = {
  id?: string;
  house_id: string;
  item_price_id: string;
  min_quantity?: number;
  unit_price: number;
  created_at?: string;
};

export type ItemPriceTierUpdate = Partial<ItemPriceTierInsert>;

export type GlobalItemRow = {
  id: string;
  barcode: string | null;
  name: string;
  brand: string | null;
  size: string | null;
  default_uom: string | null;
  default_category: string | null;
  default_shortname: string | null;
  created_at: string;
};

export type GlobalItemInsert = {
  id?: string;
  barcode?: string | null;
  name: string;
  brand?: string | null;
  size?: string | null;
  default_uom?: string | null;
  default_category?: string | null;
  default_shortname?: string | null;
  created_at?: string;
};

export type GlobalItemUpdate = Partial<GlobalItemInsert>;

export type ItemCostHistoryRow = {
  id: string;
  house_id: string;
  item_id: string;
  uom_id: string | null;
  cost_cents: number;
  currency: string;
  note: string | null;
  meta: Json;
  created_at: string;
};

export type ItemCostHistoryInsert = {
  id?: string;
  house_id: string;
  item_id: string;
  uom_id?: string | null;
  cost_cents: number;
  currency?: string;
  note?: string | null;
  meta?: Json;
  created_at?: string;
};

export type ItemCostHistoryUpdate = Partial<ItemCostHistoryInsert>;

export type ItemBundleRow = {
  id: string;
  house_id: string;
  bundle_parent_id: string;
  child_item_id: string;
  child_uom_id: string | null;
  quantity: number;
  cost_strategy: string;
  created_at: string;
};

export type ItemBundleInsert = {
  id?: string;
  house_id: string;
  bundle_parent_id: string;
  child_item_id: string;
  child_uom_id?: string | null;
  quantity?: number;
  cost_strategy?: string;
  created_at?: string;
};

export type ItemBundleUpdate = Partial<ItemBundleInsert>;

export type ItemRawInputRow = {
  id: string;
  house_id: string;
  finished_item_id: string;
  raw_item_id: string;
  input_uom_id: string | null;
  output_uom_id: string | null;
  quantity: number;
  expected_yield: number | null;
  created_at: string;
};

export type ItemRawInputInsert = {
  id?: string;
  house_id: string;
  finished_item_id: string;
  raw_item_id: string;
  input_uom_id?: string | null;
  output_uom_id?: string | null;
  quantity?: number;
  expected_yield?: number | null;
  created_at?: string;
};

export type ItemRawInputUpdate = Partial<ItemRawInputInsert>;

export type HouseItemRow = {
  id: string;
  house_id: string;
  item_id: string;
  sku: string | null;
  price_cents: number | null;
  price_currency: string;
  stock_quantity: number;
  created_at: string;
  updated_at: string | null;
};

export type HouseItemInsert = {
  id?: string;
  house_id: string;
  item_id: string;
  sku?: string | null;
  price_cents?: number | null;
  price_currency?: string;
  stock_quantity?: number;
  created_at?: string;
  updated_at?: string | null;
};

export type HouseItemUpdate = Partial<HouseItemInsert>;

export type CustomerGroupRow = {
  id: string;
  house_id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
};

export type CustomerGroupInsert = {
  id?: string;
  house_id: string;
  name: string;
  description?: string | null;
  is_active?: boolean;
  created_at?: string;
};

export type CustomerGroupUpdate = Partial<CustomerGroupInsert>;

export type CustomerRow = {
  id: string;
  house_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  entity_id: string | null;
  customer_group_id: string | null;
  meta: Json | null;
  created_at: string;
  updated_at: string | null;
};

export type CustomerInsert = {
  id?: string;
  house_id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  entity_id?: string | null;
  customer_group_id?: string | null;
  meta?: Json | null;
  created_at?: string;
  updated_at?: string | null;
};

export type CustomerUpdate = Partial<CustomerInsert>;

export type CustomerGroupPriceRow = {
  id: string;
  house_id: string;
  customer_group_id: string;
  item_price_id: string;
  min_quantity: number;
  unit_price: number;
  created_at: string;
};

export type CustomerGroupPriceInsert = {
  id?: string;
  house_id: string;
  customer_group_id: string;
  item_price_id: string;
  min_quantity?: number;
  unit_price: number;
  created_at?: string;
};

export type CustomerGroupPriceUpdate = Partial<CustomerGroupPriceInsert>;

export type CustomerPriceRuleRow = {
  id: string;
  house_id: string;
  item_id: string | null;
  uom_id: string | null;
  customer_id: string | null;
  customer_group_id: string | null;
  rule_type: "PERCENT_DISCOUNT" | "FIXED_PRICE";
  percent_off: number | null;
  fixed_price_cents: number | null;
  applies_to_category_id: string | null;
  is_active: boolean;
  valid_from: string | null;
  valid_to: string | null;
  created_at: string;
  updated_at: string | null;
};

export type CustomerPriceRuleInsert = {
  id?: string;
  house_id: string;
  item_id?: string | null;
  uom_id?: string | null;
  customer_id?: string | null;
  customer_group_id?: string | null;
  rule_type: CustomerPriceRuleRow["rule_type"];
  percent_off?: number | null;
  fixed_price_cents?: number | null;
  applies_to_category_id?: string | null;
  is_active?: boolean;
  valid_from?: string | null;
  valid_to?: string | null;
  created_at?: string;
  updated_at?: string | null;
};

export type CustomerPriceRuleUpdate = Partial<CustomerPriceRuleInsert>;

export type HouseRoleRow = {
  id: string;
  house_id: string;
  entity_id: string;
  role: string;
  created_at: string;
};

export type HouseRoleInsert = {
  id?: string;
  house_id: string;
  entity_id: string;
  role: string;
  created_at?: string;
};

export type HouseRoleUpdate = Partial<HouseRoleInsert>;

export type SettingsCatalogRow = {
  key: string;
  type: string;
  description: string;
  category: string;
  meta: Json;
  default_value: Json;
  created_at: string;
};

export type SettingsCatalogInsert = {
  key: string;
  type: string;
  description: string;
  category: string;
  meta?: Json;
  default_value: Json;
  created_at?: string;
};

export type SettingsCatalogUpdate = Partial<SettingsCatalogInsert>;

export type SettingsValueRow = {
  id: string;
  key: string;
  scope: "GM" | "BUSINESS" | "BRANCH";
  business_id: string | null;
  branch_id: string | null;
  value: Json;
  version: number;
  updated_by: string | null;
  updated_at: string | null;
};

export type SettingsValueInsert = {
  id?: string;
  key: string;
  scope: "GM" | "BUSINESS" | "BRANCH";
  business_id?: string | null;
  branch_id?: string | null;
  value: Json;
  version?: number;
  updated_by?: string | null;
  updated_at?: string | null;
};

export type SettingsValueUpdate = Partial<SettingsValueInsert>;

export type SettingsAuditRow = {
  id: string;
  key: string;
  scope: "GM" | "BUSINESS" | "BRANCH";
  business_id: string | null;
  branch_id: string | null;
  old_value: Json | null;
  new_value: Json | null;
  changed_by: string | null;
  changed_at: string;
};

export type SettingsAuditInsert = {
  id?: string;
  key: string;
  scope: "GM" | "BUSINESS" | "BRANCH";
  business_id?: string | null;
  branch_id?: string | null;
  old_value?: Json | null;
  new_value?: Json | null;
  changed_by?: string | null;
  changed_at?: string;
};

export type SettingsAuditUpdate = Partial<SettingsAuditInsert>;

export type PolicyRow = {
  id: string;
  key: string;
  action: string;
  resource: string;
  description: string | null;
  is_system: boolean;
  is_assignable: boolean;
  created_at: string;
};

export type PolicyInsert = {
  id?: string;
  key: string;
  action: string;
  resource: string;
  description?: string | null;
  is_system?: boolean;
  is_assignable?: boolean;
  created_at?: string;
};

export type PolicyUpdate = Partial<PolicyInsert>;

export type RoleScope = "PLATFORM" | "GUILD" | "HOUSE";

export type RoleRow = {
  id: string;
  slug: string;
  label: string;
  description: string | null;
  scope: RoleScope;
  scope_ref: string | null;
  owner_entity_id: string | null;
  is_system: boolean;
  created_at: string;
  updated_at: string;
};

export type RoleInsert = {
  id?: string;
  slug: string;
  label: string;
  description?: string | null;
  scope: RoleScope;
  scope_ref?: string | null;
  owner_entity_id?: string | null;
  is_system?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type RoleUpdate = Partial<RoleInsert>;

export type RolePolicyRow = {
  role_id: string;
  policy_id: string;
  created_at: string;
};

export type RolePolicyInsert = {
  role_id?: string | null;
  policy_id: string;
  created_at?: string;
};

export type RolePolicyUpdate = Partial<RolePolicyInsert>;

export type PlatformRolesRow = {
  entity_id: string;
  roles: string[];
  created_at: string;
  updated_at: string;
};

export type PlatformRolesInsert = {
  entity_id: string;
  roles?: string[];
  created_at?: string;
  updated_at?: string;
};

export type PlatformRolesUpdate = Partial<PlatformRolesInsert>;

export type EntityPolicyGrantRow = {
  entity_id: string;
  policy_id: string;
  granted_via: string;
  created_at: string;
};

export type EntityPolicyGrantInsert = {
  entity_id: string;
  policy_id: string;
  granted_via?: string;
  created_at?: string;
};

export type EntityPolicyGrantUpdate = Partial<EntityPolicyGrantInsert>;

export type LoyaltyMembershipViewRow = {
  user_id: string;
  brand_id: string;
  brand_slug: string;
  brand_name: string;
};

export type EmployeeRosterViewRow = {
  user_id: string;
  brand_id: string;
  brand_slug: string;
  brand_name: string;
  role: string | null;
};

export type BrandOwnerViewRow = {
  user_id: string;
  brand_id: string;
  brand_slug: string;
  brand_name: string;
};


export type PosDeviceRow = {
  id: string;
  house_id: string;
  branch_id: string;
  label: string;
  device_code: string;
  status: "ACTIVE" | "DISABLED" | "RETIRED";
  created_at: string;
  updated_at: string;
};

export type PosDeviceInsert = {
  id?: string;
  house_id: string;
  branch_id: string;
  label: string;
  device_code: string;
  status?: PosDeviceRow["status"];
  created_at?: string;
  updated_at?: string;
};

export type PosDeviceUpdate = Partial<PosDeviceInsert>;

export type PosOperatorCredentialRow = {
  id: string;
  house_id: string;
  entity_id: string;
  pin_hash: string;
  pin_salt: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type PosOperatorCredentialInsert = {
  id?: string;
  house_id: string;
  entity_id: string;
  pin_hash: string;
  pin_salt: string;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type PosOperatorCredentialUpdate = Partial<PosOperatorCredentialInsert>;

export type PosSessionRow = {
  id: string;
  house_id: string;
  branch_id: string;
  device_id: string;
  operator_entity_id: string;
  opened_by_entity_id: string;
  closed_by_entity_id: string | null;
  status: "OPEN" | "CLOSED";
  opened_at: string;
  closed_at: string | null;
  close_reason: string | null;
  created_at: string;
  updated_at: string;
};

export type PosSessionInsert = {
  id?: string;
  house_id: string;
  branch_id: string;
  device_id: string;
  operator_entity_id: string;
  opened_by_entity_id: string;
  closed_by_entity_id?: string | null;
  status?: PosSessionRow["status"];
  opened_at?: string;
  closed_at?: string | null;
  close_reason?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type PosSessionUpdate = Partial<PosSessionInsert>;

export type PosOrderDraftRow = {
  id: string;
  house_id: string;
  branch_id: string;
  device_id: string;
  session_id: string;
  operator_entity_id: string;
  status: "DRAFT";
  created_at: string;
  updated_at: string;
};

export type PosOrderDraftInsert = {
  id?: string;
  house_id: string;
  branch_id: string;
  device_id: string;
  session_id: string;
  operator_entity_id: string;
  status?: PosOrderDraftRow["status"];
  created_at?: string;
  updated_at?: string;
};

export type PosOrderDraftUpdate = Partial<PosOrderDraftInsert>;

export type PosOrderLineRow = {
  id: string;
  order_id: string;
  house_id: string;
  branch_id: string;
  session_id: string;
  device_id: string;
  operator_entity_id: string;
  item_code: string;
  quantity: number;
  status: "ACTIVE" | "REMOVED";
  created_at: string;
  updated_at: string;
};

export type PosOrderLineInsert = {
  id?: string;
  order_id: string;
  house_id: string;
  branch_id: string;
  session_id: string;
  device_id: string;
  operator_entity_id: string;
  item_code: string;
  quantity: number;
  status?: PosOrderLineRow["status"];
  created_at?: string;
  updated_at?: string;
};

export type PosOrderLineUpdate = Partial<PosOrderLineInsert>;

export type PosSaleRow = {
  id: string;
  house_id: string;
  workspace_id: string | null;
  sequence_no: number | null;
  receipt_number: string | null;
  status: string;
  subtotal_cents: number;
  discount_cents: number;
  total_cents: number;
  amount_received_cents: number;
  change_cents: number;
  outstanding_cents: number;
  customer_entity_id: string | null;
  customer_name: string | null;
  customer_ref: string | null;
  meta: Json | null;
  created_at: string;
  created_by: string | null;
  closed_at: string | null;
  shift_id: string | null;
};

export type PosSaleInsert = {
  id?: string;
  house_id: string;
  workspace_id?: string | null;
  sequence_no?: number | null;
  receipt_number?: string | null;
  status?: string;
  subtotal_cents: number;
  discount_cents?: number;
  total_cents: number;
  amount_received_cents: number;
  change_cents: number;
  outstanding_cents: number;
  customer_entity_id?: string | null;
  customer_name?: string | null;
  customer_ref?: string | null;
  meta?: Json | null;
  created_at?: string;
  created_by?: string | null;
  closed_at?: string | null;
  shift_id?: string | null;
};

export type PosSaleUpdate = Partial<PosSaleInsert>;

export type PosSaleLineRow = {
  id: string;
  sale_id: string;
  house_id: string;
  item_id: string;
  uom_id: string | null;
  barcode: string | null;
  name_snapshot: string;
  uom_label_snapshot: string | null;
  quantity: number;
  unit_price_cents: number;
  line_total_cents: number;
  tier_applied: string | null;
  meta: Json | null;
  created_at: string;
  updated_at: string | null;
};

export type PosSaleLineInsert = {
  id?: string;
  sale_id: string;
  house_id: string;
  item_id: string;
  uom_id?: string | null;
  barcode?: string | null;
  name_snapshot: string;
  uom_label_snapshot?: string | null;
  quantity: number;
  unit_price_cents: number;
  line_total_cents: number;
  tier_applied?: string | null;
  meta?: Json | null;
  created_at?: string;
  updated_at?: string | null;
};

export type PosSaleLineUpdate = Partial<PosSaleLineInsert>;

export type PosSaleTenderRow = {
  id: string;
  sale_id: string;
  house_id: string;
  tender_type: string;
  amount_cents: number;
  reference: string | null;
  meta: Json | null;
  created_at: string;
  updated_at: string | null;
};

export type PosSaleTenderInsert = {
  id?: string;
  sale_id: string;
  house_id: string;
  tender_type: string;
  amount_cents: number;
  reference?: string | null;
  meta?: Json | null;
  created_at?: string;
  updated_at?: string | null;
};

export type PosSaleTenderUpdate = Partial<PosSaleTenderInsert>;

export type PosShiftRow = {
  id: string;
  house_id: string;
  branch_id: string;
  cashier_entity_id: string;
  opened_by_entity_id: string;
  closed_by_entity_id: string | null;
  opened_at: string;
  closed_at: string | null;
  verified_at: string | null;
  opening_float_json: Json;
  opening_cash_cents: number;
  expected_cash_cents: number;
  counted_cash_cents: number;
  cash_over_short_cents: number;
  status: string;
  created_at: string;
  updated_at: string;
  meta: Json;
};

export type PosShiftInsert = {
  id?: string;
  house_id: string;
  branch_id: string;
  cashier_entity_id?: string;
  opened_by_entity_id?: string;
  closed_by_entity_id?: string | null;
  opened_at?: string;
  closed_at?: string | null;
  verified_at?: string | null;
  opening_float_json?: Json;
  opening_cash_cents?: number;
  expected_cash_cents?: number;
  counted_cash_cents?: number;
  cash_over_short_cents?: number;
  status?: string;
  created_at?: string;
  updated_at?: string;
  meta?: Json;
};

export type PosShiftUpdate = Partial<PosShiftInsert>;

export type StockMovementRow = {
  id: string;
  house_id: string;
  branch_id: string | null;
  item_id: string;
  uom_id: string | null;
  quantity_delta: number;
  movement_type: string;
  sale_id: string | null;
  sale_line_id: string | null;
  is_overdrawn: boolean;
  created_at: string;
};

export type StockMovementInsert = {
  id?: string;
  house_id: string;
  branch_id?: string | null;
  item_id: string;
  uom_id?: string | null;
  quantity_delta: number;
  movement_type: string;
  sale_id?: string | null;
  sale_line_id?: string | null;
  is_overdrawn?: boolean;
  created_at?: string;
};

export type StockMovementUpdate = Partial<StockMovementInsert>;

type TableDefinition<RowType, InsertType, UpdateType> = {
  Row: RowType;
  Insert: InsertType;
  Update: UpdateType;
  Relationships: [];
};

/* eslint-disable @typescript-eslint/no-explicit-any */
type GenericTableDefinition = TableDefinition<any, any, any>;
type GenericViewDefinition = ViewDefinition<any>;
type GenericFunctionDefinition = FunctionDefinition<any, any>;

export type OperationsReceivingDetails = {
  source: "supplier_delivery" | "own_procurement";
  supplier: string | null;
  document: "dr" | "invoice" | "receipt" | "none";
  reference_number: string | null;
  notes: string | null;
};

export type OperationsCardMode = "item" | "brand" | "form" | "pack";
export type OperationsCatalogGroup = {
  id: string; department: string; category: string; name: string; card_by: OperationsCardMode;
  archived?: boolean; tile_color?: string | null; version?: string;
};

export type BoxSetupOption = {
  id: string; name: string; group: string; unit: string; quantity: number; eligible: boolean;
  mode: "variable" | "fixed" | null; fixed_g: number | null; version: string;
};
export type BoxSetupChange = Pick<BoxSetupOption, "id" | "version" | "fixed_g"> & { mode: "variable" | "fixed" };
export type OperationsBoxWeight = { mode: "fixed" | "variable"; fixed_g: number | null; available_g?: number | null; pending_boxes?: number; known_g?: number };
export type OperationsPickerPayload = {
  can_manage: boolean;
  branches: { id: string; name: string }[];
  products: {
    id: string; name: string; sku: string | null; unit: string;
    category: string; section: string; section_order: number; caption: string | null; brand?: string | null;
    group_id?: string | null; department?: string | null; card_by?: OperationsCardMode | null;
    product_line?: string | null; form?: string | null; pack_format?: string | null; pack_size?: number | null; pack_unit?: string | null;
    tile_label?: string | null; tile_color?: string | null;
    units: { code: string; label: string; whole: boolean; factor?: number }[];
    boxWeight?: OperationsBoxWeight;
  }[];
};
/* eslint-enable @typescript-eslint/no-explicit-any */

type ViewDefinition<RowType> = {
  Row: RowType;
  Relationships: [];
};

type FunctionDefinition<ArgsType, ReturnType> = {
  Args: ArgsType;
  Returns: ReturnType;
};

export interface IdentityDatabase {
  public: {
    Tables: {
      entities: TableDefinition<IdentityEntityRow, IdentityEntityInsert, IdentityEntityUpdate>;
      identifiers: TableDefinition<IdentifierRow, IdentifierInsert, IdentifierUpdate>;
      entitlements: TableDefinition<EntitlementRow, EntitlementInsert, EntitlementUpdate>;
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
  };
}

export interface Database {
  public: {
    Tables: Record<string, GenericTableDefinition> & {
      app_inbox: TableDefinition<AppInboxRow, AppInboxInsert, AppInboxUpdate>;
      entity_identifiers: TableDefinition<
        EntityIdentifierRow,
        EntityIdentifierInsert,
        EntityIdentifierUpdate
      >;
      entity_applications: TableDefinition<
        EntityApplicationRow,
        EntityApplicationInsert,
        EntityApplicationUpdate
      >;
      brand_memberships: TableDefinition<
        BrandMembershipRow,
        BrandMembershipInsert,
        BrandMembershipUpdate
      >;
      entitlements: TableDefinition<
        EntitlementRow,
        EntitlementInsert,
        EntitlementUpdate
      >;
      employees: TableDefinition<EmployeeRow, EmployeeInsert, EmployeeUpdate>;
      dtr_segments: TableDefinition<DtrSegmentRow, DtrSegmentInsert, DtrSegmentUpdate>;
      hr_schedule_templates: TableDefinition<
        HrScheduleTemplateRow,
        HrScheduleTemplateInsert,
        HrScheduleTemplateUpdate
      >;
      hr_schedule_windows: TableDefinition<
        HrScheduleWindowRow,
        HrScheduleWindowInsert,
        HrScheduleWindowUpdate
      >;
      hr_branch_schedule_assignments: TableDefinition<
        HrBranchScheduleAssignmentRow,
        HrBranchScheduleAssignmentInsert,
        HrBranchScheduleAssignmentUpdate
      >;
      hr_overtime_policies: TableDefinition<
        HrOvertimePolicyRow,
        HrOvertimePolicyInsert,
        HrOvertimePolicyUpdate
      >;
      hr_pay_policies: TableDefinition<HrPayPolicyRow, HrPayPolicyInsert, HrPayPolicyUpdate>;
      hr_payroll_runs: TableDefinition<
        HrPayrollRunRow,
        HrPayrollRunInsert,
        HrPayrollRunUpdate
      >;
      hr_payroll_run_items: TableDefinition<
        HrPayrollRunItemRow,
        HrPayrollRunItemInsert,
        HrPayrollRunItemUpdate
      >;
      hr_payroll_run_deductions: TableDefinition<
        HrPayrollRunDeductionRow,
        HrPayrollRunDeductionInsert,
        HrPayrollRunDeductionUpdate
      >;
      hr_reference_counters: TableDefinition<
        HrReferenceCounterRow,
        HrReferenceCounterInsert,
        HrReferenceCounterUpdate
      >;
      brand_owners: TableDefinition<BrandOwnerRow, BrandOwnerInsert, BrandOwnerUpdate>;
      profiles: TableDefinition<ProfileRow, ProfileInsert, ProfileUpdate>;
      entities: TableDefinition<EntityRow, EntityInsert, EntityUpdate>;
      guilds: TableDefinition<GuildRow, GuildInsert, GuildUpdate>;
      guild_roles: TableDefinition<GuildRoleRow, GuildRoleInsert, GuildRoleUpdate>;
      global_items: TableDefinition<GlobalItemRow, GlobalItemInsert, GlobalItemUpdate>;
      items: TableDefinition<ItemRow, ItemInsert, ItemUpdate>;
      item_uoms: TableDefinition<ItemUomRow, ItemUomInsert, ItemUomUpdate>;
      item_barcodes: TableDefinition<ItemBarcodeRow, ItemBarcodeInsert, ItemBarcodeUpdate>;
      item_prices: TableDefinition<ItemPriceRow, ItemPriceInsert, ItemPriceUpdate>;
      item_price_tiers: TableDefinition<
        ItemPriceTierRow,
        ItemPriceTierInsert,
        ItemPriceTierUpdate
      >;
      item_cost_history: TableDefinition<
        ItemCostHistoryRow,
        ItemCostHistoryInsert,
        ItemCostHistoryUpdate
      >;
      item_bundles: TableDefinition<ItemBundleRow, ItemBundleInsert, ItemBundleUpdate>;
      item_raw_inputs: TableDefinition<ItemRawInputRow, ItemRawInputInsert, ItemRawInputUpdate>;
      houses: TableDefinition<HouseRow, HouseInsert, HouseUpdate>;
      house_items: TableDefinition<HouseItemRow, HouseItemInsert, HouseItemUpdate>;
      house_roles: TableDefinition<HouseRoleRow, HouseRoleInsert, HouseRoleUpdate>;
      customer_groups: TableDefinition<
        CustomerGroupRow,
        CustomerGroupInsert,
        CustomerGroupUpdate
      >;
      customers: TableDefinition<CustomerRow, CustomerInsert, CustomerUpdate>;
      customer_group_prices: TableDefinition<
        CustomerGroupPriceRow,
        CustomerGroupPriceInsert,
        CustomerGroupPriceUpdate
      >;
      customer_price_rules: TableDefinition<
        CustomerPriceRuleRow,
        CustomerPriceRuleInsert,
        CustomerPriceRuleUpdate
      >;
      platform_roles: TableDefinition<PlatformRolesRow, PlatformRolesInsert, PlatformRolesUpdate>;
      policies: TableDefinition<PolicyRow, PolicyInsert, PolicyUpdate>;
      roles: TableDefinition<RoleRow, RoleInsert, RoleUpdate>;
      role_policies: TableDefinition<RolePolicyRow, RolePolicyInsert, RolePolicyUpdate>;
      entity_policy_grants: TableDefinition<
        EntityPolicyGrantRow,
        EntityPolicyGrantInsert,
        EntityPolicyGrantUpdate
      >;
      settings_catalog: TableDefinition<
        SettingsCatalogRow,
        SettingsCatalogInsert,
        SettingsCatalogUpdate
      >;
      settings_values: TableDefinition<
        SettingsValueRow,
        SettingsValueInsert,
        SettingsValueUpdate
      >;
      settings_audit: TableDefinition<
        SettingsAuditRow,
        SettingsAuditInsert,
        SettingsAuditUpdate
      >;
      pos_devices: TableDefinition<PosDeviceRow, PosDeviceInsert, PosDeviceUpdate>;
      pos_operator_credentials: TableDefinition<PosOperatorCredentialRow, PosOperatorCredentialInsert, PosOperatorCredentialUpdate>;
      pos_sessions: TableDefinition<PosSessionRow, PosSessionInsert, PosSessionUpdate>;
      pos_order_drafts: TableDefinition<PosOrderDraftRow, PosOrderDraftInsert, PosOrderDraftUpdate>;
      pos_order_lines: TableDefinition<PosOrderLineRow, PosOrderLineInsert, PosOrderLineUpdate>;
      pos_shifts: TableDefinition<PosShiftRow, PosShiftInsert, PosShiftUpdate>;
      pos_sales: TableDefinition<PosSaleRow, PosSaleInsert, PosSaleUpdate>;
      pos_sale_lines: TableDefinition<PosSaleLineRow, PosSaleLineInsert, PosSaleLineUpdate>;
      pos_sale_tenders: TableDefinition<PosSaleTenderRow, PosSaleTenderInsert, PosSaleTenderUpdate>;
      stock_movements: TableDefinition<StockMovementRow, StockMovementInsert, StockMovementUpdate>;
    };
    Views: Record<string, GenericViewDefinition> & {
      v_loyalty_memberships: ViewDefinition<LoyaltyMembershipViewRow>;
      v_employee_roster: ViewDefinition<EmployeeRosterViewRow>;
      v_brand_owners: ViewDefinition<BrandOwnerViewRow>;
    };
    Functions: Record<string, GenericFunctionDefinition> & {
      hr_rotate_staff_enrollment_link: FunctionDefinition<{ p_house: string; p_hash: string }, string>;
      hr_revoke_staff_enrollment_link: FunctionDefinition<{ p_house: string }, undefined>;
      hr_staff_enrollment_link_status: FunctionDefinition<{ p_house: string }, string | null>;
      hr_staff_enrollment_business: FunctionDefinition<{ p_token: string }, string | null>;
      hr_submit_staff_enrollment: FunctionDefinition<{
        p_token: string; p_full_name: string; p_email: string | null; p_phone: string | null;
      }, undefined>;
      hr_pending_staff_enrollments: FunctionDefinition<{ p_house: string; p_submission?: string }, StaffEnrollment[]>;
      hr_insert_employee_with_identity: FunctionDefinition<{
        p_house: string; p_employee: Json; p_email: string | null; p_phone: string | null;
      }, Json>;
      issue_access_invite: FunctionDefinition<{ p_kind: string; p_email: string; p_hash: string; p_house?: string }, undefined>;
      accept_access_invite: FunctionDefinition<{ p_token: string }, { nextPath: string }>;
      request_business_access: FunctionDefinition<{ p_business: string; p_email: string }, undefined>;
      list_business_access_requests: FunctionDefinition<Record<string, never>, {
        id: string; business_name: string; email: string; requested_at: string; sending: boolean;
      }[]>;
      start_business_access_invite: FunctionDefinition<{ p_request: string; p_hash: string }, string>;
      finish_business_access_invite: FunctionDefinition<{ p_request: string; p_hash: string; p_sent: boolean }, undefined>;
      operations_set_planning_source: FunctionDefinition<{ p_house: string; p_branch: string; p_source: string }, boolean>;
      operations_record_planning_usage_batch: FunctionDefinition<{
        p_house: string; p_branch: string; p_day: string; p_lines: Json;
      }, boolean>;
      operations_planning_usage_day: FunctionDefinition<{ p_house: string; p_branch: string; p_day: string }, PlanningUsageDay>;
      operations_reschedule_planning_supply: FunctionDefinition<{ p_house: string; p_branch: string; p_supply: string; p_day: string }, boolean>;
      operations_planning_receipts: FunctionDefinition<{
        p_house: string; p_branch: string; p_supply: string; p_delivery: string | null;
      }, PlanningReceipt[]>;
      operations_planning_receipt_products: FunctionDefinition<{ p_house: string; p_branch: string; p_delivery: string }, string[]>;
      operations_match_planning_receipt: FunctionDefinition<{
        p_house: string; p_branch: string; p_supply: string; p_receipt: string; p_quantity: number;
      }, boolean>;
      operations_planning_groups: FunctionDefinition<{ p_house: string }, PlanningGroup[]>;
      operations_save_inventory_planning_group: FunctionDefinition<{
        p_house: string; p_group: string; p_breakdown: string; p_substitutes: boolean; p_card_substitutes: boolean;
        p_basis: string; p_restock_days: number | null; p_buffer_days: number;
      }, undefined>;
      operations_product_planning_lead: FunctionDefinition<{ p_house: string }, Record<string, number>>;
      operations_save_catalog_planning_product: FunctionDefinition<{
        p_house: string; p_product: string; p_version: string | null; p_info: Json; p_whole: boolean;
        p_units: Json; p_links: Json; p_weight_mode: string; p_fixed_box_g: number | null; p_lead_days: number | null;
      }, string>;
      operations_save_planning_group: FunctionDefinition<{
        p_house: string; p_group: string; p_breakdown: string; p_substitutes: boolean; p_restock_days: number | null; p_buffer_days: number;
      }, undefined>;
      operations_edit_template_variant: FunctionDefinition<{
        p_house: string; p_template: string; p_product: string; p_role: string | null;
      }, undefined>;
      operations_create_processing_template_rules: FunctionDefinition<{
        p_house: string; p_name: string; p_output: string; p_materials: string[]; p_stages: string[];
        p_match_material: string | null; p_match_output: boolean; p_same_brand: boolean; p_min_output: number | null; p_duration: number | null;
      }, string>;
      operations_product_template_choices: FunctionDefinition<{ p_house: string; p_product: string | null }, {
        source: import("./operations-processing.types").ProductSupplyMethod | null;
        templates: import("./operations-processing.types").ProductTemplateChoice[];
      }>;
      operations_box_setup_options: FunctionDefinition<{ p_house: string }, BoxSetupOption[]>;
      operations_apply_box_setup: FunctionDefinition<{ p_house: string; p_changes: BoxSetupChange[] }, number>;
      operations_box_weight_catalog: FunctionDefinition<{ p_house: string }, Record<string, OperationsBoxWeight>>;
      operations_paired_box_weights: FunctionDefinition<{ p_slug: string; p_session: string }, Record<string, OperationsBoxWeight>>;
      operations_save_catalog_box_weight: FunctionDefinition<{
        p_house: string; p_product: string; p_version: string | null; p_info: Json; p_whole: boolean; p_units: Json; p_links: Json;
        p_weight_mode: string; p_fixed_box_g: number | null;
      }, string>;
      operations_save_catalog_with_templates: FunctionDefinition<{
        p_house: string; p_product: string; p_version: string | null; p_info: Json; p_whole: boolean; p_units: Json; p_links: Json;
      }, string>;
      operations_schedule_processing: FunctionDefinition<{
        p_house: string; p_id: string; p_branch: string; p_template: string; p_product: string; p_start: string; p_ready: string; p_quantity: number;
      }, undefined>;
      operations_cancel_scheduled_processing: FunctionDefinition<{ p_house: string; p_branch: string; p_id: string }, undefined>;
      operations_stock_planning: FunctionDefinition<{ p_house: string; p_branch: string }, StockPlanning | null>;
      operations_record_planning_usage: FunctionDefinition<{
        p_house: string; p_branch: string; p_product: string; p_day: string; p_quantity: number;
      }, boolean>;
      operations_confirm_planning_supply: FunctionDefinition<{
        p_house: string; p_branch: string; p_product: string; p_request: string; p_kind: string;
        p_day: string; p_quantity: number; p_reference: string; p_batch: string | null;
      }, boolean>;
      operations_close_planning_supply: FunctionDefinition<{ p_house: string; p_branch: string; p_request: string }, boolean>;
      operations_saved_release_receipt: FunctionDefinition<{ p_house: string; p_release: string }, SavedReleaseReceipt | null>;
      operations_paired_last_release_receipt: FunctionDefinition<{ p_slug: string; p_session: string },
        { status: "device" | "empty" } | { status: "found"; receipt: SavedReleaseReceipt | null }>;
      operations_get_picker_layout: FunctionDefinition<{ p_house: string }, import("./operations-picker-layout.types").PickerLayout>;
      operations_get_paired_picker_layout: FunctionDefinition<{ p_slug: string; p_session: string }, import("./operations-picker-layout.types").PickerLayout | null>;
      operations_save_picker_group_order: FunctionDefinition<{ p_house: string; p_revision: number; p_keys: string[] }, number>;
      operations_save_picker_layout: FunctionDefinition<{ p_house: string; p_group: string; p_revision: number;
        p_cards: import("./operations-picker-layout.types").PickerLayoutCard[] }, number>;
      operations_paired_stock_forecast: FunctionDefinition<{ p_slug: string; p_session: string }, StationStockForecast | null>;
      operations_paired_stock_item: FunctionDefinition<{
        p_slug: string; p_session: string; p_product: string;
      }, StationStockItem | null>;
      operations_paired_returns: FunctionDefinition<{ p_slug: string; p_session: string }, StationReturns | null>;
      operations_paired_find_releases: FunctionDefinition<{
        p_slug: string; p_session: string; p_query: string; p_release: string | null;
      }, { detail: StockReturnDetails | null } | { releases: ReturnRelease[] } | null>;
      operations_paired_record_return: FunctionDefinition<PairedReturnAuth & {
        p_release: string; p_request: string; p_reason: string; p_lines: Json;
      }, PairedReturnResult>;
      operations_paired_decide_return: FunctionDefinition<PairedReturnAuth & {
        p_return: string; p_product: string; p_request: string; p_reason: string; p_restocked: number; p_written_off: number;
      }, PairedReturnResult>;
      operations_hq_return_decision_history: FunctionDefinition<{ p_house: string }, ReturnDecisionHistory[]>;
      operations_hq_return_details: FunctionDefinition<{ p_house: string; p_release: string }, StockReturnDetails | null>;
      operations_hq_return_history: FunctionDefinition<{ p_house: string }, StockReturnHistory[]>;
      operations_record_hq_return: FunctionDefinition<{
        p_house: string; p_release: string; p_request: string; p_reason: string; p_lines: Json;
      }, string>;
      operations_physical_count_workspace: FunctionDefinition<{ p_house: string; p_branch?: string }, PhysicalCountWorkspace>;
      operations_physical_count_unit_workspace: FunctionDefinition<{ p_house: string; p_branch?: string }, PhysicalCountUnitWorkspace>;
      operations_submit_physical_count_units: FunctionDefinition<{ p_house: string; p_branch: string; p_count: string; p_lines: Json }, string>;
      operations_submit_physical_count: FunctionDefinition<{
        p_house: string; p_branch: string; p_count: string; p_lines: Json;
      }, string>;
      operations_review_physical_count: FunctionDefinition<{
        p_house: string; p_count: string; p_approve: boolean; p_reason: string;
      }, "posted" | "rejected">;
      operations_physical_count_history: FunctionDefinition<{ p_house: string }, PhysicalCountHistory[]>;
      operations_get_hq_dispatch: FunctionDefinition<{ p_house: string },
        OperationsPickerPayload & {
          balances: { branch_id: string; house_item_id: string; unit: string; quantity: number }[];
          destinations: { id: string; name: string }[];
          people: { id: string; name: string; code: string | null }[];
          releases: { id: string; branch: string; destination: string; released_at: string;
            dispatcher?: string | null;
            handoff: { prepared_by: string; checked_by: string; mode: "pickup" | "delivery"; to: string } | null;
            lines: { name: string; display: string }[] }[];
        }>;
      operations_hq_device_setup: FunctionDefinition<{ p_house: string }, {
        branches: { id: string; name: string }[];
        people: { id: string; name: string; branch: string; enabled: boolean; send?: boolean; receive?: boolean; process?: boolean; canReturn?: boolean; canCheckReturn?: boolean; canCount?: boolean }[];
        devices: { id: string; name: string; branch: string; paired: boolean; expires: string }[];
      }>;
      operations_create_hq_device: FunctionDefinition<{ p_house: string; p_branch: string; p_label: string }, string>;
      operations_revoke_hq_device: FunctionDefinition<{ p_house: string; p_device: string }, boolean>;
      operations_set_hq_dispatcher_pin: FunctionDefinition<{ p_house: string; p_employee: string; p_pin: string | null }, boolean>;
      operations_set_hq_operator_tasks_v3: FunctionDefinition<{
        p_house: string; p_employee: string; p_pin: string | null; p_send: boolean; p_receive: boolean;
        p_process: boolean; p_return: boolean; p_check_return: boolean; p_count: boolean;
      }, boolean>;
      operations_paired_count_item: FunctionDefinition<{ p_slug: string; p_session: string; p_product: string }, PairedCountItem | null>;
      operations_paired_submit_count: FunctionDefinition<{
        p_slug: string; p_session: string; p_employee: string; p_pin: string; p_count: string;
        p_product: string; p_unit: string; p_expected: number;
        p_entries: Record<string, { amount: string; factor: number; whole: boolean } | number | undefined>;
      }, { status: "device" | "forbidden" | "locked" | "pin" } | { status: "saved"; id: string }>;
      operations_set_hq_operator_tasks_v2: FunctionDefinition<{
        p_house: string; p_employee: string; p_pin: string | null; p_send: boolean; p_receive: boolean;
        p_process: boolean; p_return: boolean; p_check_return: boolean;
      }, boolean>;
      operations_set_hq_operator_tasks: FunctionDefinition<{
        p_house: string; p_employee: string; p_pin: string | null; p_send: boolean; p_receive: boolean; p_process: boolean;
      }, boolean>;
      operations_get_paired_tasks: FunctionDefinition<{ p_slug: string; p_session: string }, {
        receivers: { id: string; name: string }[]; processors: { id: string; name: string }[];
        receiving: OperationsPickerPayload | null;
        processing: import("./operations-processing.types").ProcessingData | null;
      } | null>;
      operations_hq_device_process: FunctionDefinition<{
        p_slug: string; p_session: string; p_employee: string; p_pin: string;
        p_work: import("./operations-processing.types").WorkRequest;
      }, { status: "device" | "forbidden" | "locked" | "pin" } | { status: "saved"; revision: number }>;
      operations_hq_device_receive: FunctionDefinition<{
        p_slug: string; p_session: string; p_employee: string; p_pin: string; p_request: string;
        p_lines: { product: string; entries: Record<string, string>; box_weights_g?: number[]; unweighed_boxes?: number; fixed_box_g?: number | null }[]; p_details: OperationsReceivingDetails;
      }, { status: "device" | "forbidden" | "locked" | "pin" } | { status: "received"; id: string; product_count: number }>;
      operations_pair_hq_device: FunctionDefinition<{ p_slug: string; p_code: string }, string | null>;
      operations_get_hq_device: FunctionDefinition<{ p_slug: string; p_session: string },
        (Database["public"]["Functions"]["operations_get_hq_dispatch"]["Returns"] & {
          label: string; dispatchers: { id: string; name: string }[];
          branding?: { name: string; logoUrl: string | null; theme: string };
        }) | null>;
      get_workspace_brand_theme: FunctionDefinition<{ p_house: string }, string | null>;
      save_workspace_brand_theme: FunctionDefinition<{
        p_house: string; p_theme: string; p_branding: { brand_name?: string | null; logo_url?: string | null };
      }, undefined>;
      operations_hq_device_release: FunctionDefinition<{
        p_slug: string; p_session: string; p_dispatcher: string; p_pin: string; p_destination: string;
        p_request: string; p_lines: { product: string; entries: Record<string, string>; box_weights_g?: number[]; unweighed_boxes?: number; fixed_box_g?: number | null }[];
        p_handoff: { prepared_by: string; checked_by: string; handoff_mode: "delivery" | "pickup"; handoff_to: string };
      }, { status: "device" | "forbidden" | "locked" | "pin" } | { status: "released"; id: string }>;
      operations_hq_device_release_checked: Database["public"]["Functions"]["operations_hq_device_release"];
      operations_add_hq_destination: FunctionDefinition<{ p_house: string; p_name: string }, string>;
      operations_release_hq_stock: FunctionDefinition<{
        p_house: string; p_branch: string; p_destination: string; p_request: string;
        p_lines: { product: string; entries: Record<string, string>; box_weights_g?: number[]; unweighed_boxes?: number; fixed_box_g?: number | null }[];
      }, string>;
      operations_release_hq_stock_with_handoff: FunctionDefinition<{
        p_house: string; p_branch: string; p_destination: string; p_request: string;
        p_lines: { product: string; entries: Record<string, string>; box_weights_g?: number[]; unweighed_boxes?: number; fixed_box_g?: number | null }[];
        p_handoff: { prepared_by: string; checked_by: string; handoff_mode: "delivery" | "pickup"; handoff_to: string };
      }, string>;
      operations_release_hq_stock_receipt: FunctionDefinition<
        Database["public"]["Functions"]["operations_release_hq_stock_with_handoff"]["Args"],
        { id: string; released_at: string; destination: string }
      >;
      operations_hq_device_release_receipt: FunctionDefinition<
        Database["public"]["Functions"]["operations_hq_device_release"]["Args"],
        { status: "device" | "forbidden" | "locked" | "pin" } |
          { status: "released"; id: string; released_at: string; destination: string }
      >;
      operations_delivery_suppliers: FunctionDefinition<{ p_house: string }, string[]>;
      operations_receive_documented_delivery: FunctionDefinition<{
        p_house: string; p_branch: string; p_request: string;
        p_lines: { product: string; entries: Record<string, string>; box_weights_g?: number[]; unweighed_boxes?: number; fixed_box_g?: number | null }[];
        p_details: OperationsReceivingDetails;
      }, { id: string; product_count: number }>;
      operations_receive_delivery: FunctionDefinition<{
        p_house: string; p_branch: string; p_request: string;
        p_lines: { product: string; entries: Record<string, string>; box_weights_g?: number[]; unweighed_boxes?: number; fixed_box_g?: number | null }[];
      }, { id: string; product_count: number }>;
      operations_imported_hq_history: FunctionDefinition<{ p_house: string }, {
        key: string; reference: string; kind: "receive" | "send" | "processing" | "count" | "return"; title: string;
        branch: string; at: string; businessDate: string; detail: string | null;
        items: { name: string; amount: string }[];
      }[]>;
      operations_inventory_deliveries: FunctionDefinition<{ p_house: string }, {
        balances: { branch_id: string; house_item_id: string; branch_name: string; product_name: string; sku: string | null; unit: string; quantity: number }[];
        deliveries: { id: string; received_at: string; branch_name: string; legacy: boolean; receiving_details: OperationsReceivingDetails | null;
          lines: { id: string; product_name: string; unit: string; quantity: number; caption: string | null; entered_display: string | null }[];
        }[];
      }>;
      operations_get_picker_settings: FunctionDefinition<{ p_house: string }, {
        id: string; name: string; sku: string | null; base_unit: string; base_whole: boolean;
        category: string | null; section: string | null; sort_order: number | null; caption: string | null;
        group_id?: string | null; card_by?: OperationsCardMode | null;
        edit_version?: string; name_editable?: boolean; brand?: string | null; form?: string | null;
        product_line?: string | null; auto_display_name?: boolean;
        unit_codes?: { unit: string; sku: string | null; barcode: string | null }[];
        tile_label?: string | null; tile_color?: string | null;
        pack_format?: string | null; pack_size?: string | null; pack_unit?: string | null;
        units: { label: string; factor: string; whole: boolean }[];
      }[]>;
      operations_save_picker_settings: FunctionDefinition<{
        p_house: string; p_product: string; p_category: string; p_section: string; p_order: number;
        p_caption: string; p_base_whole: boolean; p_units: { label: string; factor: string; whole: boolean }[];
      }, undefined>;
      operations_inventory_trace: FunctionDefinition<{ p_house: string; p_branch: string }, import("./operations-trace.types").InventoryTrace>;
      operations_correct_output: FunctionDefinition<{
        p_house: string; p_branch: string; p_work: string; p_product: string; p_request: string;
        p_expected_output: number; p_expected_balance: number; p_target: number; p_reason: string;
      }, string>;
      operations_movement_report: FunctionDefinition<{
        p_house: string; p_branch: string; p_kind: string; p_windows: { start_at: string; end_at: string }[];
      }, OperationsMovementLine[]>;
      operations_planning_weights: FunctionDefinition<{ p_house: string; p_branch: string }, PlanningWeights>;
      operations_get_picker: FunctionDefinition<{ p_house: string }, OperationsPickerPayload>;
      operations_product_lifecycle: FunctionDefinition<{ p_house: string }, {
        id: string; name: string; sku: string | null; section: string | null; category: string | null;
        group_id: string | null; base_unit: string; archived: boolean; can_delete: boolean; processing_only: boolean;
      }[]>;
      operations_change_product_lifecycle: FunctionDefinition<{
        p_house: string; p_product: string; p_action: "archive" | "restore" | "delete";
      }, undefined>;
      operations_get_processing: FunctionDefinition<{ p_house: string }, OperationsPickerPayload & {
        templates: { id: string; name: string; output: string; materials: string[] }[];
        people: { id: string; name: string; code: string | null }[];
        history: { id: string; name: string; branch: string; posted_at: string; processors: string[];
          lines: { product_name: string; quantity: number; unit: string; entered_display: string }[] }[];
      }>;
      operations_get_processing_work: FunctionDefinition<{ p_house: string },
        import("./operations-processing.types").ProcessingData>;
      operations_get_processing_held_stock: FunctionDefinition<{ p_house: string },
        import("./operations-processing.types").HeldStock[]>;
      operations_create_staged_processing_template: FunctionDefinition<{
        p_house: string; p_name: string; p_output: string; p_materials: string[]; p_stages: string[];
      }, string>;
      operations_change_processing_work: FunctionDefinition<
        import("./operations-processing.types").WorkRequest & { p_house: string }, number
      >;
      operations_create_processing_template: FunctionDefinition<{
        p_house: string; p_name: string; p_output: string; p_materials: string[];
      }, string>;
      operations_set_processing_only: FunctionDefinition<{
        p_house: string; p_product: string; p_enabled: boolean;
      }, undefined>;
      operations_post_processing: FunctionDefinition<{
        p_house: string; p_branch: string; p_request: string; p_template: string;
        p_inputs: { product: string; entries: Record<string, string> }[];
        p_output: Record<string, string>; p_people: ({ id: string } | { name: string })[];
      }, string>;
      operations_catalog_choices: FunctionDefinition<{ p_house: string }, CatalogChoice[]>;
      operations_add_catalog_choice: FunctionDefinition<{
        p_house: string; p_kind: CatalogChoice["kind"]; p_parent: string; p_label: string;
      }, boolean>;
      operations_bulk_edit_catalog: FunctionDefinition<{ p_house: string; p_changes: CatalogBulkRow[] }, number>;
      operations_get_catalog_groups: FunctionDefinition<{ p_house: string }, OperationsCatalogGroup[]>;
      operations_save_catalog_group: FunctionDefinition<{
        p_house: string; p_id: string | null; p_version: string | null; p_info: Json;
      }, string>;
      operations_change_catalog_choice: FunctionDefinition<{
        p_house: string; p_kind: CatalogChoice["kind"]; p_parent: string; p_label: string;
        p_action: string; p_target: string;
      }, undefined>;
      operations_update_catalog_group: FunctionDefinition<{ p_house: string; p_group: string; p_card_by: OperationsCardMode }, undefined>;
      operations_create_catalog_variant: FunctionDefinition<{
        p_house: string; p_request: string; p_info: Json; p_whole: boolean;
        p_units: { label: string; factor: string; whole: boolean }[];
      }, string>;
      operations_bulk_add_products: FunctionDefinition<{ p_house: string; p_rows: Json }, number>;
      operations_edit_catalog_variant: FunctionDefinition<{
        p_house: string; p_product: string; p_version: string; p_info: Json; p_whole: boolean;
        p_units: { label: string; factor: string; whole: boolean }[];
      }, string>;
      operations_receive_units: FunctionDefinition<
        { p_house: string; p_branch: string; p_product: string; p_entries: Record<string, string>; p_request: string },
        { product_name: string; quantity: number; unit: string; entered_display: string }
      >;
      operations_inventory_with_units: FunctionDefinition<{ p_house: string }, {
        balances: { branch_id: string; house_item_id: string; branch_name: string; product_name: string; sku: string | null; unit: string; quantity: number }[];
        movements: { request_id: string; branch_name: string; product_name: string; unit: string; quantity: number; received_at: string; entered_display: string | null }[];
      }>;
      operations_add_product: FunctionDefinition<
        { p_house: string; p_product: string; p_name: string; p_unit: string; p_sku: string | null },
        string
      >;
      operations_get_receiving: FunctionDefinition<
        { p_house: string },
        {
          can_manage: boolean;
          branches: { id: string; name: string }[];
          products: { id: string; name: string; sku: string | null; unit: string }[];
        }
      >;
      operations_receive_stock: FunctionDefinition<
        { p_house: string; p_branch: string; p_product: string; p_quantity: number; p_request: string },
        { product_name: string; quantity: number; unit: string }
      >;
      operations_get_inventory: FunctionDefinition<
        { p_house: string },
        {
          balances: { branch_id: string; house_item_id: string; branch_name: string; product_name: string; sku: string | null; unit: string; quantity: number }[];
          movements: { request_id: string; branch_name: string; product_name: string; unit: string; quantity: number; received_at: string }[];
        }
      >;
      process_application: FunctionDefinition<
        { p_application_id: string; p_decider_entity_id: string },
        void
      >;
      current_entity_id: FunctionDefinition<Record<string, never>, string | null>;
      create_workspace_branch: FunctionDefinition<{ p_house_id: string; p_name: string }, string>;
      rename_workspace_branch: FunctionDefinition<{ p_house_id: string; p_branch_id: string; p_name: string }, string>;
      get_plan_usage: FunctionDefinition<{ p_house_id?: string }, {
        businesses: { used: number; limit: number };
        branches: { used: number; limit: number } | null;
        legacyBusiness: boolean;
      }>;
      manage_plan_limits: FunctionDefinition<{
        p_scope?: string; p_target?: string; p_limit?: number; p_businesses?: number; p_account_email?: string;
      }, { branches: number; businesses: number; usage: { used: number; limit: number } | null }>;
      create_business_with_plan: FunctionDefinition<{
        p_account: string; p_owner: string; p_name: string; p_slug: string; p_house_type: string;
        p_logo_url?: string; p_tagline?: string;
      }, { id: string; branchId: string; roleId: string | null; employmentId: string | null }>;
      next_hr_reference_code: FunctionDefinition<{ target_year: number }, string>;
    };
  };
}
