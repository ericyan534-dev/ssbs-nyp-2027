import {breakAfter,isProgramme} from "../../packages/awards/lineup.ts";
import { venueTelemetry } from "./telemetry.ts";
import { mediaFiles } from "../api/media.ts";
import { showOperations } from "./bridge.ts";
import { mkdirSync, chmodSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { randomUUID, randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { checkPass } from "../../packages/live-protocol/pass.ts";
import { floorCredit, floors } from "../../packages/game-scoring/floors.ts";
import { campusFloors, campusSize } from "../../packages/game-scoring/campus.ts";
import { geoScore } from "../../packages/game-scoring/index.ts";
import { string, integer, fail } from "../api/db.ts";
import { cookie, hash } from "../api/auth.ts";
type Payload = Record<string, any>;
const states = [
  "DRAFT",
  "READY",
  "OPEN",
  "PAUSED",
  "LOCKED",
  "REVEALED",
  "FINISHED",
];
const modes = ["poll", "geo", "ai", "wrapped", "danmu"];
function point(n: any) {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 1)
    fail(400, "位置无效");
  return n;
}
function media(v: any) {
  if (typeof v !== "string" || !/^\/media\/[a-zA-Z0-9_.-]+$/.test(v))
    fail(400, "请使用已预载的现场素材");
  return v;
}
function config(input: Payload) {
  const mode = input.mode;
  if (!modes.includes(mode)) fail(400, "节目类型无效");
  const r: Payload = {
    mode,
    title: string(input.title, 240),
    duration: integer(input.duration || 60, 5, 3600),
    format: "single",
    showLiveCounts: mode === "poll" && input.showLiveCounts === true && input.hideCount !== true,
    hideCount: input.hideCount === true,
  };
  if (["poll", "wrapped", "ai"].includes(mode)) {
    r.format = mode === "ai" ? "single" : input.format || "single";
    if (
      !["single", "multiple", "numeric", "ranking", "word"].includes(r.format)
    )
      fail(400, "题型无效");
    if (!["numeric", "word"].includes(r.format)) {
      r.choices = mode === "ai" ? ["人类", "AI"] : input.choices;
      if (
        !Array.isArray(r.choices) ||
        r.choices.length < 2 ||
        r.choices.length > 20
      )
        fail(400, "请提供 2 至 20 个选项");
      r.choices = r.choices.map((v: any) => string(v, 100));
      if (mode === "poll" && r.format === "single" && r.choices.length === 2) {
        r.chart = ["ring", "columns", "dots"].includes(input.chart) ? input.chart : "ring";
      }
      r.max = integer(
        r.format === "ranking"
          ? r.choices.length
          : input.max || r.choices.length,
        1,
        r.choices.length,
      );
    }
    if (r.format === "numeric") {
      r.min = integer(input.min ?? 0, -1000000, 1000000);
      if (mode === "poll" && r.format === "single" && r.choices.length === 2) {
        r.chart = ["ring", "columns", "dots"].includes(input.chart) ? input.chart : "ring";
      }
      r.max = integer(input.max ?? 100, r.min, 1000000);
    }
    if (mode === "ai") {
      r.answer = integer(input.answer, 0, 1);
      r.explanation = string(input.explanation, 300);
      r.source = string(input.source, 300);
    }
    if (mode === "wrapped") {
      r.fact = string(input.fact, 300);
      r.source = string(input.source, 300);
    }
    if (input.image) r.image = media(input.image);
  }
  if (mode === "geo") {
    Object.assign(r, {
      image: media(input.image),

      x: point(input.x),
      y: point(input.y),
      width: integer(input.width, 1, 10000),
      height: integer(input.height, 1, 10000),
    });
    if (input.plans) {
      r.plans = Object.fromEntries(floors.filter(f => input.plans[f]).map(f => [f, media(input.plans[f])]));
      if (!floors.includes(input.floor) || !r.plans[input.floor]) fail(400, "请选择正确楼层的平面图。");
      r.floor = input.floor;
      if (input.panorama === true || input.views) {
        if (r.width !== campusSize.width || r.height !== campusSize.height ||
            !campusFloors.every(f => r.plans[f] && input.views?.[f]) || !campusFloors.includes(r.floor))
          fail(400, "请提供完整的六层校园地图。");
        if (!Number.isFinite(input.maxDistance) || input.maxDistance <= 0 ||
            input.maxDistance > Math.hypot(r.width,r.height)) fail(400,"无效的计分距离");
        r.maxDistance = input.maxDistance;
        if (input.panorama === true) {
          r.panorama = true;
          r.heading = point(input.heading ?? 0.5);
        }
        r.views = Object.fromEntries(campusFloors.map(f => [f, media(input.views[f])]));
      }
    } else r.map = media(input.map);
  }
  if (input.scheduledAt != null)
    r.scheduledAt = integer(input.scheduledAt, 1, Number.MAX_SAFE_INTEGER);
  return r;
}
export function venue(
  app: any,
  options: {
    file: string;
    publicKey: string;
    joinCode?: string;
    secure: boolean;
    central?: string;
    bridgeToken?: string;
    packKey?: string;
    serveMedia?: boolean;
    mediaDirectory?: string;
    verifierFile?: string;
    campusRound?: (level: string, lang: string) => Payload;
  },
) {
  if (options.file !== ":memory:")
    mkdirSync(dirname(options.file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(options.file);
  if (options.file !== ":memory:") chmodSync(options.file, 0o600);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS rounds(id TEXT PRIMARY KEY,config TEXT NOT NULL,state TEXT NOT NULL,deadline INTEGER,remaining INTEGER,seed TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS session_seed(id INTEGER PRIMARY KEY,seed TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS current(id INTEGER PRIMARY KEY CHECK(id=1),round_id TEXT,scene TEXT NOT NULL,preview TEXT NOT NULL);
 INSERT OR IGNORE INTO current(id,round_id,scene,preview) VALUES(1,NULL,'opening','opening');
 CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY,sub TEXT,role TEXT,expiry INTEGER);
 CREATE TABLE IF NOT EXISTS used_staff_pass(id TEXT PRIMARY KEY,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS votes(round_id TEXT,sub TEXT,value TEXT,score INTEGER,distance REAL,PRIMARY KEY(round_id,sub));
 CREATE TABLE IF NOT EXISTS requests(sub TEXT,key TEXT,body TEXT,response TEXT,PRIMARY KEY(sub,key));
 CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY,round_id TEXT,sub TEXT,value TEXT,status TEXT,at INTEGER);
 CREATE TABLE IF NOT EXISTS journal(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE,at INTEGER,actor TEXT,type TEXT,detail TEXT);
 CREATE TABLE IF NOT EXISTS assets(digest TEXT PRIMARY KEY,metadata TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS ban(sub TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS joins(ip TEXT PRIMARY KEY,count INTEGER,until INTEGER);`);
  db.prepare("INSERT OR IGNORE INTO session_seed VALUES(1,?)").run(
    randomUUID(),
  );
  const currentColumns = new Set(
    db
      .prepare("PRAGMA table_info(current)")
      .all()
      .map((row) => row.name),
  );
  if (!currentColumns.has("event_active"))
    db.exec("ALTER TABLE current ADD COLUMN event_active INTEGER NOT NULL DEFAULT 0");
  for (const column of ["countdown_at", "preview_countdown_at"])
    if (!currentColumns.has(column))
      db.exec("ALTER TABLE current ADD COLUMN " + column + " INTEGER");
  db.exec(
    "CREATE TABLE IF NOT EXISTS moderation_settings(id INTEGER PRIMARY KEY CHECK(id=1),cooldown INTEGER NOT NULL); INSERT OR IGNORE INTO moderation_settings(id,cooldown) VALUES(1,15)",
  );
  const settingsColumns = new Set(
    db
      .prepare("PRAGMA table_info(moderation_settings)")
      .all()
      .map((r) => r.name),
  );
  if (!settingsColumns.has("muted"))
    db.exec(
      "ALTER TABLE moderation_settings ADD COLUMN muted INTEGER NOT NULL DEFAULT 0",
    );
  if (!settingsColumns.has("capacity"))
    db.exec(
      "ALTER TABLE moderation_settings ADD COLUMN capacity INTEGER NOT NULL DEFAULT 2000",
    );
  const msgColumns = new Set(
    db
      .prepare("PRAGMA table_info(messages)")
      .all()
      .map((r) => r.name),
  );
  if (!msgColumns.has("displayed"))
    db.exec("ALTER TABLE messages ADD COLUMN displayed INTEGER");
  if (!msgColumns.has("flag"))
    db.exec("ALTER TABLE messages ADD COLUMN flag TEXT");
  const sessionSeed = String(
    db.prepare("SELECT seed FROM session_seed").get()!.seed,
  );
  const telemetry = venueTelemetry();
  const bus = new EventEmitter();
  bus.setMaxListeners(0);
  let broadcast: ReturnType<typeof setTimeout> | undefined;
  function changed() {
    if (broadcast) return;
    broadcast = setTimeout(() => {
      broadcast = undefined;
      bus.emit("snapshot", snapshot());
    }, 75);
    broadcast.unref();
  }
  bus.on("changed", changed);
  const get = (sql: string, ...v: any[]): any => db.prepare(sql).get(...v),
    all = (sql: string, ...v: any[]): any[] => db.prepare(sql).all(...v),
    run = (sql: string, ...v: any[]) => db.prepare(sql).run(...v);
  const record = (actor: string, type: string, detail: Payload = {}) =>
    run(
      "INSERT INTO journal(id,at,actor,type,detail) VALUES(?,?,?,?,?)",
      randomUUID(),
      Date.now(),
      actor,
      type,
      JSON.stringify({
        schema_version: 1,
        origin_id: sessionSeed,
        session_id: "nyp-2027-main",
        ...detail,
      }),
    );
  if (!get("SELECT seq FROM journal LIMIT 1"))
    record("venue", "session.opened");
  const show = showOperations(db, options, record);
  app.addHook("onResponse", async (req: any, reply: any) => {
    if (req.routeOptions.url === "/live/v1/round/:id/submit")
      telemetry.submit(reply.statusCode === 200, reply.elapsedTime);
  });
  function tx<T>(fn: () => T) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const v = fn();
      db.exec("COMMIT");
      return v;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  function user(req: any, roles?: string[]) {
    const u = get(
      "SELECT * FROM sessions WHERE digest=? AND expiry>?",
      hash(cookie(req, roles ? "nyp_operator" : "nyp_live")),
      Date.now(),
    );
    if (!u) fail(401, "请先加入现场");
    if (roles && !roles.includes(u.role)) fail(403, "权限不足");
    return u;
  }
  mediaFiles(
    app,
    options.mediaDirectory || ".data/media",
    (req) => user(req, ["admin", "operator"]),
    (item, u) =>
      tx(() => {
        run(
          "INSERT INTO assets VALUES(?,?) ON CONFLICT(digest) DO UPDATE SET metadata=excluded.metadata",
          item.digest,
          JSON.stringify(item),
        );
        record(u.sub, "asset.saved", { digest: item.digest });
      }),
    () => all("SELECT metadata FROM assets").map((r) => JSON.parse(r.metadata)),
    "/live/v1/admin/assets",
    options.serveMedia !== false,
  );
  const ops = ["admin", "operator"],
    mods = ["admin", "moderator", "operator"];
  function active() {
    const r = get("SELECT r.* FROM rounds r JOIN current c ON c.round_id=r.id");
    return r && { ...r, config: JSON.parse(r.config) };
  }
  // A restarted authority waits for an operator before taking more answers.
  const interrupted = active();
  if (interrupted?.state === "OPEN")
    tx(() => {
      const remaining = Math.max(0, interrupted.deadline - Date.now());
      run(
        "UPDATE rounds SET state=?,remaining=?,deadline=NULL WHERE id=?",
        remaining ? "PAUSED" : "LOCKED",
        remaining,
        interrupted.id,
      );
      record("recovery", remaining ? "round.paused" : "round.locked", {
        id: interrupted.id,
      });
    });
  function expire() {
    const r = active();
    if (r?.state === "OPEN" && r.deadline <= Date.now()) {
      tx(() => {
        run("UPDATE rounds SET state='LOCKED' WHERE id=?", r.id);
        record("clock", "round.locked", { id: r.id });
      });
      bus.emit("changed");
    }
  }
  function snapshot() {
    const r = active(),
      stage = get("SELECT scene,countdown_at,event_active FROM current"),
      scene = stage.scene,
      stageInfo = {
        eventActive: Boolean(stage.event_active),
        audienceLocked: Boolean(stage.event_active) || ["OPEN", "PAUSED", "LOCKED", "REVEALED"].includes(r?.state),
        danmuMuted: !!get("SELECT muted FROM moderation_settings").muted,
        serverTime: Date.now(),
        schemaVersion: 1,
        originId: sessionSeed,
        nextPrize: show.nextPrize(),
        countdownAt: stage.countdown_at || show.starts(),
      },
      seq = get("SELECT coalesce(max(seq),0) AS seq FROM journal").seq;
    if (!r)
      return {
        ...stageInfo,
        scene,
        seq,
        replay: get(
          "SELECT max(seq) AS seq FROM journal WHERE type='stage.replay'",
        ).seq,
        round: null,
        messages: [],
        award: show.publicAward(),
      };
    const { answer, explanation, fact, source, x, y, floor, maxDistance, ...info } = r.config;
    const tally = all(
      "SELECT value,score,distance,sub FROM votes WHERE round_id=?",
      r.id,
    );
    const result: Payload = {},
      revealed = ["REVEALED", "FINISHED"].includes(r.state);
    if (revealed || info.showLiveCounts) {
      if (revealed)
        Object.assign(result, { answer, explanation, fact, source, x, y, floor });
      if (info.choices) {
        if (!info.hideCount || revealed) result.respondents = tally.length;
        result.counts = info.choices.map((_: any, i: number) =>
          tally.reduce((sum, v) => {
            const a = JSON.parse(v.value);
            return (
              sum +
              (Array.isArray(a)
                ? info.format === "ranking"
                  ? a.length - a.indexOf(i)
                  : Number(a.includes(i))
                : Number(a === i))
            );
          }, 0),
        );
      }
      if (info.format === "word") {
        result.words = all(
          "SELECT value,count(*) AS total FROM messages WHERE round_id=? AND status='APPROVED' GROUP BY value ORDER BY total DESC,value LIMIT 30",
          r.id,
        );
      }
      if (info.format === "numeric") {
        const v = tally.map((a) => JSON.parse(a.value)).sort((a, b) => a - b);
        result.median = v.length
          ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2
          : null;
      }
      if (info.mode === "geo") {
        const pins = tally.map(v => JSON.parse(v.value));
        result.points = floor ? pins.filter(pin => pin.floor === floor) : pins;
        if (floor) result.otherFloors = pins.length - result.points.length;
      }
      if (["geo", "ai"].includes(info.mode)) {
        result.leaders = all(
          "SELECT sub,sum(score) AS score,sum(distance) AS distance FROM votes JOIN rounds ON rounds.id=votes.round_id WHERE json_extract(config,'$.mode')=? AND rounds.state IN ('REVEALED','FINISHED') GROUP BY sub",
          info.mode,
        )
          .sort(
            (a, b) =>
              b.score - a.score ||
              a.distance - b.distance ||
              hash(r.seed + a.sub).localeCompare(hash(r.seed + b.sub)),
          )
          .slice(0, 10)
          .map((v) => ({ name: hash(v.sub).slice(0, 6), score: v.score }));
      }
    }
    return {
      ...stageInfo,
      seq,
      scene,
      replay: get(
        "SELECT max(seq) AS seq FROM journal WHERE type='stage.replay'",
      ).seq,
      award: show.publicAward(),
      round: {
        id: r.id,
        ...info,
        state: r.state,
        deadline: r.deadline,
        remaining: r.remaining,
        seed: r.seed,
        count:
          info.hideCount && !revealed
            ? null
            : info.format === "word" || info.mode === "danmu"
              ? get(
                  "SELECT count(DISTINCT sub) AS n FROM messages WHERE round_id=?",
                  r.id,
                ).n
              : tally.length,
        result,
      },
      messages: get("SELECT muted FROM moderation_settings").muted
        ? []
        : all(
            "SELECT id,value FROM messages WHERE round_id=? AND status='APPROVED' ORDER BY at DESC LIMIT 20",
            r.id,
          ).reverse(),
    };
  }
  function once(req: any, u: any, fn: () => any) {
    const key = string(req.headers["idempotency-key"], 100),
      body = JSON.stringify([req.url, req.body]);
    let fresh = false;
    const value = tx(() => {
      const p = get("SELECT * FROM requests WHERE sub=? AND key=?", u.sub, key);
      if (p) {
        if (p.body !== body) fail(409, "请求内容不同");
        return JSON.parse(p.response);
      }
      const res = fn();
      run(
        "INSERT INTO requests VALUES(?,?,?,?)",
        u.sub,
        key,
        body,
        JSON.stringify(res),
      );
      fresh = true;
      return res;
    });
    if (fresh) bus.emit("changed");
    return value;
  }
  function join(req: any, reply: any, showDay: boolean) {
    let p: any;
    if (req.body?.pass !== undefined) {
      p = checkPass(string(req.body.pass, 3000), options.publicKey);
      if (!p) fail(403, "现场通行证已失效");
    } else {
      if (showDay) fail(401, "请先加入现场");
      const existing = get(
        "SELECT sub,role FROM sessions WHERE digest=? AND role IN ('guest','student') AND expiry>?",
        hash(cookie(req, "nyp_live")),
        Date.now(),
      );
      if (existing) return { role: existing.role, audienceId: hash(sessionSeed + ":" + existing.sub) };
      const now = Date.now();
      run(
        "INSERT INTO joins VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET count=CASE WHEN until<? THEN 1 ELSE count+1 END,until=CASE WHEN until<? THEN excluded.until ELSE until END",
        req.ip,
        now + 60000,
        now,
        now,
      );
      if (get("SELECT count FROM joins WHERE ip=?", req.ip).count > 1200)
        fail(429, "请稍后重试");
      p = { sub: randomUUID(), role: "guest", exp: now + 12 * 3600000 };
    }
    const raw = randomBytes(32).toString("hex"),
      operator = mods.includes(p.role);
    if (showDay && !operator) fail(403, "权限不足");
    const shiftSeconds = 12 * 60 * 60;
    const expiry = showDay ? Date.now() + shiftSeconds * 1000 : p.exp;
    tx(() => {
      if (operator) {
        if (typeof p.jti !== "string") fail(403, "现场通行证已失效");
        run("DELETE FROM used_staff_pass WHERE expires <= ?", Date.now());
        const used = run("INSERT OR IGNORE INTO used_staff_pass VALUES(?,?)", p.jti, p.exp);
        if (!used.changes) fail(403, "现场通行证已失效");
      }
      run("INSERT INTO sessions VALUES(?,?,?,?)", hash(raw), p.sub, p.role, expiry);
      record(p.sub, "participant.joined", { role: p.role });
    });
    reply.header(
      "Set-Cookie",
      (operator ? "nyp_operator" : "nyp_live") + "=" + raw +
        "; Path=/; HttpOnly; SameSite=Strict" +
        (showDay ? "; Max-Age=" + shiftSeconds : "") +
        (options.secure ? "; Secure" : ""),
    );
    return showDay ? { role: p.role } : { role: p.role, audienceId: hash(sessionSeed + ":" + p.sub) };
  }
  app.post("/live/v1/join", (req, reply) => join(req, reply, false));
  // The venue gateway exposes this session exchange only to the operator network.
  app.post("/live/v1/admin/session", (req, reply) => join(req, reply, true));
  app.post("/live/v1/admin/logout", async (req, reply) => {
    const actor = user(req, mods);
    tx(() => {
      run("DELETE FROM sessions WHERE digest=?", actor.digest);
      record(actor.sub, "operator.signed_out", {});
    });
    reply.header("Set-Cookie", "nyp_operator=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict" + (options.secure ? "; Secure" : ""));
    return { ok: true };
  });
  // Only the private projector needs to warm the full campus before a round.
  const campusMedia = options.campusRound ? campusFloors.flatMap(level=>{
    const round=options.campusRound!(level,"en");
    return [round.plans[level],round.views[level],round.image];
  }) : [];
  function mediaManifest(privateProjector=false) {
    // A previously prepared round can still require an image whose local upload is missing.
    const urls: string[] = all(`SELECT json_extract(metadata,'$.url') AS url FROM assets
      UNION SELECT json_extract(config,'$.image') FROM rounds
      UNION SELECT json_extract(config,'$.map') FROM rounds
      UNION SELECT value FROM rounds, json_each(rounds.config,'$.plans')
      UNION SELECT value FROM rounds, json_each(rounds.config,'$.views') ORDER BY url`)
      .map(row => row.url).filter(url => typeof url === "string" && /^\/media\/[a-f0-9]{64}\.webp$/.test(url));
    const files = privateProjector ? [...new Set([...urls,...campusMedia])].sort() : urls;
    return {urls:files, digest: hash(files.join("\n"))};
  }
  app.get("/live/v1/media", async () => mediaManifest());
  // The projector and the audience follow one clock. Only the projector
  // needs the clue image. Strip it from both audience transports.
  function screenState(req: any, state: any) {
    if (state.round?.mode !== "geo" || req.query.view === "stage") return state;
    const {image, heading, ...round} = state.round;
    return {...state, round};
  }
  app.get("/live/v1/state", async (req: any) => {
    expire();
    return screenState(req, snapshot());
  });
  app.get("/live/v1/me", async (req: any) => {
    const u = user(req),
      r = active();
    return {
      role: u.role,
      wins: show
        .privateAwards(u.sub)
        .map((s: any) => ({
          id: s.id,
          title: s.title,
          tier: s.tier,
          mode: "LIVE",
          number: s.number,
          call_until: s.state?.call_until,
          instructions: s.instructions,
        })),
      vote: r
        ? get(
            (["REVEALED", "FINISHED"].includes(r.state)
              ? "SELECT value,score,distance FROM votes"
              : "SELECT value FROM votes") + " WHERE sub=? AND round_id=?",
            u.sub,
            r.id,
          )
        : null,
      messages: r
        ? all(
            "SELECT id,value,status FROM messages WHERE sub=? AND round_id=? ORDER BY at DESC",
            u.sub,
            r.id,
          )
        : [],
    };
  });
  app.get("/live/v1/events", async (req: any, reply: any) => {
    reply.hijack();
    const stream = reply.raw;
    stream.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    });
    const send = (s: any = snapshot()) => {
      if (stream.destroyed) return;
      if (stream.writableLength > 262144) {
        stream.destroy();
        return;
      }
      stream.write("id: " + s.seq + "\ndata: " + JSON.stringify(screenState(req, s)) + "\n\n");
    };
    telemetry.open(!!req.headers["last-event-id"]);
    send();
    bus.on("snapshot", send);
    const disconnect = () => stream.destroy();
    bus.once("shutdown", disconnect);
    const ping = setInterval(() => stream.write(": heartbeat\n\n"), 15000);
    stream.on("close", () => {
      telemetry.close();
      bus.off("snapshot", send);
      bus.off("shutdown", disconnect);
      clearInterval(ping);
    });
  });
  app.post("/live/v1/round/:id/submit", async (req: any) => {
    expire();
    const u = user(req);
    return once(req, u, () => {
      const r = active();
      if (
        !r ||
        r.id !== req.params.id ||
        r.state !== "OPEN" ||
        Date.now() >= r.deadline
      )
        fail(409, "本轮已结束");
      const c = r.config;
      let v = req.body.value;
      let score = 0,
        distance: number | null = 0;
      if (c.mode === "danmu" || c.format === "word") {
        const msg = string(v, 80);
        if (
          [...msg].reduce((n, ch) => n + (ch.charCodeAt(0) > 255 ? 2 : 1), 0) >
            80 ||
          /https?:|www\.|[<>]/i.test(msg)
        )
          fail(400, "请缩短留言并移除链接");
        if (
          get("SELECT sub FROM ban WHERE sub=?", u.sub) ||
          get(
            "SELECT id FROM messages WHERE sub=? AND at>?",
            u.sub,
            Date.now() -
              1000 * get("SELECT cooldown FROM moderation_settings").cooldown,
          )
        )
          fail(429, "请稍后再发送");
        const settings = get("SELECT capacity FROM moderation_settings");
        if (
          get("SELECT count(*) AS n FROM messages WHERE round_id=?", r.id).n >=
          settings.capacity
        )
          fail(429, "本轮留言已满");
        const flag =
          /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:^|\D)1[3-9]\d{9}(?!\d)|(?:^|\D)\d{17}[\dX](?!\d)/i.test(
            msg,
          )
            ? "possible_contact"
            : /操你|傻逼|fuck|shit/i.test(msg)
              ? "language"
              : null;
        const id = randomUUID();
        run(
          "INSERT INTO messages(id,round_id,sub,value,status,at,flag) VALUES(?,?,?,?,?,?,?)",
          id,
          r.id,
          u.sub,
          msg,
          "PENDING",
          Date.now(),
          flag,
        );
        record(u.sub, "danmu.submitted", { id, round: r.id });
        return { status: "PENDING", id };
      }
      if (c.mode === "geo") {
        if (c.plans && (!floors.includes(v?.floor) || !c.plans[v.floor])) fail(400, "请选择有效楼层。");
        const credit = c.plans ? floorCredit(v.floor, c.floor) : 1;
        const g = geoScore(
          point(v?.x),
          point(v?.y),
          c.x,
          c.y,
          c.width,
          c.height,
          c.maxDistance,
          credit,
        );
        score = g.score;
        // A separate building has no shared coordinate system.
        distance = credit ? g.distance : null;
        v = c.plans ? {x:v.x, y:v.y, floor:v.floor} : {x:v.x, y:v.y};
      } else if (c.format === "numeric") integer(v, c.min, c.max);
      else if (["ranking", "multiple"].includes(c.format)) {
        if (
          !Array.isArray(v) ||
          !v.length ||
          new Set(v).size !== v.length ||
          v.length > c.max ||
          (c.format === "ranking" && v.length !== c.choices.length)
        )
          fail(400, "选项无效");
        v.forEach((i) => integer(i, 0, c.choices.length - 1));
      } else {
        integer(v, 0, c.choices.length - 1);
        if (c.mode === "ai") score = Number(v === c.answer);
      }
      run(
        "INSERT INTO votes VALUES(?,?,?,?,?) ON CONFLICT(round_id,sub) DO UPDATE SET value=excluded.value,score=excluded.score,distance=excluded.distance",
        r.id,
        u.sub,
        JSON.stringify(v),
        score,
        distance,
      );
      record(u.sub, "vote.accepted", {
        id: r.id,
        mode: c.mode,
        format: c.format,
        value: v,
        score,
        distance,
      });
      return { status: "ACCEPTED" };
    });
  });
  function hasGrandTitle() {
    return !!get("SELECT 1 FROM journal WHERE type='lottery.grand_title' AND json_extract(detail,'$.commitment')=? LIMIT 1", show.commitment());
  }
  app.get("/live/v1/admin/draw-screen",async(req:any,reply:any)=>{
    const actor=user(req,ops);
    reply.header("Cache-Control","private, no-store");
    const view=show.projector(), matches=isProgramme(view.slots);
    const announced=show.awards().filter((slot:any)=>slot.state);
    const index=announced.length-1, current=announced.at(-1);
    const interlude=matches && index===breakAfter-1 && hasGrandTitle();
    return {phase:view.phase,round:view.round,total:view.total,digest:view.digest,prepared:view.prepared,
      authority:"venue",matches,index,interlude,expiry:actor.expiry,
      winner:matches && current?.stageLabel && !interlude ?
        {number:current.number,name:current.stageLabel.name,room:current.stageLabel.room}:undefined};
  });
  app.post("/live/v1/admin/draw",async(req:any)=>{
    const actor=user(req,ops), view=show.projector();
    if (!view.prepared || !isProgramme(view.slots) || req.body?.digest!==view.digest)
      fail(409,"开奖资料尚未验证");
    try{show.drawPrepared(view.digest,actor.sub)}
    catch{fail(409,"信标与冻结记录不匹配，请核对轮次和签名")}
    changed();
    void show.sync();
    return {ok:true};
  });
  app.get("/live/v1/admin/state", async (req: any) => {
    const actor = user(req, mods);
    const queue = all(
      "SELECT id,value,status,flag FROM messages WHERE status='PENDING' ORDER BY at LIMIT 200",
    );
    const publicState = snapshot();
    const settings = get("SELECT * FROM moderation_settings"),
      moderation = {
        cooldownSeconds: settings.cooldown,
        muted: !!settings.muted,
        capacity: settings.capacity,
        history: all(
          "SELECT id,value,status,at,displayed AS displayedAt,flag FROM messages WHERE status!='PENDING' ORDER BY at DESC LIMIT 100",
        ),
      };
    if (actor.role === "moderator")
      return {
        ...publicState,
        role: actor.role,
        sessionExpires: actor.expiry,
        moderation,
        preview: publicState.scene,
        rounds: [],
        awards: [],
        queue,
      };
    const manifest = mediaManifest(true);
    const projectionCache = telemetry.projectionCache(manifest.digest, manifest.urls,
      (digest) => get("SELECT json_extract(metadata, '$.name') AS name FROM assets WHERE digest=?", digest)?.name || null);
    return {
      ...publicState,
      role: actor.role,
      sessionExpires: actor.expiry,
      moderation,
      telemetry: { ...telemetry.snapshot(), upstream: show.health(), projectionCache },
      previewCountdownAt:
        get("SELECT preview_countdown_at FROM current").preview_countdown_at ||
        show.starts(),
      preview: get("SELECT preview FROM current").preview,
      awards: show
        .awards()
        .map((s: any) => ({ id: s.id, title: s.title, revealed: !!s.state })),
      pack: show.commitment(),
      drawReady: show.readiness(),
      campusPlans: options.campusRound?.("1F","en").plans,
      campusClues: options.campusRound && Object.fromEntries(
        campusFloors.map(level=>[level,options.campusRound!(level,"en").image]),
      ),
      rounds: all("SELECT * FROM rounds ORDER BY rowid").map((r) => ({
        ...r,
        config: JSON.parse(r.config),
      })),
      queue,
    };
  });
  app.post("/live/v1/admin/rounds", async (req: any) => {
    const u = user(req, ops);
    return once(req, u, () => {
      const {campusLevel,lang,duration}=req.body;
      if (campusLevel!=null && (!options.campusRound || !campusFloors.includes(campusLevel)))
        fail(400,"请选择可用的校园全景地点。");
      let input = req.body;
      if (campusLevel != null) {
        const preset = options.campusRound!(campusLevel,lang);
        const {photo, heading} = req.body;
        input = {...preset, duration, heading};
        if (photo) {
          const image = media(photo.image);
          if (!get("SELECT 1 FROM assets WHERE json_extract(metadata,'$.url')=?",image))
            fail(400,"请先上传照片。");
          input = {...input, image, x:point(photo.x), y:point(photo.y), panorama:false};
        }
      }
      const c = config(input),
        id = randomUUID();
      run(
        "INSERT INTO rounds VALUES(?,?,?,?,?,?)",
        id,
        JSON.stringify(c),
        "READY",
        null,
        null,
        sessionSeed,
      );
      record(u.sub, "round.prepared", { id, mode: c.mode });
      return { id };
    });
  });
  app.post("/live/v1/admin/rounds/:id", async (req: any) => {
    const actor = user(req, ops);
    return once(req, actor, () => {
      const id = string(req.params.id),
        updated = config(req.body);
      const changed = run(
        "UPDATE rounds SET config=? WHERE id=? AND state='READY'",
        JSON.stringify(updated),
        id,
      );
      if (!changed.changes) fail(409, "只能修改待播节目");
      record(actor.sub, "round.edited", { id, mode: updated.mode });
      return { id };
    });
  });
  app.post("/live/v1/admin/cue", async (req: any) => {
    expire();
    const b = req.body,
      moderation = [
        "approve",
        "reject",
        "block",
        "clear",
        "set-cooldown",
        "set-muted",
        "set-capacity",
        "report",
      ].includes(b.action),
      u = user(req, moderation ? mods : ops);
    const outcome=once(req, u, () => {
      const r = active();
      if (b.roundId !== undefined && b.roundId !== r?.id) fail(409, "节目状态已改变");
      switch (b.action) {
        case "start_event":
          run("UPDATE current SET event_active=1 WHERE id=1");
          break;
        case "end_event":
          if (r && !["READY", "FINISHED"].includes(r.state)) {
            run("UPDATE rounds SET state='FINISHED',remaining=NULL,deadline=NULL WHERE id=?", r.id);
            record(u.sub, "stage.finish", { id: r.id });
          }
          run("UPDATE current SET event_active=0 WHERE id=1");
          break;
        case "open": {
          if (r && !["FINISHED", "READY"].includes(r.state))
            fail(409, "请先结束当前节目");
          const next = get(
            "SELECT * FROM rounds WHERE id=? AND state='READY'",
            string(b.id),
          );
          if (!next) fail(409, "节目未就绪");
          run(
            "UPDATE rounds SET state='OPEN',deadline=? WHERE id=?",
            Date.now() + JSON.parse(next.config).duration * 1000,
            next.id,
          );
          run("UPDATE current SET round_id=?,scene='round'", next.id);
          break;
        }
        case "pause":
        case "resume":
        case "lock":
        case "reveal":
        case "finish": {
          const transitions: Record<string, [string[], string]> = {
            pause: [["OPEN"], "PAUSED"],
            resume: [["PAUSED"], "OPEN"],
            lock: [["OPEN", "PAUSED"], "LOCKED"],
            reveal: [["LOCKED"], "REVEALED"],
            finish: [["REVEALED"], "FINISHED"],
          };
          const [from, to] = transitions[b.action];
          if (!r || !from.includes(r.state)) fail(409, "节目状态已改变");
          const remain =
            b.action === "pause"
              ? Math.max(0, r.deadline - Date.now())
              : r.remaining;
          run(
            "UPDATE rounds SET state=?,remaining=?,deadline=? WHERE id=?",
            to,
            remain,
            to === "OPEN" ? Date.now() + remain : null,
            r.id,
          );
          break;
        }
        case "grand-title": {
          const view=show.projector();
          if (!show.canReveal() || !isProgramme(view.slots) || view.digest!==b.digest ||
              show.awards().filter((s:any)=>s.state).length!==breakAfter || hasGrandTitle())
            fail(409,"请确认下一奖项");
          run("UPDATE current SET scene='prize-intro'");
          record(u.sub,"lottery.grand_title",{commitment:show.commitment()});
          break;
        }
        case "award": {
          if (!show.canReveal()) fail(409, "开奖资料尚未验证");
          const s = show.awards().find((v: any) => !v.state);
          if (!s || s.id !== b.id) fail(409, "请确认下一奖项");
          if (s.seq===breakAfter+1 && isProgramme(show.projector().slots) && !hasGrandTitle())
            fail(409,"请先显示大奖过场");
          const until = b.callSeconds
            ? Date.now() + 1000 * integer(b.callSeconds, 1, 600)
            : null;
          run("INSERT INTO awards VALUES(?,?,?)", s.id, Date.now(), until);
          run("UPDATE current SET scene='award'");
          record(u.sub, "lottery.winner_revealed", {
            slot: s.id,
            commitment: show.commitment(),
            callUntil: until,
          });
          break;
        }
        case "end-call": {
          const slot = string(b.id);
          run("UPDATE awards SET call_until=NULL WHERE slot=?", slot);
          record(u.sub, "lottery.stage_call_closed", { slot });
          break;
        }
        case "preview":
          if (
            ![
              "opening",
              "round",
              "slate",
              "blank",
              "award",
              "countdown",
              "transition",
              "trailer",
              "prize-intro",
              "after",
            ].includes(b.scene)
          )
            fail(400, "场景无效");
          const countdown =
            b.countdownAt != null
              ? integer(b.countdownAt, 1, Number.MAX_SAFE_INTEGER)
              : show.starts();
          if (b.scene === "countdown" && !countdown)
            fail(400, "请设置倒计时结束时间");
          run(
            "UPDATE current SET preview=?,preview_countdown_at=?",
            b.scene,
            countdown || null,
          );
          break;
        case "replay":
          if (
            get("SELECT scene FROM current").scene !== "award" ||
            !show.publicAward()
          )
            fail(409, "当前没有可重播的奖项");
          break;
        case "take":
          run(
            "UPDATE current SET scene=preview,countdown_at=preview_countdown_at",
          );
          break;
        case "slate":
        case "blank":
          run("UPDATE current SET scene=?", b.action);
          break;
        case "set-muted":
          if (typeof b.muted !== "boolean") fail(400, "设置无效");
          run("UPDATE moderation_settings SET muted=?", Number(b.muted));
          break;
        case "set-capacity":
          run(
            "UPDATE moderation_settings SET capacity=?",
            integer(b.capacity, 1, 10000),
          );
          break;
        case "report": {
          const item = run(
            "UPDATE messages SET status='REPORTED',flag='reported' WHERE id=? AND status IN ('PENDING','APPROVED')",
            string(b.id),
          );
          if (!item.changes) fail(409, "留言已处理");
          break;
        }
        case "set-cooldown":
          run(
            "UPDATE moderation_settings SET cooldown=?",
            integer(b.seconds, 1, 120),
          );
          break;
        case "clear":
          run("UPDATE messages SET status='CLEARED' WHERE status='APPROVED'");
          break;
        case "approve":
        case "reject":
        case "block": {
          const msg = get(
            "SELECT * FROM messages WHERE id=? AND status='PENDING'",
            string(b.id),
          );
          if (!msg) fail(409, "留言已处理");
          if (b.action === "block")
            run("INSERT OR IGNORE INTO ban VALUES(?)", msg.sub);
          run(
            "UPDATE messages SET status=? WHERE id=?",
            b.action === "approve" ? "APPROVED" : "REJECTED",
            msg.id,
          );
          break;
        }
        default:
          fail(400, "操作无效");
      }
      const names: Record<string, string> = {
        open: "round.started",
        lock: "round.locked",
        reveal: "round.result_revealed",
        approve: "danmu.approved",
        reject: "danmu.rejected",
        block: "danmu.blocked",
        take: "stage.scene_taken",
      };
      record(u.sub, names[b.action] || "stage." + b.action, {
        id: b.id || r?.id,
        scene:
          b.scene ||
          (b.action === "take"
            ? get("SELECT scene FROM current").scene
            : undefined),
      });
      if (b.action === "reveal" && ["geo", "ai"].includes(r?.config.mode))
        record(u.sub, "leaderboard.updated", { id: r.id });

      return { ok: true };
    });
    if(b.action==="award"||b.action==="grand-title")void show.sync();
    return outcome;
  });
  app.post("/live/v1/admin/beacon", { bodyLimit: 4096 }, async (req: any) => {
    const actor = user(req, ops);
    try {
      const ready = show.importBeacon(req.body?.beacon, actor.sub);
      changed();
      return ready;
    } catch {
      fail(409, "信标与冻结记录不匹配，请核对轮次和签名");
    }
  });
  app.post(
    "/live/v1/admin/show-pack",
    { bodyLimit: 8000000 },
    async (req: any) => {
      const operator = user(req, ops);
      if (!options.packKey) fail(503, "尚未配置演出包密钥");
      try {
        show.install(req.body,operator.sub);
      } catch {
        fail(400, "演出包验证失败");
      }
      return { commitment: show.commitment() };
    },
  );
  app.post("/live/v1/displayed", async (req: any) => {
    const id = string(req.body?.id, 64);
    return tx(() => {
      const changed = run(
        "UPDATE messages SET displayed=? WHERE id=? AND status='APPROVED' AND displayed IS NULL AND round_id=(SELECT round_id FROM current) AND (SELECT muted FROM moderation_settings)=0",
        Date.now(),
        id,
      );
      if (changed.changes) record("projector", "danmu.displayed", { id });
      return { ok: true };
    });
  });
  app.get("/live/v1/telemetry", async (req:any) =>
    req.query.media==="1" ? mediaManifest(true) : {enabled: true});
  app.post("/live/v1/telemetry", async (req: any) => {
    const b = req.body || {};
    if (b.screen !== undefined) {
      if (typeof b.screen !== "string" || !/^[a-f0-9]{32}$/.test(b.screen) ||
        !(b.digest === null || (typeof b.digest === "string" && /^[a-f0-9]{64}$/.test(b.digest))) ||
        !Number.isSafeInteger(b.cached) || b.cached < 0 || typeof b.readable !== "boolean" ||
        (b.checking !== undefined && typeof b.checking !== "boolean") ||
        !Array.isArray(b.failed) || b.failed.length > 5 ||
        b.failed.some((id: unknown) => typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id)))
        fail(400, "投影测量值无效");
      telemetry.projector({screen: b.screen, digest: b.digest, cached: b.cached, readable: b.readable, checking:b.checking, failed: b.failed});
      return {ok: true};
    }
    const fps = Number(b.fps),
      delay = b.cueDelayMs == null ? null : Number(b.cueDelayMs);
    if (
      !Number.isFinite(fps) ||
      fps < 0 ||
      fps > 360 ||
      (delay !== null &&
        (!Number.isFinite(delay) || delay < 0 || delay > 60000))
    )
      fail(400, "投影测量值无效");
    telemetry.stage(fps, delay);
    return { ok: true };
  });
  let failureReported = false;
  const report = setInterval(() => {
    if (!options.central) return;
    const health = show.health();
    if (health.failures && !failureReported) {
      record("venue", "system.connection_degraded", {
        failures: health.failures,
      });
      failureReported = true;
    }
    if (!health.failures) failureReported = false;
    record("venue", "system.venue_metrics", {
      ...telemetry.snapshot(),
      cursor: health.cursor,
      scene: get("SELECT scene FROM current").scene,
    });
  }, 30000);
  report.unref();
  const sync = setInterval(show.sync, 3000);
  sync.unref();
  const timer = setInterval(expire, 500);
  timer.unref();
  app.addHook("preClose", async () => { bus.emit("shutdown"); });
  app.addHook("onClose", async () => {
    clearInterval(timer);
    clearInterval(sync);
    clearInterval(report);
    clearTimeout(broadcast);
    db.close();
  });
  return { snapshot, db, states, sync: show.sync };
}
