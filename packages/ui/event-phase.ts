export const eventPhases: Record<string, string> = {
  DRAFT: "筹备中",
  OPEN: "销售中",
  CLOSED: "销售已结束",
  FROZEN: "名单已冻结",
  DRAWN: "已分配奖项",
  PUBLISHED: "已公示",
};

type TicketProgramme = {
  phase: string;
  cutoff?: number | string | null;
  channels: readonly string[];
  packages: readonly unknown[];
};

export function ticketSalesStatus(event: TicketProgramme, now = Date.now()) {
  if (event.cutoff && Number(event.cutoff) <= now) return "本场售票已结束";
  if (event.phase === "DRAFT" && !event.channels.includes("complimentary")) return "售票尚未开始";
  if (event.phase !== "DRAFT" && event.phase !== "OPEN") return "本场售票已结束";
  if (!event.channels.length) return "支付通道尚未开放";
  if (!event.packages.length) return "套餐待公布";
  return "";
}

export function ticketSalesOpen(event: TicketProgramme | null | undefined, now = Date.now()) {
  return !!event && ticketSalesStatus(event, now) === "";
}

// The event day follows the school clock in Shanghai (UTC+8).
export function drawPagesOpen(event?: { starts?: string | number | null; phase: string }, now = Date.now()) {
  if (!event) return false;
  if (!event.starts) return ["DRAWN", "PUBLISHED"].includes(event.phase);
  const schoolDay = (ms: number) => Math.floor((ms + 8 * 3600000) / 86400000);
  return schoolDay(now) >= schoolDay(Number(event.starts));
}
