import type { ReceivingDetails } from "./types";

export type ReceivingDetailsDraft = {
  source: ReceivingDetails["source"] | "";
  supplier: string;
  document: ReceivingDetails["document"] | "";
  reference_number: string;
  notes: string;
};
export type ReceivingField = keyof ReceivingDetailsDraft;
export type ReceivingProblem = { field: ReceivingField; message: string };

export const emptyReceivingDetails: ReceivingDetailsDraft = {
  source: "", supplier: "", document: "", reference_number: "", notes: "",
};

const documents = { dr: "DR", invoice: "Invoice", receipt: "Receipt", none: "No receipt" };

export function prepareReceivingDetails(draft: ReceivingDetailsDraft): { details: ReceivingDetails } | ReceivingProblem {
  const { source, document } = draft;
  const supplier = draft.supplier.trim();
  const reference = draft.reference_number.trim();
  const notes = draft.notes.trim();
  if (!source) return { field: "source", message: "Choose how this stock arrived." };
  if ((source === "supplier_delivery" && !supplier) || supplier.length > 120) {
    return { field: "supplier", message: "Enter the supplier name, up to 120 characters." };
  }
  if (!document || (source === "supplier_delivery" ? document === "none" : !["receipt", "none"].includes(document))) {
    return { field: "document", message: "Choose the document for this delivery." };
  }
  if ((source === "supplier_delivery" && !reference) || reference.length > 80) {
    return { field: "reference_number", message: "Enter the number from the document, up to 80 characters." };
  }
  if (notes.length > 500) return { field: "notes", message: "Use up to 500 characters for notes." };
  return { details: {
    source, supplier: supplier || null, document,
    reference_number: document === "none" ? null : reference || null, notes: notes || null,
  } };
}

export function describeReceivingDetails(details: ReceivingDetails): string {
  const source = details.source === "supplier_delivery" ? "Supplier delivery" : "Bought it ourselves";
  const document = details.reference_number
    ? `${documents[details.document]} ${details.reference_number}`
    : documents[details.document];
  return [source, details.supplier, document].filter(Boolean).join(" · ");
}
