import { audit, mail, one, type Store } from "./db.ts";

export async function recordOperations(db: Store, report: { issues: string[]; [key: string]: unknown }, recipients: string) {
  await db.transaction(async tx => {
    await tx.query("SELECT pg_advisory_xact_lock(17532027)");
    const previous = await one(tx, "SELECT id,detail FROM audit WHERE action='operations.check' ORDER BY id DESC LIMIT 1");
    const delayed = await one(tx, "SELECT count(*) AS n FROM outbox WHERE delivered IS NULL AND stopped_at IS NULL AND (due<$1 OR attempts>=3)", [Date.now()-15*60000]);
    if (Number(delayed.n)) report.issues.push("mail-delivery");
    report.issues.sort();
    const changed = JSON.stringify(previous?.detail.issues ?? []) !== JSON.stringify(report.issues);
    await audit(tx, "vps", "operations.check", report);
    if (!changed) return;
    const action = report.issues.length ? "operations.incident" : "operations.recovered";
    await audit(tx, "vps", action, { issues: report.issues });
    for (const address of new Set(recipients.split(",").map(s => s.trim()).filter(Boolean))) {
      await mail(tx, [action, previous?.id || 0, address].join(":"), address,
        report.issues.length ? "SSBS NYP operational incident" : "SSBS NYP service recovered",
        report.issues.length ? "Staff health checks need attention: " + report.issues.join(", ") + ". Open System Health on admin.ssbs.app for details." : "The VPS checks have recovered. Open System Health on admin.ssbs.app for the latest measurements.");
    }
  });
}
