const paths = {
  summary: "M3 4h7v7H3zm10 0h8v7h-8zM3 14h18v6H3z",
  planning: "M4 3v17h17M7 15l4-5 3 2 6-7m-5 0h5v5",
  movements: "M3 7h17l-4-4m4 14H3l4 4",
  all: "M12 2 3 7l9 5 9-5-9-5ZM3 7v10l9 5 9-5V7M12 12v10M8 4l9 5",
  empty: "M3 6h18v12H3zM8 12h8",
  low: "M12 3 2 21h20L12 3Zm0 6v5m0 3v.3",
  pending: "M5 5h14l3 16H2L5 5Zm3 5a5 5 0 0 1 8 0m-4 3 3-4",
  attention: "M3 18h18l-2-3V9a7 7 0 0 0-14 0v6l-2 3Zm7 3h4",
  missing: "M4 4h16v16H4zM9 9a3 3 0 1 1 4 3l-1 2m0 3v.1",
  send: "M5 19 19 5M6 5h13v13", receive: "M19 5 5 19m0-13v13h13",
  return: "M9 4 3 10l6 6M3 10h11a6 6 0 0 1 0 12H9",
  processing: "M3 4h7v7H3zm11 9h7v7h-7zM6 11v5h8",
  output: "M3 12l6 6L21 5", count: "M8 5H5v16h14V5h-3M8 3h8v5H8zM9 14l2 2 4-4",
  category: "M2 7 12 2l10 5-10 5L2 7Zm0 5 10 5 10-5M2 17l10 5 10-5",
  search: "M10 3a7 7 0 1 0 .01 0M15 15l6 6", collapse:"m7 3 5 5 5-5M7 21l5-5 5 5",
  chevron: "m9 5 7 7-7 7", down: "m5 9 7 7 7-7", sort: "m8 8 4-4 4 4m-8 8 4 4 4-4",
};
export function StockIcon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}
