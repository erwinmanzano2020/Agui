export type TraceLine = {
  at: string | null; ref: string | null; product: string; name: string | null; unit: string;
  kind: "opening" | "receive" | "send" | "hold" | "ready" | "return" | "restock" | "count" | "correction" | "linked";
  qty: number; grams: number | null; detail: string | null; work: string | null; source?: string | null;
};
export type TraceJob = {
  id: string; name: string; status: "open" | "finished" | "cancelled"; started: string; changed: string;
  legacy: boolean;
  steps: { id: string; at: string; action: string; stage: string; note: string; people: string[] }[];
};
export type InventoryTrace = {
  jobs: TraceJob[]; lines: TraceLine[];
  weights: Record<string, { mode: string; pending: number | null }>;
};
