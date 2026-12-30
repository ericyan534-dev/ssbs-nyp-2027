import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import Fastify from "fastify";
import { venuePresence } from "../apps/api/venue-presence.ts";

test("homepage unlock requires an explicit idle update from a connected venue", async () => {
  let stream: ServerResponse | undefined;
  const server = createServer((_req, res) => {
    stream = res;
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.flushHeaders();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  const app = Fastify();
  const unlocked = venuePresence(app, "http://127.0.0.1:" + address.port);
  const until = async (check: () => boolean) => {
    for (let tries = 0; tries < 200 && !check(); tries++) await delay(10);
    assert(check());
  };
  try {
    await app.ready();
    await until(() => !!stream);
    assert.equal(unlocked(), false);
    const update = (audienceLocked: boolean) => stream!.write("data: " + JSON.stringify({
      seq: 5, eventActive: audienceLocked, audienceLocked, round: null,
    }) + "\n\n");
    update(false);
    await until(unlocked);
    update(true);
    await until(() => !unlocked());
    update(false);
    await until(unlocked);
    stream!.end();
    await until(() => !unlocked());
  } finally {
    await app.close();
    server.closeAllConnections();
    server.close();
  }
});
