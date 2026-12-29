"use client";

export function ExportTrace({ view }: {view:string}) {
  function download() {
    const rows = Array.from(document.querySelectorAll<HTMLTableRowElement>("[data-trace] table tr"));
    const csv = rows.map(row=>Array.from(row.cells,cell=>{
      const value = cell.innerText.replace(/\s+/g," ").trim();
      const safe = /^[=+@-]/.test(value) && !/^[+-]?\d+([.]\d+)?$/.test(value) ? "'"+value : value;
      return '"'+safe.replaceAll('"','""')+'"';
    }).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff",csv],{type:"text/csv;charset=utf-8"}));
    const a = document.createElement("a");
    a.href=url; a.download=view+".csv"; a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <div className="flex gap-4 text-sm font-semibold print:hidden">
    <button onClick={download}>Export CSV</button>
    <button onClick={()=>window.print()}>Print</button>
  </div>;
}
