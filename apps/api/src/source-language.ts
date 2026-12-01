/** Source metadata can use ISO 639-2 names even when target codes use BCP 47. */
export function sourceLanguageBase(value: unknown): string {
  const language = typeof value === "string" ? value.trim().toLowerCase().replace(/_/g, "-").split("-")[0] : "";
  return ["eng", "english"].includes(language) ? "en" : language;
}

export function sourceLanguageBaseSql(expression: string): string {
  const base = `split_part(replace(lower(btrim(COALESCE(${expression},'und'))),'_','-'),'-',1)`;
  return `(CASE WHEN ${base} IN ('eng','english') THEN 'en' ELSE ${base} END)`;
}
