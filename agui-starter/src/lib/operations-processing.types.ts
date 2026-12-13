import type { OperationsPickerPayload } from "./db.types";

export type ProcessingHistory = {
  id: string; name: string; branch: string; posted_at: string; processors: string[];
  lines: { product_name: string; quantity: number; unit: string; entered_display: string }[];
};
export type WorkAction = "progress" | "ready" | "complete" | "return" | "cancel";
export type WorkLine = { product: string; entries: Record<string, string> };
export type WorkRequest = {
  p_work: string; p_request: string; p_branch: string; p_template: string | null; p_name: string;
  p_revision: number; p_action: WorkAction; p_inputs: WorkLine[]; p_outputs: WorkLine[];
  p_people: ({ id: string } | { name: string })[]; p_stage: string; p_note: string;
};
export type WorkEvent = {
  sequence: number; action: WorkAction; stage: string; note: string; actor: string; processors: string[];
  recorded_at: string; lines: (StockAmount & { name: string; kind: "hold" | "return" | "ready"; display: string })[];
};
type StockAmount = { product: string; quantity: number; unit: string };
export type ProductSupplyMethod = "purchased" | "in_house" | "both";
export type ProductTemplateChoice = { id: string; name: string; role: "material" | "output" | null; fixed: boolean;
  materialGroup?: string | null; materialForm?: string | null; outputGroup?: string | null; outputForm?: string | null;
};
export type WorkBatch = {
  id: string; branch_id: string; template: string | null; name: string; revision: number;
  allowedMaterials?: string[]; allowedOutputs?: string[];
  status: "open" | "finished" | "cancelled"; changed_at: string; held: StockAmount[]; events: WorkEvent[];
};
export type ScheduledProcessing = {
  id: string; branch: string; template: string; product: string; start: string; ready: string; quantity: number; unit: string;
};
export type ProcessingData = OperationsPickerPayload & {
  templates: { id: string; name: string; output: string; outputs?: string[]; minOutput?: number | null; durationDays?: number | null; materials: string[]; stages: string[] }[];
  people: { id: string; name: string; code: string | null }[];
  history: ProcessingHistory[];
  work: WorkBatch[];
  scheduled?: ScheduledProcessing[];
  balances: (StockAmount & { branch_id: string })[];
};
export type HeldStock = {
  batch_id: string; batch_name: string; branch_name: string; product_id: string;
  product_name: string; unit: string; quantity: number;
};
