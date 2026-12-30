import "./ticket-eligibility.css";
import { getLocale } from "../i18n/locale";

export type TicketRange = [number, number];

export function disabledLabel(count: number, total: number) {
  if (getLocale() === "en") return count === total ? "Disabled" : count + " of " + total + " disabled";
  return count === total ? "已停用" : total + " 张中有 " + count + " 张已停用";
}

export function DisabledTickets({ ranges, total }: { ranges?: TicketRange[]; total: number }) {
  if (!ranges?.length) return null;
  const count = ranges.reduce((n, [lo, hi]) => n + hi - lo + 1, 0);
  const number = (id: number) => String(id).padStart(8, "0");
  return <div className="ticket-eligibility">
    <strong className="eligibility-label">{disabledLabel(count, total)}</strong>
    <span>{getLocale() === "en" ? "Excluded from the draw" : "不参与抽奖"}</span>
    <p className="digits" translate="no">{ranges.map(([lo, hi]) => lo === hi ? number(lo) : number(lo) + "–" + number(hi)).join(", ")}</p>
  </div>;
}
