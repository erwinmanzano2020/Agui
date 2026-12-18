export const pickerTileColors = [
  ["", "White"], ["green", "Green"], ["blue", "Blue"], ["amber", "Amber"],
  ["violet", "Violet"], ["rose", "Rose"],
] as const;

export const pickerTileLabelLimit = 8;

const eggSizes = [
  ["XL", /^(?:xl|xtra large|extra large)$/i],
  ["L", /^(?:l|large)$/i],
  ["M", /^(?:m|medium)$/i],
  ["S", /^(?:s|small)$/i],
  ["XS", /^(?:xs|xtra small|extra small)$/i],
  ["PW", /^(?:pw|pee\s?wee)$/i],
] as const;

export function eggPickerSize(values: (string | null | undefined)[]) {
  const names = values.map((value) => value?.trim().replace(/^eggs?\s*[·:-]?\s+/i, "").replace(/\s+eggs?$/i, ""));
  const rank = eggSizes.findIndex(([, pattern]) => names.some((name) => name && pattern.test(name)));
  return { label: eggSizes[rank]?.[0] ?? "", rank: rank < 0 ? eggSizes.length : rank };
}

export function defaultPickerTileLabel(group: string, form: string | null | undefined, ...details: (string | null | undefined)[]) {
  if (/^eggs?$/i.test(group.trim())) return eggPickerSize([form, ...details]).label;
  if (form?.trim().toLowerCase() === "buo") return "BUO";
  return form?.trim().match(/^(?:sliced?\s+)?(#(?:3|5))$/i)?.[1] ?? "";
}
