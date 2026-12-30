// The English tables are a third of the student bundle and Chinese readers never use
// them, so they load on demand. Call loadEnglish() before rendering in English.
const english: Record<string, string> = {};
let englishLoad: Promise<void> | undefined;
export const englishLoaded = () => englishLoad !== undefined && Object.keys(english).length > 0;
export function loadEnglish() {
  return englishLoad ??= import("./english.ts").then(({ tables }) => {
    for (const table of tables) Object.assign(english, table);
  });
}
export type Locale = "zh-CN" | "en";
export function translate(current: Locale, source: string, values?: Record<string, string | number>) {
  let text = source;
  if (current === "en") {
    const key = source.trim();
    if (Object.hasOwn(english, key))
      text = source.replace(key, () => english[key]);
  }
  return values ? text.replace(/\{(\w+)\}/g, (raw, name) => String(values[name] ?? raw)) : text;
}
