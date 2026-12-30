import { translate, type Locale } from "./catalog.ts";

type Metric = { key: string; domain: string; label: string; unit: string; source: string; value: number | string | null };
const tiers: Record<string,string> = { TOP: "特等奖", FIRST: "一等奖", SECOND: "二等奖", THIRD: "三等奖", SPECIAL: "特别奖" };

export function reportMetrics(metrics: Metric[], query: string, locale: Locale) {
  const t = (s: string, values?: Record<string,string>) => translate(locale, s, values);
  const term = query.toLowerCase();
  // Gross receipts and cash reconciliations are internal provider metrics.
  return metrics.filter(m => m.key !== "gross" && m.key !== "net").map(m => {
    let label = t(m.label);
    if (m.key.startsWith("value_")) label = t("{tier}奖品价值", { tier: t(tiers[m.key.slice(6)] || m.key.slice(6)) });
    if (m.key.startsWith("geo_score_")) label = t("地图得分 {range}", { range: m.label.split(" ").at(-1) || "" });
    if (m.key.startsWith("income_")) label = t("{date} 净收入", { date: m.key.slice(7) });
    if (m.key.startsWith("staff_") && m.domain === "领取") label = t("核销员 {id}", { id: m.key.slice(6,14) });
    return { ...m, label, domain: t(m.domain), source: t(m.source), unit: t(m.unit) };
  }).filter(m => [m.key, m.domain, m.label, m.source].join(" ").toLowerCase().includes(term));
}
