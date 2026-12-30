import { createServer } from "node:net";
import { randomUUID, randomBytes } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { createApp } from "../apps/api/app.ts";
import { database } from "../apps/api/db.ts";
import { passwordHash, totp } from "../apps/api/auth.ts";
import { processMail } from "../apps/worker/mail.ts";
import sharp from "sharp";
import { chromium, type Browser, type BrowserContext } from "playwright";

async function availablePort() {
  if (process.env.DEMO_PORT) return Number(process.env.DEMO_PORT);
  for (let candidate = 3727; candidate < 3827; candidate++) {
    const probe = createServer();
    const free = await new Promise<boolean>((done, reject) => {
      probe.once("error", (error: NodeJS.ErrnoException) =>
        error.code === "EADDRINUSE" ? done(false) : reject(error),
      );
      probe.listen(candidate, "127.0.0.1", () => probe.close(() => done(true)));
    });
    if (free) return candidate;
  }
  throw Error("Set DEMO_PORT to a free local port.");
}
const port = await availablePort(),
  origin = "http://127.0.0.1:" + port,
  dir = port === 3727 ? ".data/demo" : ".data/demo-" + port;
await mkdir(dir, { recursive: true, mode: 0o700 });
const db = await database(),
  { app } = await createApp({
    db,
    env: { PUBLIC_ORIGIN: origin, MEDIA_DIR: dir + "/media" },
    venueFile: ":memory:",
  });
const password = randomBytes(14).toString("hex"),
  secret = [...randomBytes(32)]
    .map((n) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[n % 32])
    .join("");
const cookie = (response: any) => response.headers["set-cookie"].split(";")[0];
async function post(
  url: string,
  payload: any,
  session = "",
  method: "POST" | "PATCH" = "POST",
) {
  const res = await app.inject({
    method,
    url,
    payload,
    headers: { cookie: session, "idempotency-key": randomUUID() },
  });
  if (res.statusCode !== 200) throw Error(url + " " + res.body);
  return res;
}
// Leave the timed demo poll ready until the first visit to the student live page.
const review = process.argv.includes("--review");
const reviewKey = review ? randomBytes(24).toString("hex") : "";
let reviewCookies: ((surface: string) => Promise<string[]>) | undefined;
if (review) {
  // This route exists only in the disposable loopback review process.
  app.get("/review/:key/:surface", async (req, reply) => {
    const { key, surface } = req.params as {key: string; surface: string};
    const routes: Record<string, string> = {student: "/", staff: "/admin", operator: "/control", projector: "/stage"};
    if (req.headers.host !== new URL(origin).host || key !== reviewKey || !Object.hasOwn(routes, surface))
      return reply.code(404).send();
    if (!reviewCookies) return reply.code(503).send({error: "Preview is starting"});
    const cookies = await reviewCookies(surface);
    return reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer")
      .header("Set-Cookie", cookies.map(value => value + "; HttpOnly; Path=/; SameSite=Strict"))
      .redirect(routes[surface] + "?lang=en");
  });
}
const onDemand = process.argv.includes("--on-demand") && !review;
let firstRound: string | undefined;
app.addHook("onRequest", async (req) => {
  if (
    !onDemand ||
    !firstRound ||
    req.method !== "GET" ||
    req.url.split("?")[0] !== "/live"
  )
    return;
  const id = firstRound;
  firstRound = undefined;
  const state = (await app.inject("/live/v1/state")).json();
  if (!state.round) {
    try {
      await refreshDemoSessions();
      await post("/live/v1/admin/cue", { action: "open", id }, operator);
    } catch (error) {
      firstRound = id;
      throw error;
    }
  }
});
await app.listen({ port, host: "127.0.0.1" });
await db.query(
  "INSERT INTO people(id,username,realm,role,password_hash,totp) VALUES($1,'demo_staff','staff','admin',$2,$3)",
  [randomUUID(), await passwordHash(password), secret],
);
let lastDemoStep = -1;
async function loginStaff() {
  // The local review can be reopened immediately after a sign-out. Observe the
  // authenticator's normal adjacent-window allowance and never replay a code.
  const step = Math.max(Math.floor(Date.now() / 30000), lastDemoStep + 1);
  const wait = (step - 1) * 30000 - Date.now();
  if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait + 10));
  lastDemoStep = step;
  return cookie(
    await post("/api/v1/admin/auth/login", {
      username: "demo_staff",
      password,
      code: totp(secret, step),
    }),
  );
}
let staff = await loginStaff();
for (const [i, id, title, tier, mode] of [
  [1, "top", "新年音乐会双人票 / Concert tickets for two", "TOP", "LIVE"],
  [2, "special", "晚会纪念徽章 / Enamel theatre pin", "SPECIAL", "POST_EVENT"],
]) {
  const illustration = await readFile(
    id === "top" ? "public/programme/box.webp" : "test-fixtures/gala-pin.webp",
  );
  const photo = (
    await post(
      "/api/v1/admin/assets",
      {
        name: title,
        source: "原创演示奖品插图",
        data: illustration.toString("base64"),
      },
      staff,
    )
  ).json().url;
  await post(
    "/api/v1/admin/slots",
    {
      id,
      seq: i,
      title,
      tier,
      mode,
      photo,
      instructions: "学生会服务台 / Student government desk",
    },
    staff,
  );
}
await post(
  "/api/v1/admin/event/open",
  { cutoff: Date.now() + (review ? 7 : 1) * 86400000 },
  staff,
);
if (process.argv.includes("--prize-preview")) {
  await post("/api/v1/admin/grand-prize", { stage: 1, categoryZh: "音乐会门票", categoryEn: "Concert tickets" }, staff);
  await post("/api/v1/admin/grand-prize", { stage: 2 }, staff);
}
let student = cookie(
    await post("/api/v1/auth/signup", { username: "demo_student", password }),
  );
const email = "demo@example.test";
await post(
  "/api/v1/me/profile",
  { email, realName: review ? "Iris Lin" : "演示同学", className: "G10" },
  student,
  "PATCH",
);
const order = (
  await post(
    "/api/v1/orders",
    { packageId: "520", quantity: 1, provider: "sandbox" },
    student,
  )
).json();
await post("/api/v1/orders/" + order.id + "/pay", {}, student);
if (review) {
  for (const [username, realName, className, packageId, quantity] of [
    ["kai_chen", "Kai Chen", "Music Office", "five", 2],
    ["mina_wu", "Mina Wu", "G11", "mid", 1],
    ["alex_zhou", "Alex Zhou", "G12", "one", 2],
    ["theo_lu", "Theo Lu", "G10", "five", 1],
  ] as const) {
    const buyer = cookie(await post("/api/v1/auth/signup", {username, password}));
    await post("/api/v1/me/profile", {realName, className, email: username + "@example.test"}, buyer, "PATCH");
    const purchase = await post("/api/v1/orders", {packageId, quantity, provider: "sandbox"}, buyer);
    await post("/api/v1/orders/" + purchase.json().id + "/pay", {}, buyer);
  }
}
async function venueOperator(staffSession: string) {
  const { pass } = (
    await post("/api/v1/admin/event-pass", {}, staffSession)
  ).json();
  return cookie(await post("/live/v1/join", { pass }));
}
let operator = await venueOperator(staff);
let refreshed = Date.now(),
  signin: Promise<void> | undefined;
let demoWindow: Browser | undefined, context: BrowserContext | undefined;
function browserCookie(c: string) {
  const split = c.indexOf("=");
  return {
    name: c.slice(0, split),
    value: c.slice(split + 1),
    url: origin,
    httpOnly: true,
  };
}
// The guided loopback preview signs its own disposable accounts in via the normal MFA flow.
async function refreshDemoSessions(force = false) {
  if (!force && Date.now() - refreshed < 20 * 60000) return;
  if (!signin)
    signin = (async () => {
      const previous = [staff, operator],
        nextStaff = await loginStaff(),
        nextOperator = await venueOperator(nextStaff);
      staff = nextStaff;
      operator = nextOperator;
      refreshed = Date.now();
      if (!context || !demoWindow?.isConnected()) return;
      const existing = await context.cookies(origin);
      const replacements = [staff, operator]
        .map(browserCookie)
        .filter((_, i) =>
          existing.some((c) => c.name + "=" + c.value === previous[i]),
        );
      if (replacements.length) await context.addCookies(replacements);
    })().finally(() => {
      signin = undefined;
    });
  await signin;
}
async function memberPass() {
  return cookie(await post("/live/v1/join", {
    pass: (await post("/api/v1/event-pass", {}, student)).json().pass,
  }));
}
let member = await memberPass();
const calibration = JSON.parse(
  await readFile("test-fixtures/campus-demo-calibration.json", "utf8"),
);
const floorplan = await sharp("test-fixtures/" + calibration.map)
  .png()
  .toBuffer();
async function demoAsset(name: string, data: Buffer) {
  return (
    await post(
      "/live/v1/admin/assets",
      { name, data: data.toString("base64"), source: "原创示意图，仅用于演示" },
      operator,
    )
  ).json().url;
}
const map = await demoAsset("演示园区平面图", floorplan),
  image = await demoAsset(
    "演示剧场",
    await readFile("public/programme/stage.webp"),
  );
for (const round of [
  {
    mode: "poll",
    title: review ? "What are you looking forward to? / 今晚最期待什么？" : "你最期待今晚的哪个环节？",
    choices: review ? ["Student performances / 学生演出", "ASB Originals / ASB 原创", "Annual prize draw / 年度抽奖"] : ["学生演出", "ASB 原创节目", "年度抽奖"],
    showLiveCounts: true,
  },
  {
    mode: "geo",
    title: "这座演示剧场位于图中的什么位置？",
    map,
    image,
    ...calibration.round,
  },
  {
    mode: "ai",
    title: "“夜色落在操场，最后一盏灯亮了。” 这段话来自谁？",
    answer: 1,
    explanation: "这是为演示生成的文字。",
    source: "活动网站演示题",
  },
  {
    mode: "wrapped",
    title: "演示调查中，大家最喜欢哪种节目？",
    choices: ["舞蹈", "乐队", "戏剧"],
    fact: "演示数据：乐队以 48% 居首。",
    source: "虚构演示数据",
  },
  { mode: "danmu", title: "写下你的新年愿望" },
]) {
  const result = await post(
    "/live/v1/admin/rounds",
    { ...round, duration: 3600 },
    operator,
  );
  if (round.mode === "poll" && onDemand) firstRound = result.json().id;
  if (round.mode === "poll" && !onDemand && !review)
    await post(
      "/live/v1/admin/cue",
      { action: "open", id: result.json().id },
      operator,
    );
}
await writeFile(
  dir + "/access.txt",
  [
    "Local demo accounts only",
    "Student: demo_student",
    "Staff: demo_staff",
    "Password: " + password,
    "Staff authenticator (Base32): " + secret,
    "Guests can open the Live page directly.",
    "Local email previews: " + dir + "/mail/",
  ].join("\n") + "\n",
  { mode: 0o600 },
);
let delivering = false;
const timer = setInterval(async () => {
  if (delivering) return;
  delivering = true;
  try {
    await processMail(db, { MAIL_CAPTURE_DIR: dir + "/mail" });
  } finally {
    delivering = false;
  }
}, 1000);
if (review) {
  async function valid(url: string, session: string) {
    return (await app.inject({ method: "GET", url, headers: { cookie: session } })).statusCode === 200;
  }
  reviewCookies = async (surface) => {
    if (surface === "student") {
      if (!await valid("/api/v1/me/profile", student)) {
        student = cookie(await post("/api/v1/auth/login", { username: "demo_student", password }));
      }
      if (!await valid("/live/v1/me", member)) member = await memberPass();
      return [student, member];
    }
    if (surface === "projector") return [];
    await refreshDemoSessions(!await valid("/api/v1/admin/me", staff));
    if (surface === "operator" && !await valid("/live/v1/admin/state", operator)) operator = await venueOperator(staff);
    return surface === "operator" ? [staff, operator] : [staff];
  };
  const links = Object.fromEntries(
    ["student", "staff", "operator", "projector"].map(page => [page, origin + "/review/" + reviewKey + "/" + page])
  );
  await writeFile(dir + "/review.json", JSON.stringify(links), {mode: 0o600});
  await writeFile(dir + "/review.html", `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>SSBS · Local review</title><style>
body{margin:10vh auto;padding:0 24px;max-width:40rem;background:#f4edda;color:#172923;font:18px/1.5 Georgia,serif}
h1{font-size:clamp(36px,7vw,58px);line-height:1.05}ul{list-style:none;padding:0;border-top:3px double #8d774c}
li{border-bottom:1px solid #b7ad92}a{display:block;padding:12px 2px;color:#17372f}a:focus-visible{outline:3px solid #9f3224}
</style><h1>New Year Party 2027</h1><p>Local review on this Mac. Purchases issue sample tickets and save receipts to the local outbox.</p>
<ul><li><a href="${links.student}">Student programme · open as Iris Lin</a></li><li><a href="${links.staff}">Production office · open as staff</a></li><li><a href="${links.operator}">Venue control desk</a></li><li><a href="${links.projector}">Projector</a></li></ul></html>`, {mode: 0o600});
  console.log("Open " + dir + "/review.html for the local review links.");
}
console.log("Demo ready at " + origin);
if (process.argv.includes("--open")) {
  demoWindow = await chromium.launch({
    channel: "chrome",
    headless: false,
    args: ["--start-maximized"],
  });
  const ctx = await demoWindow.newContext({ viewport: null });
  context = ctx;
  await ctx.addCookies([staff, student, operator, member].map(browserCookie));
  const home = await ctx.newPage();
  await home.goto(origin);
  for (const path of [
    "/lottery",
    "/account",
    ...(onDemand ? ["/prizes"] : ["/live"]),
    "/admin",
    "/control",
    "/stage",
  ]) {
    const page = await ctx.newPage();
    await page.goto(origin + path);
  }
  await home.bringToFront();
  console.log("Opened student, staff, control and stage in Chrome.");
}
const renewal = onDemand || review
  ? setInterval(() => {
      refreshDemoSessions().catch(() =>
        console.warn("Local demo sign-in will retry."),
      );
    }, 60000)
  : undefined;
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, async () => {
    clearInterval(timer);
    clearInterval(renewal);
    await demoWindow?.close();
    await app.close();
    process.exit(0);
  });
