export function DualLabel({ lines }: { lines: string[] }) {
  return <span className="block tabular-nums">
    <strong className="block font-semibold">{lines[0]}</strong>
    {lines.slice(1).map((line, i) => <span key={i} className="block text-sm font-medium">{line}</span>)}
  </span>;
}
