export const brandThemes = [
  { id: "pine", label: "Pine", description: "Forest green" },
  { id: "ocean", label: "Ocean", description: "Deep blue" },
  { id: "amber", label: "Amber", description: "Warm ochre" },
] as const;

export type BrandTheme = (typeof brandThemes)[number]["id"];

export function isBrandTheme(value: unknown): value is BrandTheme {
  return brandThemes.some((theme) => theme.id === value);
}

export function resolveBrandTheme(value: unknown): BrandTheme {
  return isBrandTheme(value) ? value : "pine";
}
