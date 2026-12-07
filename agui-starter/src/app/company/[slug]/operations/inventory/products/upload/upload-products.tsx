"use client";

import { useState, useTransition } from "react";
import { stationPrimary, stationSecondary } from "../../../station-controls";
import { processProductCsv } from "./actions";
import { template } from "./product-csv";

type Result = Awaited<ReturnType<typeof processProductCsv>>;

export function UploadProducts({ slug }: { slug: string }) {
  const [pending, start] = useTransition();
  const [file, setFile] = useState<File>();
  const [csv, setCsv] = useState("");
  const [result, setResult] = useState<Result>();

  function run(save: boolean) {
    if (!file) return;
    setResult(undefined);
    start(async () => {
      if (file.size > 150_000) {
        setResult({ error: "Choose a CSV file under 150 KB." });
        return;
      }
      try {
        const content = save ? csv : await file.text();
        setCsv(content);
        setResult(await processProductCsv(slug, content, save));
      } catch {
        setResult({ error: "Could not check the upload. Try again." });
      }
    });
  }

  const ready = result?.preview?.filter((row) => row.add).length ?? 0;
  const invalid = result?.preview?.filter((row) => row.invalid).length ?? 0;
  return <>
    <p>Open the template in Google Sheets, enter one variant per row, then download your sheet as a CSV.</p>
    <a className={stationSecondary} download="agui-products-template.csv"
      href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`}>Download CSV template</a>
    <div className="flex flex-wrap items-end gap-3">
      <label className="block text-sm font-medium">
        Product CSV
        <input className="mt-1 block" type="file" accept=".csv,text/csv" disabled={pending}
          onChange={(event) => { setFile(event.target.files?.[0]); setResult(undefined); setCsv(""); }} />
      </label>
      <button type="button" className={stationSecondary} disabled={!file || pending}
        onClick={() => run(false)}>Preview products</button>
    </div>
    {pending && <p role="status">Checking products…</p>}
    {result?.error && <p role="alert" className="text-red-700 dark:text-red-300">{result.error}</p>}
    {result?.added != null && <p role="status">{result.added} products added.</p>}
    {result?.preview && <>
      <p role="status">{ready} ready to add · {invalid} to fix · {result.preview.length - ready - invalid} already in the catalog</p>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-left text-sm">
          <thead><tr>{["Row", "SKU", "Product", "Stock unit", "Result"].map((label) =>
            <th key={label} scope="col" className="px-3 py-2">{label}</th>)}</tr></thead>
          <tbody>{result.preview.map((row) => <tr key={row.line} className="border-t border-border">
            <td className="px-3 py-2">{row.line}</td><td className="px-3 py-2">{row.sku}</td>
            <td className="px-3 py-2">{row.name}</td><td className="px-3 py-2">{row.unit}</td>
            <td className="px-3 py-2">{row.status}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <button type="button" className={stationPrimary} disabled={!ready || Boolean(invalid) || pending || Boolean(result.error)}
        onClick={() => run(true)}>Add {ready} products</button>
    </>}
  </>;
}
