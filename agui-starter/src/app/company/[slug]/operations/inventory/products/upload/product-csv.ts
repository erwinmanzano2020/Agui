export const columns = [
  "sku", "name", "unit", "department", "category", "group", "card_by",
  "brand", "form", "pack_format", "pack_size", "pack_unit", "whole",
] as const;

export const template = columns.join(",") +
  "\r\nEXAMPLE-RICE-25,Jasmine Rice 25 kg,sack,,Grains and Beans,Rice,pack,Jasmine,,Sack,25,kg,yes\r\n";

type Product = Record<(typeof columns)[number], string>;
export type UploadRow = { line: number; product: Product; error?: string };

export function parseProductCsv(csv: string): UploadRow[] {
  if (csv.length > 150_000) throw new Error("Choose a CSV file under 150 KB.");
  const input = csv.replace(/^\uFEFF/, "");
  const cell = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\n|\r|$)/y;
  const records: string[][] = [[]];
  while (cell.lastIndex < input.length) {
    const match = cell.exec(input);
    if (!match) throw new Error("Check the CSV format, or export the template from Google Sheets again.");
    records[records.length - 1].push((match[1]?.replace(/""/g, '"') ?? match[2]).trim());
    if (match[3] !== ",") records.push([]);
    else if (cell.lastIndex === input.length) records[records.length - 1].push("");
  }
  const headers = records.shift()?.map((name) => name.toLowerCase()) ?? [];
  if (headers.length !== columns.length || columns.some((column) => !headers.includes(column))) {
    throw new Error("Use the template column names for your CSV.");
  }
  const rows = records.map((record, index) => ({ record, line: index + 2 })).filter(({ record }) => record.some(Boolean));
  if (!rows.length || rows.length > 200) throw new Error("Enter between 1 and 200 products per file.");
  const skus = new Set<string>();
  return rows.map(({ record, line }) => {
    const product = Object.fromEntries(columns.map((column) => [column, record[headers.indexOf(column)] ?? ""])) as Product;
    product.card_by = product.card_by.toLowerCase() || "item";
    product.whole = product.whole.toLowerCase() || "yes";
    const sku = product.sku.toLowerCase();
    let error: string | undefined;
    if (record.length !== headers.length) error = "Check the number of columns.";
    else if (!sku || !product.name || !product.unit || !product.category || !product.group) {
      error = "Enter a SKU, name, unit, category, and group.";
    } else if (skus.has(sku)) error = "This SKU appears more than once.";
    else if (!["item", "brand", "form", "pack"].includes(product.card_by)) error = "Use item, brand, form, or pack for the picker card.";
    else if (!["yes", "no"].includes(product.whole)) error = "Use yes or no for whole numbers.";
    else if (Boolean(product.pack_size) !== Boolean(product.pack_unit) ||
      (product.pack_size && (!/^\d{1,7}(\.\d{1,3})?$/.test(product.pack_size) || Number(product.pack_size) <= 0 || product.pack_format.toLowerCase() === "loose"))) {
      error = "Check the pack size and size unit.";
    } else if (columns.some((key) => /[\x00-\x1f\x7f]/.test(product[key])) ||
      product.sku.length > 50 || product.name.length > 120 || product.unit.length > 30 ||
      product.pack_unit.length > 15 || product.pack_format.length > 30 ||
      [product.department, product.category, product.group, product.brand, product.form].some((value) => value.length > 80)) {
      error = "One or more values are too long or contain unsupported characters.";
    }
    skus.add(sku);
    return { line, product, error };
  });
}
