import { createRequire } from "node:module";
const services = createRequire(new URL("./package.json", import.meta.url));
export function watchErrors(dsn: string) {
  const sentry = services("@sentry/node");
  sentry.init({
    dsn,
    sendDefaultPii: false,
    beforeSend(event: any) {
      delete event.request;
      delete event.user;
      delete event.extra;
      return event;
    },
  });
  return (error: any) =>
    sentry.captureException(new Error(error.code || "Server error"));
}
export function prismaReports(url: string) {
  const { PrismaClient } = services("@prisma/client");
  const client = new PrismaClient({ datasourceUrl: url });
  return {
    async health() {
      const [entries, queued] = await Promise.all([
        client.entry.count(),
        client.mailJob.count({ where: { delivered: null, stopped_at: null } }),
      ]);
      return { issued_entries: entries, mail_backlog: queued };
    },
    close: () => client.$disconnect(),
  };
}
export async function scheduleMail(
  redis: string,
  work: () => Promise<boolean>,
) {
  const { Queue, Worker } = services("bullmq"),
    url = new URL(redis);
  const connection = {
    host: url.hostname,
    port: Number(url.port || 6379),
    password: url.password ? decodeURIComponent(url.password) : undefined,
    username: url.username || undefined,
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
  };
  const queue = new Queue("nyp-mail", { connection });
  await queue.upsertJobScheduler(
    "outbox",
    { every: 1000 },
    {
      name: "deliver",
      data: {},
      opts: { removeOnComplete: 50, removeOnFail: 250 },
    },
  );
  const worker = new Worker(
    "nyp-mail",
    async () => {
      for (let i = 0; i < 50; i++) if (!(await work())) break;
    },
    { connection, concurrency: 2 },
  );
  worker.on("error", (e: any) =>
    console.error("Mail worker error", e.code || "QUEUE"),
  );
  return async () => {
    await worker.close();
    await queue.close();
  };
}
