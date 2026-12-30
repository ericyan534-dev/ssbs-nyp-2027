// Source of the generated OpenAPI description and shared TypeScript definitions.
const str = { type: "string" },
  int = { type: "integer" },
  num = { type: "number" },
  bool = { type: "boolean" };
const enumeration = (...values) => ({ type: "string", enum: values });
const arr = (items) => ({ type: "array", items });
const ref = (name) => ({ $ref: "#/components/schemas/" + name });
const union = (...schemas) => ({ anyOf: schemas });
const nullable = (schema) => union(schema, { type: "null" });
const obj = (properties, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  ...(required.length ? { required } : {}),
});
const count = union(int, { type: "string", pattern: "^-?[0-9]+$" }); // int8/numeric values can be decimal strings.
const timestamp = nullable(count);
const free = { type: "object", additionalProperties: true };
const id = obj({ id: str }),
  ok = obj({ ok: bool }),
  pass = obj({ pass: str, venue: str });
const role = enumeration(
  "student",
  "guest",
  "admin",
  "operator",
  "moderator",
  "finance",
  "claims",
);
const phase = enumeration(
  "DRAFT",
  "OPEN",
  "CLOSED",
  "FROZEN",
  "DRAWN",
  "PUBLISHED",
);
const status = enumeration(
  "AWAITING_PAYMENT",
  "ENTRIES_ISSUED",
  "REVIEW_REQUIRED",
  "EXPIRED",
  "CANCELLING",
  "REFUNDED",
  "CANCELLED",
);
const tier = enumeration("TOP", "FIRST", "SECOND", "THIRD", "SPECIAL"),
  mode = enumeration("LIVE", "POST_EVENT");
const slotFields = { id: str, seq: int, title: str, tier, mode };
const account = obj({ username: str, password: str }),
  profileFields = { email: str, realName: str, className: str };
const channel = enumeration("wechat", "alipay", "sandbox", "complimentary");
const orderFields = {
  provider: channel,
  collected_fen: int,
  id: str,
  package_name: str,
  fen: int,
  entries: int,
  status,
  created: count,
};

const vote = union(int, str, arr(int), obj({ x: num, y: num }));
const scene = enumeration(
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
);
const state = enumeration(
  "DRAFT",
  "READY",
  "OPEN",
  "PAUSED",
  "LOCKED",
  "REVEALED",
  "FINISHED",
);
const cueActions = [
  "start_event",
  "end_event",
  "open",
  "pause",
  "resume",
  "lock",
  "reveal",
  "finish",
  "award",
  "end-call",
  "preview",
  "replay",
  "take",
  "slate",
  "blank",
  "clear",
  "approve",
  "reject",
  "block",
  "set-cooldown",
  "set-capacity",
  "set-muted",
  "report",
];
const roundFields = {
  scheduledAt: int,
  mode: enumeration("poll", "geo", "ai", "wrapped", "danmu"),
  title: str,
  duration: int,
  format: enumeration("single", "multiple", "ranking", "numeric", "word"),
  choices: arr(str),
  min: int,
  max: int,
  image: str,
  map: str,
  width: int,
  height: int,
  hideCount: bool,
  showLiveCounts: bool,
};
const result = obj(
  {
    counts: arr(num),
    median: nullable(num),
    words: arr(obj({ value: str, total: count })),
    answer: int,
    explanation: str,
    source: str,
    fact: str,
    x: num,
    y: num,
    points: arr(obj({ x: num, y: num }, [])),
    leaders: arr(obj({ name: str, score: num })),
  },
  [],
);
const notice = obj(
  { id: str, title: str, tier, number: str, call_until: timestamp, mode },
  ["id", "title", "tier", "number", "call_until"],
);
const message = obj(
  {
    id: str,
    value: str,
    status: enumeration(
      "PENDING",
      "APPROVED",
      "REJECTED",
      "CLEARED",
      "REPORTED",
    ),
    flag: nullable(str),
    displayedAt: timestamp,
  },
  ["id", "value"],
);
const award = obj({
  id: str,
  title: str,
  tier,
  number: str,
  callUntil: timestamp,
});
const liveFields = {
  eventActive: bool,
  audienceLocked: bool,
  danmuMuted: bool,
  schemaVersion: int,
  originId: str,
  serverTime: int,
  countdownAt: timestamp,
  nextPrize: nullable(
    obj({
      id: str,
      title: str,
      tier,
      sponsor: nullable(str),
      photo: nullable(str),
    }),
  ),
  seq: int,
  replay: timestamp,
  scene,
  round: nullable(ref("PublicRound")),
  messages: arr(ref("Message")),
  award: nullable(ref("PublicAward")),
};
const proofBase = {
  phase,
  version: int,
  chain: str,
  eligibility: str,
  duplicatePolicy: str,
  slots: arr(ref("Slot")),
  digest: str,
  total: int,
  round: int,
  roundAt: int,
};
const credential = obj({ credential: str });
const action = obj({ ok: bool, pending: bool, processing: bool }, []);
const session = obj({ username: str, role });
const asset = obj({
  url: str,
  name: str,
  source: str,
  bytes: int,
  digest: str,
});
const slotClaim = {
  id: str,
  title: str,
  tier,
  number: str,
  instructions: str,
  redeemed: timestamp,
};
const fields = (names) =>
  Object.fromEntries(names.split(" ").map((k) => [k, count]));
const journalTypes = [
  "session.opened",
  "round.edited",
  "participant.joined",
  "round.started",
  "round.result_revealed",
  "leaderboard.updated",
  "danmu.approved",
  "danmu.rejected",
  "danmu.blocked",
  "danmu.displayed",
  "stage.scene_taken",
  "system.connection_degraded",
  "system.venue_metrics",
  "round.prepared",
  "round.paused",
  "round.locked",
  "asset.saved",
  "vote.accepted",
  "danmu.submitted",
  "lottery.winner_revealed",
  "lottery.stage_call_closed",
  ...cueActions.map((s) => "stage." + s),
];
const journalEvent = obj({
  seq: int,
  id: str,
  at: int,
  actor: str,
  type: enumeration(...journalTypes),
  detail: union(str, ref("JournalDetail")),
});
const telemetry = obj({
  connectedStreams: int,
  connectionsOpened: int,
  reconnects: int,
  submissions: int,
  accepted: int,
  ackP50: nullable(num),
  ackP95: nullable(num),
  ackP99: nullable(num),
  stageFps: nullable(num),
  stageDelayP95: nullable(num),
  lastStageReport: timestamp,
  upstream: obj({
    configured: bool,
    lastAttempt: timestamp,
    lastAck: timestamp,
    failures: int,
    missingImages: int,
    cursor: int,
    pendingEvents: int,
  }),
});
const adjustment = obj({
  id: str,
  slot: str,
  kind: enumeration("inventory", "exception"),
  reason: str,
  delta: int,
  status: enumeration("PENDING", "APPROVED"),
  requested_by: str,
  approved_by: nullable(str),
  created: count,
  approved: timestamp,
});
const schemas = {
  Error: obj({ error: str, message: str }, []),
  Ok: ok,
  Account: account,
  Session: session,
  SessionRole: role,
  Profile: obj({ username: str, ...profileFields }, ["username"]),
  BuyerDetails: obj(profileFields),
  Channel: channel,
  Package: obj(
    {
      id: str,
      name: str,
      fen: int,
      entries: int,
      active: bool,
      starts_at: timestamp,
      ends_at: timestamp,
    },
    ["id", "name", "fen", "entries", "active"],
  ),
  Slot: obj(slotFields),
  Prize: obj({
    ...slotFields,
    stock: int,
    instructions: str,
    photo: nullable(str),
    value_fen: nullable(count),
    sponsor: nullable(str),
  }),
  Result: obj({
    id: str,
    title: str,
    tier,
    mode,
    number: str,
    revealed: count,
  }),
  Claim: obj(
    {
      ...slotClaim,
      claim_key: str,
      revealed: count,
      call_until: timestamp,
      mode,
    },
    [...Object.keys(slotClaim), "claim_key", "revealed", "call_until"],
  ),
  OrderSummary: obj({ ...orderFields, buyer_name: nullable(str), buyer_class: nullable(str), buyer_username: str }),
  TicketOrder: obj({ ...orderFields, paid: timestamp, first: timestamp, last: timestamp, matched_entry: nullable(int) }),
  Order: obj({
    ...orderFields,
    quantity: int,
    profile: ref("BuyerDetails"),
    buyer_username: str,
    paid: timestamp,
  }),
  Programme: obj({
    grandPrize: obj({
      stage: { type: "integer", minimum: 0, maximum: 4 },
      round: enumeration("upcoming", "earlyBird", "regular"),
      category: nullable(obj({ zh: str, en: str })),
      progressPercent: { type: "number", minimum: 0, maximum: 100 },
      band: { type: "integer", minimum: 0, maximum: 19 },
    }, ["stage", "round", "category", "progressPercent"]),
    phase,
    starts: timestamp,
    cutoff: timestamp,
    policy: nullable(arr(ref("Slot"))),
    packages: arr(ref("Package")),
    channels: arr(channel),
    complimentaryMaxEntries: nullable(int),
    sandbox: bool,
    wechatEmbedded: bool,
  }),
  VenueDrawReadiness: obj({phase: enumeration("EMPTY", "FROZEN", "DRAWN"), round: nullable(int), digest: nullable(str), verifierSha256: nullable(str), verifierMatches: bool, signedAssignment: bool, missingImages: int, doorsReady: bool}),
  Beacon: obj({ round: int, signature: str, randomness: str }),
  Draw: obj(
    {
      ...proofBase,
      entries: arr(str),
      buyerHashes: arr(str),
      buyerChecks: arr(str),
      nonce: str,
      beacon: ref("Beacon"),
      winners: arr(obj({ id: str, number: str })),
    },
    ["phase", "chain", "version", "slots"],
  ),
  Asset: asset,
  Upload: obj({
    name: str,
    source: str,
    data: { type: "string", contentEncoding: "base64" },
  }),
  Staff: obj({ id: str, username: str, role: str, sessions: count }),
  Audit: obj({ id: count, at: count, actor: str, action: str, detail: free }),
  Mail: obj({
    id: count,
    subject: str,
    attempts: int,
    due: count,
    delivered: timestamp,
    failure: nullable(str),
    stop_reason: nullable(str),
  }),
  Analytics: obj({
    metrics: arr(
      obj({
        domain: str,
        key: str,
        label: str,
        value: nullable(union(num, str)),
        unit: str,
        source: str,
      }),
    ),
    sales: obj(fields("orders buyers pending gross_fen refunds_fen net_fen income_fen")),
    packages: arr(
      obj({ package_name: str, ...fields("orders entries net_fen") }),
    ),
    sales_by_hour: arr(obj(fields("utc_hour orders gross_fen income_fen"))),
    tickets: obj(fields("issued eligible voided")),
    prizes: arr(obj({ tier, ...fields("slots revealed claimed") })),
    live: arr(obj({ type: str, ...fields("events actors") })),
    mail: obj({ ...fields("total accepted failed"), attempts: timestamp }),
  }),
  SignedPack: obj({
    version: int,
    digest: str,
    iv: str,
    tag: str,
    ciphertext: str,
    signature: str,
  }),
  RoundConfig: obj(
    {
      ...roundFields,
      x: num,
      y: num,
      answer: int,
      explanation: str,
      source: str,
      fact: str,
    },
    ["mode", "title"],
  ),
  PublicRound: obj(
    {
      ...roundFields,
      id: str,
      state,
      deadline: timestamp,
      remaining: timestamp,
      seed: str,
      count: timestamp,
      result: nullable(result),
    },
    ["id", "mode", "title", "state", "count"],
  ),
  Message: message,
  PublicAward: award,
  PublicState: obj(liveFields),
  PrivateWinner: notice,
  OperatorState: obj(
    {
      ...liveFields,
      role,
      telemetry: obj({
        ...telemetry.properties,
        projectionCache: obj({ expected: int, screens: arr(obj({
          screen: str, at: int, status: enumeration("ready","checking","incomplete","changed","stale","unavailable"), cached: int, failed: arr(obj({digest: str, name: nullable(str)}))
        })) })
      }),
      moderation: obj({
        cooldownSeconds: int,
        muted: bool,
        capacity: int,
        history: arr(obj({ ...message.properties, at: count })),
      }),
      previewCountdownAt: timestamp,
      preview: scene,
      awards: arr(obj({ id: str, title: str, revealed: bool })),
      pack: nullable(str),
      drawReady: ref("VenueDrawReadiness"),
      sessionExpires: int,
      rounds: arr(
        obj({
          id: str,
          config: ref("RoundConfig"),
          state,
          deadline: timestamp,
          remaining: timestamp,
          seed: str,
        }),
      ),
      queue: arr(message),
    },
    [
      ...Object.keys(liveFields),
      "role",
      "preview",
      "awards",
      "rounds",
      "queue",
    ],
  ),
  Cue: obj(
    {
      action: enumeration(...cueActions),
      id: str,
      scene,
      callSeconds: int,
      seconds: int,
      countdownAt: int,
      capacity: int,
      muted: bool,
    },
    ["action"],
  ),
  JournalDetail: obj(
    {
      schema_version: int,
      origin_id: str,
      session_id: str,
      role,
      failures: int,
      ...telemetry.properties,
      id: str,
      round: str,
      value: vote,
      score: num,
      distance: num,
      slot: str,
      commitment: str,
      callUntil: timestamp,
      scene,
      digest: str,
    },
    [],
  ),
  JournalEvent: journalEvent,
  WechatJSAPI: obj({
    appId: str,
    timeStamp: str,
    nonceStr: str,
    package: str,
    signType: str,
    paySign: str,
  }),
};
const paths = {};
const json = (schema) => ({ "application/json": { schema } });
const param = (name, where, schema = str, required = false) => ({
  name,
  in: where,
  required,
  schema,
});
const key = param("Idempotency-Key", "header", str, true);
const errorResponse = {
  description:
    "Validation, authentication, authorisation, state conflict, request limit, or temporary service error.",
  content: json(ref("Error")),
};
function route(method, path, summary, response, options = {}) {
  const {
    auth,
    body,
    description,
    query = [],
    headers = [],
    code = 200,
    mime = "application/json",
    inputMime = "application/json",
    params = {},
    extraContent,
  } = options;
  const parameters = [
    ...Array.from(path.matchAll(/\{([^}]+)\}/g), (m) =>
      param(m[1], "path", params[m[1]] || str, true),
    ),
    ...query,
    ...headers,
  ];
  const content = response
    ? { [mime]: { schema: response }, ...extraContent }
    : undefined;
  (paths[path] ||= {})[method] = {
    summary,
    ...(description ? { description } : {}),
    security: auth ? [{ [auth]: [] }] : [],
    ...(parameters.length ? { parameters } : {}),
    ...(body
      ? {
          requestBody: {
            required: true,
            content: { [inputMime]: { schema: body } },
          },
        }
      : {}),
    responses: {
      [code]: { description: summary, ...(content ? { content } : {}) },
      default: errorResponse,
    },
  };
}
const get = (p, s, r, o) => route("get", p, s, r, o),
  post = (p, s, r, o) => route("post", p, s, r, o);
const student = { auth: "Student" },
  staff = { auth: "Staff" },
  operator = { auth: "Operator" },
  live = { auth: "Live" },
  bridge = { auth: "Bridge" };
const userPath = "/api/v1",
  admin = "/api/v1/admin",
  edge = "/live/v1";
get("/health", "Read process health", obj({ ok: bool }, []));
get(userPath + "/entrance-status", "Check whether the connected venue has released the audience", obj({ unlocked: bool }));
get(
  userPath + "/config",
  "Discover the student, staff and venue origins",
  obj({ public: str, admin: str, venue: str, local: bool, edge: bool }, [
    "public",
    "admin",
    "venue",
    "local",
  ]),
);
get(
  userPath + "/programme",
  "Get sale conditions and active packages",
  ref("Programme"),
);
get(
  userPath + "/prizes",
  "Get published prize descriptions",
  arr(ref("Prize")),
);
get(
  userPath + "/results",
  "Search officially revealed prizes by title or exact winning entry number",
  arr(ref("Result")),
  { query: [param("q", "query", { ...str, maxLength: 100 })] },
);
get(
  userPath + "/draw/proof",
  "Get published rules, frozen commitment or final proof",
  ref("Draw"),
);
post(
  userPath + "/auth/signup",
  "Register and show the one-time recovery code",
  obj({ username: str, recovery: str }),
  { body: account },
);
for (const [base, realm] of [
  [userPath, student],
  [admin, staff],
]) {
  post(
    base + "/auth/login",
    realm === staff ? "Open a staff session with password and authenticator" : "Sign in with a username or saved real name and password",
    session,
    {
      body:
        realm === staff
          ? obj({ username: str, password: str, code: str })
          : account,
    },
  );
  post(base + "/auth/logout", "Close this session", ok, realm);
  post(
    base + "/event-pass",
    "Issue a signed, expiring event pass",
    pass,
    realm,
  );
}
post(
  userPath + "/auth/reset",
  "Rotate password, recovery key and sessions",
  obj({ recovery: str }),
  { body: obj({ username: str, password: str, code: str }) },
);
get(
  userPath + "/me/profile",
  "Read this student’s profile",
  ref("Profile"),
  student,
);
route(
  "patch",
  userPath + "/me/profile",
  "Save the buyer name, class or office, and delivery email",
  ref("BuyerDetails"),
  {
    ...student,
    body: obj(profileFields),
  },
);
get(
  userPath + "/me/tickets",
  "Search personal orders by order reference or exact issued entry number, thirty at a time",
  arr(ref("TicketOrder")),
  { ...student, query: [param("page", "query", int), param("q", "query", { ...str, maxLength: 100 })] },
);
get(
  userPath + "/me/claims",
  "Read personal, revealed prize claims",
  arr(ref("Claim")),
  student,
);
get(
  userPath + "/me/claims/{id}/qr",
  "Redirect to the short-lived private claim QR",
  null,
  { ...student, code: 302 },
);
get(userPath + "/me/events", "Stream officially revealed personal wins", str, {
  ...student,
  mime: "text/event-stream",
  description:
    "Named lottery.winner_revealed event. See PrivateWinner. Reconnect to recover current wins.",
});
const downloadOpts = {
  ...student,
  params: { kind: enumeration("csv", "pdf") },
};
get(
  userPath + "/me/download/{id}/{kind}",
  "Redirect to a short-lived, account-bound file",
  null,
  { ...downloadOpts, code: 302 },
);
get(
  userPath + "/me/file/{id}/{kind}",
  "Download exact eligible entry numbers",
  { type: "string", format: "binary" },
  {
    ...downloadOpts,
    mime: "application/pdf",
    params: { kind: enumeration("csv", "pdf", "claim") },
    extraContent: {
      "text/csv": { schema: str },
      "image/png": { schema: { type: "string", format: "binary" } },
    },
    query: [param("exp", "query", int, true), param("sig", "query", str, true)],
  },
);
post(
  userPath + "/orders",
  "Create or replay a paid order or issue complimentary entries immediately",
  obj({ id: str, status }),
  {
    ...student,
    headers: [key],
    body: obj({ packageId: str, quantity: int, provider: channel }),
  },
);
post(
  userPath + "/orders/{id}/pay",
  "Open the selected payment checkout",
  obj({ url: str }),
  student,
);
post(
  userPath + "/payments/wechat/jsapi",
  "Exchange the buyer’s WeChat OAuth code for JSAPI parameters",
  ref("WechatJSAPI"),
  { ...student, body: obj({ state: str, code: str }) },
);
const signedHeaders = [
  "Wechatpay-Timestamp",
  "Wechatpay-Nonce",
  "Wechatpay-Signature",
  "Wechatpay-Serial",
].map((v) => param(v, "header", str, true));
post(
  userPath + "/payments/wechat",
  "Accept a signed WeChat transaction notification",
  null,
  {
    code: 204,
    headers: signedHeaders,
    body: obj({
      id: str,
      event_type: str,
      resource: obj({
        algorithm: str,
        ciphertext: str,
        nonce: str,
        associated_data: str,
      }),
    }),
  },
);
post(
  userPath + "/payments/alipay",
  "Accept an RSA2-signed Alipay notification",
  str,
  {
    inputMime: "application/x-www-form-urlencoded",
    mime: "text/plain",
    body: obj({
      app_id: str,
      trade_status: str,
      out_trade_no: str,
      trade_no: str,
      total_amount: str,
      sign_type: str,
      sign: str,
    }),
  },
);
const passkey = admin + "/auth/passkey";
post(passkey+"/setup/claim","Bind a one-time first-key invitation to this browser",free,{body:free});
get(passkey+"/setup/status","Identify the account authorized for this browser’s first passkey",free);
post(passkey+"/setup/options","Check the authorized administrator password and begin first-key enrollment",free,{body:account});
post(passkey+"/setup/verify","Register the first verified platform passkey and retire the invitation",ok,{body:free});
get(passkey+"/keys","List the signed-in administrator’s passkeys",
  arr(obj({id:str,created:count,last_used:timestamp})),staff);
post(passkey+"/register/options","Start platform passkey enrollment from a recently verified administrator session",free,staff);
post(passkey+"/register/verify","Verify WebAuthn registration and save the account’s public key",ok,{...staff,body:free});
post(passkey+"/remove","Remove an administrator’s own registered passkey",ok,{...staff,body:id});
post(passkey+"/login/options","Verify the staff password and begin a passkey challenge",free,{body:account});
post(passkey+"/login/verify","Verify a user-verified passkey and open a standard staff session",session,{body:free});
get(admin + "/grant-recipients", "Find registered recipients by name or class / office",
  arr(obj({id:str,name:str,room:str,hint:str})), {...staff,query:[param("q","query",str,true)]});
get(admin + "/ticket-grants", "List recent staff-issued tickets",
  arr(obj({id:str,name:str,room:str,count:int,created:count})), staff);
post(admin + "/ticket-grants", "Issue complimentary tickets and enqueue one receipt",
  obj({id:str,count:int,first:int,last:int}), {...staff,headers:[key],body:obj({recipient:str,count:{type:"integer",minimum:1,maximum:500}})});
get(userPath + "/me/ticket-grants", "Read eligible ranges for unread grants, or the latest grant for replay",
  arr(obj({id:str,count:int,ranges:arr(arr(int))})), {...student,query:[param("latest","query",str)]});
post(userPath + "/me/ticket-grants/seen", "Acknowledge ticket notifications for this attendee",
  ok, {...student,body:obj({ids:arr(str)})});
get(admin + "/me", "Read the current staff role", session, staff);
get(
  admin + "/overview",
  "Read event and finance summary",
  obj({
    phase,
    cutoff: timestamp,
    starts: timestamp,
    ticketSalesOpen: bool,
    pendingFreeze: nullable(obj({ round: int, expires: int })),
    recentOrders: arr(ref("OrderSummary")),
    ...fields("orders revenue income_fen entries buyers mail_pending"),
  }),
  staff,
);
get(admin + "/orders", "Search the order ledger", arr(ref("OrderSummary")), {
  ...staff,
  query: [param("q", "query"), param("status", "query", status)],
});
get(
  admin + "/order/{id}/pdf",
  "Generate a protected collector sheet and log staff access",
  { type: "string", format: "binary" },
  { ...staff, mime: "application/pdf" },
);
get(
  admin + "/order/{id}",
  "Read a single audited order detail",
  ref("Order"),
  staff,
);
post(
  admin + "/orders/{id}/{action}",
  "Reconcile, expire, resend or approve refund",
  union(action, obj({ status: str }, [])),
  {
    ...staff,
    params: { action: enumeration("reconcile", "expire", "receipt", "refund") },
  },
);
get(
  admin + "/analytics",
  "Read financial, ticket, show and mail reports",
  ref("Analytics"),
  staff,
);
get(
  admin + "/health",
  "Read database and worker status",
  obj({
    database: str,
    latest_check: nullable(obj({ at: count, detail: obj({ origins: arr(obj({ host: str, path: str, ok: bool, expires: int, latency: int }, ["host","path","ok"])), backup: timestamp, issues: arr(str) }) })),
    restore_verified: nullable(obj({ at: count, detail: obj({ backup: str, seconds: int }) })),
    server_time: int,
    uptime_seconds: int,
    last_edge_event: timestamp,
    edge_sequence: timestamp,
    mail_backlog: count,
    oldest_due: timestamp,
  }),
  staff,
);
get(admin + "/audit", "Read the latest audit entries", arr(ref("Audit")), {
  ...staff,
  query: [
    param("actor", "query"),
    param("action", "query"),
    param("from", "query", int),
    param("to", "query", int),
  ],
});
get(
  admin + "/mail",
  "Read redacted mail queue status",
  arr(ref("Mail")),
  staff,
);
const mailTemplate = obj({
  kind: str,
  subject: str,
  body: str,
  revision: int,
  fields: arr(str),
});
const historyJob = obj({
  id: count,
  template_kind: nullable(str),
  subject: str,
  recipient: str,
  attempts: int,
  due: count,
  delivered: timestamp,
  stop_reason: nullable(str),
  failure: nullable(str),
  provider_request_id: nullable(str),
});
get(
  admin + "/mail/operations",
  "Read transactional templates and channel health",
  obj({
    sender: nullable(str),
    transport: enumeration("aliyun", "capture"),
    templates: arr(mailTemplate),
    ...fields("queued failed blocked"),
    last_accepted: timestamp,
  }),
  staff,
);
post(
  admin + "/mail/templates/{kind}",
  "Save a versioned transactional template",
  ok,
  { ...staff, body: obj({ subject: str, body: str, revision: int }) },
);
post(
  admin + "/mail/history",
  "Read a student notification history",
  obj({ jobs: arr(historyJob), next: nullable(str) }),
  {
    ...staff,
    body: obj({ username: str, before: nullable(str) }, ["username"]),
  },
);
post(
  admin + "/mail/suppressions",
  "Search the suppression list",
  obj({
    entries: arr(obj({ address: str, reason: str, created: count })),
    next: nullable(str),
  }),
  { ...staff, body: obj({ address: nullable(str), after: nullable(str) }, []) },
);
post(admin + "/mail/suppression", "Block or release a recipient address", ok, {
  ...staff,
  body: union(
    obj({ action: enumeration("block"), address: str, reason: str }),
    obj({ action: enumeration("release"), address: str }),
  ),
});
post(
  admin + "/mail/{id}/retry",
  "Schedule an undelivered message for another attempt",
  ok,
  staff,
);
get(
  admin + "/export/{name}",
  "Export ledger CSV or a signed audit payload",
  obj({ payload: str, signature: str }),
  {
    ...staff,
    extraContent: { "text/csv": { schema: str } },
    params: { name: enumeration("orders", "claims", "audit", "metrics", "sales") },
    query: [param("q","query"),param("status","query",status),param("actor","query"),param("action","query"),param("from","query",int),param("to","query",int),param("lang","query",enumeration("zh-CN","en"))],
  },
);
get(
  admin + "/people",
  "List protected staff accounts",
  arr(ref("Staff")),
  staff,
);
post(admin + "/people", "Create a restricted staff account", ok, {
  ...staff,
  body: obj({
    username: str,
    password: str,
    secret: str,
    role: enumeration("operator", "moderator", "finance", "claims"),
  }),
});
post(
  admin + "/people/{id}/revoke",
  "Revoke a staff account and its sessions",
  ok,
  staff,
);
get(
  admin + "/packages/history",
  "List committed price and activation changes",
  arr(
    obj({
      id: count,
      at: count,
      actor: str,
      detail: obj({ values: arr(union(str, int, bool)) }),
    }),
  ),
  staff,
);
get(
  admin + "/packages",
  "List active and retired ticket packages",
  arr(ref("Package")),
  staff,
);
post(admin + "/packages", "Create or edit a package", ok, {
  ...staff,
  body: obj(
    {
      id: str,
      name: str,
      fen: int,
      entries: int,
      active: bool,
      startsAt: timestamp,
      endsAt: timestamp,
    },
    ["id", "name", "fen", "entries", "active"],
  ),
});
post(admin + "/grand-prize", "Publish the next grand prize stage", obj({ stage: int }), {
  ...staff,
  body: union(
    obj({ stage: { type: "integer", enum: [1] }, categoryZh: str, categoryEn: str }),
    obj({ stage: { type: "integer", enum: [2, 3, 4] } }),
  ),
});
post(admin + "/slots", "Create or edit a draft prize slot", ok, {
  ...staff,
  body: obj(
    {
      ...slotFields,
      instructions: str,
      photo: str,
      valueFen: int,
      sponsor: str,
      stock: int,
    },
    Object.keys(slotFields),
  ),
});
post(
  admin + "/event/{action}",
  "Operate the sale, freeze, draw and prize releases",
  action,
  {
    ...staff,
    params: {
      action: enumeration(
        "open",
        "close",
        "freeze",
        "draw",
        "publish",
        "reveal",
        "end-call",
      ),
    },
    body: obj(
      {
        cutoff: int,
        starts: int,
        round: int,
        beacon: ref("Beacon"),
        slot: str,
        callSeconds: int,
      },
      [],
    ),
  },
);
get(
  admin + "/claims",
  "List released prizes for collection",
  arr(obj({ ...slotClaim, seq: int, revealed: count, available: int })),
  { ...staff, query: [param("q", "query")] },
);
get(
  admin + "/claims/adjustments",
  "Read audited adjustment requests",
  arr(adjustment),
  staff,
);
post(
  admin + "/claims/adjustments",
  "Request an inventory change or manual verified collection",
  obj({ id: str, status: str }),
  {
    ...staff,
    body: obj(
      {
        requestId: str,
        slot: str,
        kind: enumeration("inventory", "exception"),
        reason: str,
        delta: int,
      },
      ["requestId", "slot", "kind", "reason"],
    ),
  },
);
post(
  admin + "/claims/adjustments/{id}/approve",
  "Independently approve a fulfilment exception or inventory change",
  ok,
  staff,
);
post(
  admin + "/claims/lookup",
  "Inspect the owner and item for a scanned claim",
  obj({ ...slotClaim, realName: nullable(str), className: nullable(str) }),
  { ...staff, body: credential },
);
post(
  admin + "/claims/redeem",
  "Redeem a private credential once",
  obj({ id: str, title: str }),
  { ...staff, body: credential },
);
for (const [prefix, realm] of [
  [admin, staff],
  [edge + "/admin", operator],
]) {
  get(
    prefix + "/assets",
    "Read licensed media catalogue",
    arr(ref("Asset")),
    realm,
  );
  post(
    prefix + "/assets",
    "Store a metadata-stripped licensed image",
    ref("Asset"),
    { ...realm, body: ref("Upload") },
  );
}
get(
  "/media/{name}",
  "Read the content-addressed media image",
  { type: "string", format: "binary" },
  { mime: "image/webp" },
);
get(
  admin + "/show-pack",
  "Export signed and encrypted show pack",
  ref("SignedPack"),
  staff,
);
get(
  userPath + "/internal/show-pack",
  "Retrieve the venue-authoritative show pack",
  ref("SignedPack"),
  bridge,
);
post(
  userPath + "/internal/journal",
  "Commit a consecutive batch of venue records",
  obj({ cursor: int }),
  { ...bridge, body: obj({ events: arr(ref("JournalEvent")) }) },
);
post(
  edge + "/join",
  "Open an audience session without an account, or redeem a signed venue pass",
  obj({ role, audienceId: str }),
  { body: obj({ pass: str }, []) },
);
get(
  edge + "/media",
  "Get the public offline preload list",
  obj({ urls: arr(str), digest: str }),
);
get(
  edge + "/state",
  "Read the current projector-safe snapshot",
  ref("PublicState"),
);
get(
  edge + "/events",
  "Subscribe to the current snapshot and subsequent updates",
  str,
  {
    mime: "text/event-stream",
    description:
      "Every data frame is a PublicState with a monotonic journal sequence as SSE id. The first frame is the current full snapshot after connection or reconnection.",
  },
);
get(
  edge + "/me",
  "Read personal wins, submitted answers and moderation statuses",
  obj({
    role,
    wins: arr(obj({ ...notice.properties, instructions: str })),
    vote: nullable(obj({ value: str, score: num, distance: num }, ["value"])),
    messages: arr(message),
  }),
  live,
);
post(
  edge + "/round/{id}/submit",
  "Submit or revise one participant response",
  obj({ status: enumeration("ACCEPTED", "PENDING"), id: str }, ["status"]),
  { ...live, headers: [key], body: obj({ value: vote }) },
);
post(edge + "/admin/session", "Exchange a signed staff pass for a private venue operator session",
  obj({role}), {body:obj({pass:str})});
post(edge + "/admin/logout", "End the private venue operator session", ok, {...operator, body:obj({})});
get(
  edge + "/admin/state",
  "Read the role-appropriate control desk",
  ref("OperatorState"),
  operator,
);
post(edge + "/admin/rounds", "Prepare a show round", id, {
  ...operator,
  body: ref("RoundConfig"),
  headers: [key],
});
post(edge + "/admin/rounds/{id}", "Edit a ready round before it opens", id, {
  ...operator,
  body: ref("RoundConfig"),
  headers: [key],
});
post(
  edge + "/displayed",
  "Record first projector display for an approved message",
  ok,
  { body: obj({ id: str }) },
);
get(edge + "/telemetry", "Discover reporting from the private projection network", obj({enabled: bool}));
post(edge + "/telemetry", "Record a sampled projector diagnostic", ok, {
  body: union(obj({ fps: num, cueDelayMs: nullable(num) }, ["fps"]), obj({
    screen: str, digest: nullable(str), cached: int, failed: arr(str), readable: bool, checking: bool
  }, ["screen","digest","cached","failed","readable"])),
});
post(edge + "/admin/cue", "Commit an operator cue or moderation decision", ok, {
  ...operator,
  body: ref("Cue"),
  headers: [key],
});
post(edge + "/admin/beacon", "Verify and apply the frozen Quicknet round at the venue",
  ref("VenueDrawReadiness"), { ...operator, body: obj({beacon: ref("Beacon")}) });
post(
  edge + "/admin/show-pack",
  "Install a signed and encrypted show pack",
  obj({ commitment: str }),
  { ...operator, body: ref("SignedPack") },
);
export const document = {
  openapi: "3.1.0",
  info: {
    title: "SSBS NYP 2027",
    version: "1.1.0",
    description:
      "Amounts in integer RMB fen. Times in Unix milliseconds unless indicated. Protected writes require same-origin credentials. Access is also enforced by role.",
  },
  paths,
  components: {
    schemas,
    securitySchemes: Object.fromEntries(
      [
        ["Student", "nyp_student"],
        ["Staff", "nyp_staff"],
        ["Live", "nyp_live"],
        ["Operator", "nyp_operator"],
      ]
        .map(([name, cookie]) => [
          name,
          { type: "apiKey", in: "cookie", name: cookie },
        ])
        .concat([["Bridge", { type: "http", scheme: "bearer" }]]),
    ),
  },
};
