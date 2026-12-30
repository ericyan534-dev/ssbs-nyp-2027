import { t } from "../../packages/i18n/locale";
import { useEffect, useRef, useState } from "react";
import { ClaimScanner } from "./ClaimScanner";
import {
  api,
  Button,
  Field,
  Feedback,
  useData,
  useAction,
  Resource,
  date,
  yuan,
  requestId,
} from "../../packages/ui/forms";
import {
  Panel,
  Flag,
  Rows,
  Table,
  EmptyLine,
  Icon,
  Crest,
  useStaffCommand,
  word,
} from "./Desk";
export { Draw } from "./DrawDesk";

function localTime(n: any) {
  if (!n) return "";
  const d = new Date(Number(n));
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
const releasePackageNames: Record<string, string> = {
  one: "单张入场券", five: "五连抽", mid: "新年组合", "520": "新年 520", "888": "星河 888", "1314": "典藏 1314",
};
function packageDisplayName(id: string, value: string) {
  return releasePackageNames[id] === value ? t(value) : value;
}
function PrizeImage({ original }: { original: string }) {
  const library = useData("/api/v1/admin/assets");
  const [choice, choose] = useState(original);
  const assets: { url: string; name: string }[] = library.data || [];
  return <div className="prize-image-field">
    <label className="field"><span>奖品图片</span>
      <select value={choice} name={choice === "manual" ? undefined : "photo"} onChange={e => choose(e.target.value)}>
        <option value="">无图片</option>
        {original && !assets.some(item => item.url === original) && <option value={original}>当前图片</option>}
        {assets.map(item => <option key={item.url} value={item.url} translate="no">{item.name}</option>)}
        <option value="manual">粘贴素材路径…</option>
      </select>
    </label>
    {choice === "manual" && <Field name="photo" label="奖品图片路径" placeholder="/media/…" required
      autoComplete="off" spellCheck={false} pattern="/media/[a-f0-9]{64}\.webp" />}
    {choice && choice !== "manual" && <img alt="" src={choice} width={96} height={64} />}
    {library.error && <span className="desk-note" role="status">{library.error} <button type="button" onClick={library.refresh}>重试</button></span>}
  </div>;
}
function PrizeRelease({ item }: { item: any }) {
  const [tier, setTier] = useState(item.tier || "SPECIAL");
  const [mode, setMode] = useState(item.mode || "LIVE");
  return <>
    <label>奖项类别<select name="tier" value={tier} onChange={e => {
      setTier(e.target.value);
      if (e.target.value !== "SPECIAL") setMode("LIVE");
    }}>
      {["TOP", "FIRST", "SECOND", "THIRD", "SPECIAL"].map(k => <option value={k} key={k}>{word(k)}</option>)}
    </select></label>
    <label>公布方式<select name="mode" value={mode} onChange={e => setMode(e.target.value)}>
      <option value="LIVE">{word("LIVE")}</option>
      {tier === "SPECIAL" && <option value="POST_EVENT">{word("POST_EVENT")}</option>}
    </select></label>
  </>;
}
export function Catalogue({ type }: { type: "slots" | "packages" }) {
  const prize = type === "slots",
    list = useData(prize ? "/api/v1/prizes" : "/api/v1/admin/packages"),
    event = useData("/api/v1/admin/overview"),
    [edit, set] = useState<any>(null),
    [revision, revise] = useState(0),
    [savedId, setSavedId] = useState(""),
    editor = useRef<HTMLFormElement>(null),
    trigger = useRef<HTMLButtonElement | null>(null),
    submittedId = useRef(""),
    op = useStaffCommand(() => {
      setSavedId(submittedId.current);
      list.refresh();
      revise((v) => v + 1);
    }),
    locked = prize
      ? !event.data?.prizesEditable
      : !["DRAFT", "OPEN"].includes(event.data?.phase);
  useEffect(() => { if (edit) editor.current?.focus(); }, [edit]);
  function openEditor(item: any, button: HTMLButtonElement) {
    trigger.current = button;
    setSavedId("");
    set(item);
    op.a.setNote("");
  }
  function closeEditor() {
    set(null);
    requestAnimationFrame(() => trigger.current?.focus());
  }
  return (
    <>
      <Panel
        title={prize ? "奖项顺序" : "售票方案"}
        action={
          <button disabled={locked || !list.data} onClick={event => openEditor({
            id: "", seq: prize ? list.data.reduce((n: number, row: any) => Math.max(n, Number(row.seq)), 0) + 1 : undefined,
          }, event.currentTarget)}>
            {prize ? "添加奖项" : "添加套餐"}
          </button>
        }
      >
        <Resource r={list}>
          {(data: any[]) =>
            data.length ? (
              <div className="catalog-list">
                {data.map((x) => (
                  <article key={x.id}>
                    <span className="catalog-stamp" aria-hidden="true">
                      {prize ? (
                        String(x.seq).padStart(2, "0")
                      ) : (
                        <Icon name="orders" />
                      )}
                    </span>
                    <div>
                      <strong translate="no">{prize ? x.title : packageDisplayName(x.id, x.name)}</strong>
                      <small>
                        {prize
                          ? word(x.tier) + " · " + word(x.mode)
                          : t("{count} 个号码 · {state}", {count: x.entries, state: t(x.active ? "已启用" : "已停用")})}
                      </small>
                    </div>
                    <span className="catalog-figure">
                      {prize ? x.sponsor || "" : yuan(+x.fen)}
                    </span>
                    <button className="table-action" onClick={event => openEditor(x, event.currentTarget)}>
                      {locked ? "查看" : "编辑"}
                    </button>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyLine>{prize ? "尚未设置奖项。" : "尚未设置套餐。"}</EmptyLine>
            )
          }
        </Resource>
      </Panel>
      {locked && <p className="desk-note">{prize ? "当前阶段已锁定奖项设置。" : "当前阶段已锁定套餐设置。"}</p>}
      {edit && (
        <Panel
          title={edit.id || savedId ? (prize ? "查看与编辑奖项" : "查看与编辑套餐") : (prize ? "添加奖项" : "添加套餐")}
          action={<button type="button" onClick={closeEditor}>返回列表</button>}
        >
          <form
            key={edit.id}
            tabIndex={-1} ref={editor} aria-label={prize ? "奖项设置" : "套餐管理"}
            className="desk-form"
            onSubmit={(e) => {
              e.preventDefault();
              const b: any = Object.fromEntries(new FormData(e.currentTarget));
              if (!edit.id && !savedId && list.data?.some((item: any) => item.id === String(b.id).trim())) {
                const idInput = e.currentTarget.elements.namedItem("id") as HTMLInputElement;
                idInput.setCustomValidity(t("这个编号已在使用，请换一个编号。"));
                idInput.reportValidity();
                return;
              }
              submittedId.current = b.id;
              if (prize) b.valueFen = Math.round(Number(b.valueYuan) * 100);
              else b.fen = Math.round(Number(b.priceYuan) * 100);
              delete b.priceYuan;
              delete b.valueYuan;
              for (const k of ["entries", "seq"])
                if (k in b) b[k] = Number(b[k]);
              b.active = b.active === "on";
              if (prize) b.stock = Number(b.stock);
              else
                for (const k of ["startsAt", "endsAt"])
                  b[k] = b[k] ? Date.parse(b[k]) : null;
              op.command(type, b, prize ? "奖项已保存。" : "套餐已保存。");
            }}
          >
            <fieldset disabled={locked || op.a.busy}>
              <Field
                label="唯一编号"
                name="id"
                required
                readOnly={!!edit.id || !!savedId}
                maxLength={40} autoComplete="off" spellCheck={false}
                onInput={e => e.currentTarget.setCustomValidity("")}
                defaultValue={edit.id}
              />
              {prize ? (
                <>
                  <Field
                    label="奖项名称"
                    name="title"
                    defaultValue={edit.title} maxLength={120}
                    required
                  />
                  <Field
                    label="公布顺序"
                    name="seq" max="10000"
                    type="number"
                    min="1"
                    defaultValue={edit.seq || 1}
                    required
                  />
                  <PrizeRelease item={edit} />
                  <PrizeImage original={edit.photo || ""} />
                  <Field label="估值（元）" name="valueYuan" type="number" min="0" max="1000000"
                    step="0.01" inputMode="decimal" defaultValue={edit.value_fen == null ? "" : Number(edit.value_fen) / 100} />
                  <Field
                    label="可用库存"
                    name="stock"
                    type="number"
                    min={0}
                    defaultValue={edit.stock ?? 1}
                    required
                  />
                  <Field
                    label="赞助方"
                    name="sponsor" maxLength={100}
                    defaultValue={edit.sponsor || ""}
                  />
                  <label className="full">
                    领取时间、地点及凭证
                    <textarea
                      name="instructions" maxLength={500}
                      defaultValue={edit.instructions || ""}
                    />
                  </label>
                </>
              ) : (
                <>
                  <Field
                    label="套餐名称"
                    name="name" maxLength={80}
                    defaultValue={edit.name}
                    required
                  />
                  <Field
                    label="价格（元）"
                    type="number" inputMode="decimal" step="0.01"
                    min="0.01" max="100000"
                    name="priceYuan"
                    required
                    defaultValue={edit.fen == null ? "" : Number(edit.fen) / 100}
                  />
                  <Field
                    label="号码数"
                    type="number"
                    min="1"
                    name="entries" max="10000"
                    required
                    defaultValue={edit.entries}
                  />
                  <Field
                    label="套餐启售（本机时间，选填）"
                    name="startsAt"
                    type="datetime-local"
                    defaultValue={localTime(edit.starts_at)}
                  />
                  <Field
                    label="套餐停售（本机时间，选填）"
                    name="endsAt"
                    type="datetime-local"
                    defaultValue={localTime(edit.ends_at)}
                  />
                  <label className="check">
                    <input
                      name="active"
                      type="checkbox"
                      defaultChecked={edit.active ?? true}
                    />
                    允许购买
                  </label>
                </>
              )}
              {!locked && <Button>{op.a.busy ? "正在保存…" : prize ? "保存奖项" : "保存套餐"}</Button>}
            </fieldset>
          </form>
          {op.feedback}
        </Panel>
      )}
      {!prize && <PriceHistory key={revision} />}
    </>
  );
}
function PriceHistory() {
  const r = useData("/api/v1/admin/packages/history");
  return (
    <details className="desk-disclosure">
      <summary>套餐价格与启停记录</summary>
      <Resource r={r}>
        {(logs: any[]) => (
          <Table
            items={logs}
            empty="尚无价格调整记录。"
            cols={[
              ["at", "修改时间", date],
              ["detail", "套餐", (v) => v.values?.[1] || "—"],
              [
                "fen",
                "金额",
                (_, x) => (x.detail.values ? yuan(x.detail.values[2]) : "—"),
              ],
              ["entries", "号码数", (_, x) => x.detail.values?.[3] ?? "—"],
              [
                "enabled",
                "销售状态",
                (_, x) => (x.detail.values?.[4] ? "启用" : "停用"),
              ],
              ["actor", "操作人"],
            ]}
          />
        )}
      </Resource>
    </details>
  );
}
export function Claims({ role }: { role: string }) {
  const [q, query] = useState(""),
    [term, search] = useState(""),
    r = useData("/api/v1/admin/claims?q=" + encodeURIComponent(q), 10000),
    a = useAction(),
    [token, set] = useState(""),
    [found, show] = useState<any>(null),
    credentialForm = useRef<HTMLFormElement>(null),
    claimHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (found) claimHeading.current?.focus(); }, [found]);
  function nextClaim() {
    show(null);
    set("");
    credentialForm.current?.querySelector("input")?.focus();
  }
  function lookup(value: string) {
    if (a.busy) return;
    show(null);
    const credential = value.trim();
    set(credential);
    a.run(async () => {
      if (credential.length > 128) throw Error("请使用晚会领取凭证的二维码。");
      const item = await api("/api/v1/admin/claims/lookup", { credential });
      show({ ...item, credential });
    });
  }
  return (
    <>
      <Panel title="领取凭证核验" variant="claim-check">
        <form ref={credentialForm}
          className="desk-form"
          onSubmit={(e) => {
            e.preventDefault();
            lookup(token);
          }}
        >
          <Field
            label="扫描或粘贴领取凭证"
            name="credential"
            value={token}
            onChange={(e) => {
              set(e.target.value);
              show(null);
            }}
            required
            autoComplete="off"
          />
          <Button disabled={a.busy || !token.trim()}>{a.busy ? "正在处理…" : "核验凭证"}</Button>
        </form>
        <ClaimScanner onRead={lookup} />
        {found && found.credential === token.trim() && (
          <div className="claim-inspection">
            <h3 tabIndex={-1} ref={claimHeading}>{found.title}</h3>
            <Rows
              items={[
                ["中奖号码", found.number],
                ["领取人", <span translate="no">{found.realName}</span>],
                ["班级／办公室", <span translate="no">{found.className}</span>],
                ["领取状态", found.redeemed ? t("已于 {time} 领取", { time: date(found.redeemed) }) : "待领取"],
              ]}
            />
            {found.redeemed ? <button type="button" onClick={nextClaim}>核验下一个凭证</button> : (
              <Button
                disabled={a.busy}
                onClick={() => {
                  if (confirm(t("确认奖品已交付？")))
                    a.run(async () => {
                      await api("/api/v1/admin/claims/redeem", {
                        credential: found.credential,
                      });
                      nextClaim();
                      r.refresh();
                      a.setNote("已核销并登记领取。");
                    });
                }}
              >
                确认交付并核销
              </Button>
            )}
          </div>
        )}
        <Feedback a={a} />
      </Panel>
      <Panel
        title="已公示奖项"
        action={
          role === "admin" ? (
            <a
              className="desk-link"
              href="/api/v1/admin/export/claims"
              download
            >
              导出领取清单
            </a>
          ) : null
        }
      >
        <form
          className="claim-search"
          onSubmit={(e) => {
            e.preventDefault();
            query(term.trim());
          }}
        >
          <Field
            label="查找奖项或中奖号码"
            value={term}
            onChange={(e) => search(e.target.value)}
          />
          <Button>查询领取记录</Button>
          {q && <button type="button" className="table-action" onClick={() => { search(""); query(""); }}>清除筛选</button>}
        </form>
        <Resource r={r}>
          {(list: any[]) => (
            <Table
              items={list}
              empty={q ? "没有符合条件的领取记录。" : "奖项揭晓后，在这里查看待领取和已领取记录。"}
              cols={[
                ["title", "奖项"],
                ["number", "中奖号码"],
                ["tier", "类别", word],
                ["available", "剩余库存"],
                ["redeemed", "领取状态", (v) => (v ? date(v) : "待领取")],
              ]}
            />
          )}
        </Resource>
      </Panel>
      <Adjustments role={role} after={r.refresh} />
    </>
  );
}
function Adjustments({ role, after }: { role: string; after: () => void }) {
  const list = useData("/api/v1/admin/claims/adjustments", 10000),
    awards = useData("/api/v1/admin/claims"),
    [kind, setKind] = useState("inventory"),
    [req, setReq] = useState(requestId),
    a = useAction();
  return (
    <details className="desk-disclosure">
      <summary>库存调整与例外领取</summary>
      <form
        className="desk-form"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget,
            b = Object.fromEntries(new FormData(form));
          a.run(async () => {
            await api("/api/v1/admin/claims/adjustments", {
              ...b,
              kind,
              delta: kind === "inventory" ? Number(b.delta) : undefined,
              requestId: req.replace(
                /^(.{8})(.{4})(.{4})(.{4})(.{12})$/,
                "$1-$2-$3-$4-$5",
              ),
            });
            setReq(requestId());
            form.reset();
            list.refresh();
            a.setNote("已提交，等待另一位管理员审批。");
          });
        }}
      >
        <fieldset>
          <label>
            奖项
            <select name="slot" required>
              <option value="">选择已公示奖项</option>
              {(awards.data || []).map((x: any) => (
                <option key={x.id} value={x.id}>
                  {x.title} · {x.number}
                </option>
              ))}
            </select>
          </label>
          <label>
            申请类型
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="inventory">调整库存</option>
              <option value="exception">例外领取</option>
            </select>
          </label>
          {kind === "inventory" && (
            <Field
              label="库存变化（正数增加，负数减少）"
              type="number"
              name="delta"
              min={-10000}
              max={10000}
              required
            />
          )}
          <label className="full">
            申请原因
            <textarea name="reason" maxLength={300} required />
          </label>
          <Button disabled={a.busy || !awards.data?.length}>提交审批</Button>
        </fieldset>
      </form>
      <Feedback a={a} />
      <Resource r={list}>
        {(items: any[]) => (
          <Table
            items={items}
            empty="暂时没有例外领取或库存调整记录。"
            cols={[
              ["slot", "奖项"],
              [
                "kind",
                "类型",
                (v, x) =>
                  v === "inventory" ? t("调整库存 {count}", {count: x.delta}) : "例外领取",
              ],
              ["reason", "原因"],
              ["created", "申请时间", date],
              [
                "status",
                "进度",
                (v, x) =>
                  v === "APPROVED" ? (
                    "已批准"
                  ) : role === "admin" ? (
                    <button
                      disabled={a.busy}
                      onClick={() => {
                        if (
                          confirm(t(
                            x.kind === "inventory"
                              ? "确认批准库存变更？"
                              : "确认批准并记录该奖项已领取？",
                          ))
                        )
                          a.run(async () => {
                            await api(
                              "/api/v1/admin/claims/adjustments/" +
                                x.id +
                                "/approve",
                              {},
                            );
                            list.refresh();
                            awards.refresh();
                            after();
                            a.setNote("已批准并登记。");
                          });
                      }}
                    >
                      审批申请
                    </button>
                  ) : (
                    "待审批"
                  ),
              ],
            ]}
          />
        )}
      </Resource>
    </details>
  );
}

export function People() {
  const r = useData("/api/v1/admin/people"),
    op = useStaffCommand(r.refresh);
  return (
    <>
      <Panel title="工作人员名册">
        <Resource r={r}>
          {(list: any[]) => (
            <Table
              items={list}
              cols={[
                ["username", "工作人员"],
                ["role", "角色", word],
                ["sessions", "有效会话"],
                [
                  "id",
                  "操作",
                  (id, o) =>
                    ["revoked", "admin"].includes(o.role) ? (
                      "—"
                    ) : (
                      <button
                        className="table-action"
                        disabled={op.a.busy}
                        onClick={() => {
                          if (confirm(t("撤销 {name} 的权限？", {name: o.username})))
                            op.command(
                              "people/" + id + "/revoke",
                              {},
                              "权限已撤销。",
                            );
                        }}
                      >
                        撤销权限
                      </button>
                    ),
                ],
              ]}
            />
          )}
        </Resource>
      </Panel>
      <details className="desk-disclosure">
        <summary>添加临时工作人员</summary>
        <form
          className="desk-form"
          onSubmit={(e) => {
            e.preventDefault();
            op.command(
              "people",
              Object.fromEntries(new FormData(e.currentTarget)),
              "工作人员已创建。",
            );
          }}
        >
          <fieldset>
            <Field label="用户名" name="username" required />
            <label>
              工作角色
              <select name="role">
                {["operator", "moderator", "finance", "claims"].map((k) => (
                  <option key={k} value={k}>
                    {word(k)}
                  </option>
                ))}
              </select>
            </label>
            <Field
              label="密码（至少 12 位）"
              name="password"
              type="password"
              required
              minLength={12}
              autoComplete="new-password"
            />
            <Field
              label="验证器密钥（Base32）"
              type="password"
              name="secret"
              required
              pattern="[A-Z2-7]{32,64}"
            />
            <Button disabled={op.a.busy}>创建账号</Button>
          </fieldset>
        </form>
      </details>
      {op.feedback}
    </>
  );
}
export function StageLink({ cfg, role }: any) {
  const a = useAction(),
    stage = useData("/api/v1/admin/overview");
  return (
    <div className="production-destinations">
      <section>
        <Crest type="stage" />
        <h2>现场导播台</h2>
        <p>在互联网可用时登录活动 Wi-Fi 上的导播机。本机授权有效期为 12 小时，断网后可用同一浏览器继续导播。</p>
        <Button
          disabled={a.busy}
          onClick={() =>
            a.run(async () => {
              const p = await api("/api/v1/admin/event-pass", {});
              location.assign(
                p.venue + "/control#pass=" + encodeURIComponent(p.pass),
              );
            })
          }
        >
          进入导播台
        </Button>
      </section>
      <section>
        <Crest type="overview" />
        <h2>观众投影</h2>
        <p>在舞台电脑打开，显示已播出的画面。</p>
        <a
          className="button quiet"
          href={(cfg?.venue || "") + "/stage"}
          target="_blank"
          rel="noreferrer"
        >
          打开投影
        </a>
      </section>
      {role === "admin" && ["FROZEN", "DRAWN"].includes(stage.data?.phase) && (
        <section>
          <h2>离线演出包</h2>
          <p>
            {stage.data?.phase === "FROZEN" ? "将已冻结的抽奖数据交给现场节点。导播必须导入承诺轮次的签名信标后才能揭晓。" : "导出后由现场节点负责揭晓。文件包含加密的获奖数据，交给授权导播导入。"}
          </p>
          <Button
            disabled={a.busy}
            onClick={() => {
              if (confirm(t("将揭晓权交给现场节点并下载签名演出包？")))
                a.run(async () => {
                  const pack = await api("/api/v1/admin/show-pack"),
                    link = document.createElement("a"),
                    url = URL.createObjectURL(
                      new Blob([JSON.stringify(pack)], {
                        type: "application/json",
                      }),
                    );
                  link.href = url;
                  link.download = "ssbs-2027-show-pack.json";
                  link.click();
                  setTimeout(() => URL.revokeObjectURL(url), 30000);
                  a.setNote("已导出签名演出包。");
                });
            }}
          >
            导出签名演出包
          </Button>
        </section>
      )}
      <Feedback a={a} />
    </div>
  );
}
