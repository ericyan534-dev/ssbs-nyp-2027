import { RoomPrint } from "../../packages/ui/TheatreRoom";
import { ProgrammeHead, ServiceLink } from "../../packages/ui/Programme";
import { useEffect, useRef, useState } from "react";
import {
  api,
  useAction,
  Feedback,
  Field,
  Button,
  useData,
  returnPath,
  LinkButton,
} from "../../packages/ui/forms";

// Attendees have no username or password: a saved real name or email signs in.
// When nothing matches, the buyer details create the account and sign it in.
export function Auth({ mode = "login", next: target, embedded = false }: { mode?: string; next?: string; embedded?: boolean }) {
  const action = useAction();
  const next = target ?? returnPath();
  const checkout = next.split("?")[0] === "/checkout";
  const [step, setStep] = useState<"identify" | "details">(mode === "signup" ? "details" : "identify");
  const [typed, setTyped] = useState("");
  const typedEmail = typed.includes("@");
  const form = step === "identify" ? (
    <form
      key="identify"
      onSubmit={(e) => {
        e.preventDefault();
        const identifier = String(new FormData(e.currentTarget).get("identifier") || "").trim();
        action.run(async () => {
          const result = await api("/api/v1/auth/login", { identifier });
          if (result.found) location.assign(next);
          else {
            setTyped(identifier);
            setStep("details");
          }
        });
      }}
    >
      <Field
        label="真实姓名或邮箱"
        name="identifier"
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        required
        maxLength={254}
        defaultValue={typed}
        aria-describedby="identify-guide"
      />
      <p className="field-guide" id="identify-guide">输入购票时登记的真实姓名或邮箱。首次购票将为你创建账号。</p>
      <Feedback a={action} />
      <Button type="submit" disabled={action.busy}>
        {action.busy ? "正在查询…" : checkout ? "继续购票" : "继续"}
      </Button>
    </form>
  ) : (
    <form
      key="details"
      className="buyer-profile"
      onSubmit={(e) => {
        e.preventDefault();
        const body = Object.fromEntries(new FormData(e.currentTarget));
        action.run(async () => {
          await api("/api/v1/auth/register", body);
          location.assign(next);
        });
      }}
    >
      <p role="status">
        {typed ? "未找到对应账号。请填写以下资料，系统将自动为你创建账号。" : "填写以下资料，系统将自动为你创建账号。"}
      </p>
      <div className="buyer-names">
        <Field label="真实姓名" name="realName" autoComplete="name" required maxLength={80}
          defaultValue={typed && !typedEmail ? typed : ""} autoFocus />
        <Field label="班级／办公室" name="className" required maxLength={60} />
      </div>
      <Field label="收票邮箱" name="email" type="email" autoComplete="email" required maxLength={254}
        defaultValue={typedEmail ? typed : ""} />
      <p className="field-guide">抽奖券和中奖通知发往此邮箱。之后可凭真实姓名或此邮箱登录，并在“我的”中修改资料。</p>
      <Feedback a={action} />
      <div className="profile-actions">
        <Button type="submit" disabled={action.busy}>
          {action.busy ? "正在创建…" : checkout ? "创建账号并继续购票" : "创建账号"}
        </Button>
        <button type="button" className="profile-cancel" disabled={action.busy}
          onClick={() => { action.setNote(""); setStep("identify"); }}>
          返回
        </button>
      </div>
    </form>
  );
  if (embedded) return <div className="entry-form">{form}</div>;
  return (
    <section className="auth-desk">
      <ProgrammeHead kind="identity" title={step === "details" ? "创建账号" : "登录"}>
        <p>
          {step === "details"
            ? "创建账号后，即可购票并查看中奖记录。"
            : checkout
              ? "登录后继续刚才选择的订单。"
              : "登录后查看抽奖号码和个人奖品。"}
        </p>
      </ProgrammeHead>
      <div className="entry-form">
        {form}
        {!checkout && (
          <nav className="underlinks" aria-label="账号帮助">
            <a href="/live">以访客身份参加现场互动</a>
          </nav>
        )}
      </div>
    </section>
  );
}

export type BuyerDetails = { realName?: string; className?: string; email?: string };
export function Profile({ profile, onSave, onCancel, editing = false, showHeading = true }: {
  profile: BuyerDetails;
  onSave: (details: BuyerDetails) => void;
  onCancel?: () => void;
  editing?: boolean;
  showHeading?: boolean;
}) {
  const a = useAction();
  return (
    <form
      className="buyer-profile"
      onSubmit={(e) => {
        e.preventDefault();
        const body = Object.fromEntries(new FormData(e.currentTarget));
        a.run(async () => {
          const details = await api("/api/v1/me/profile", body, "PATCH");
          onSave(details);
        });
      }}
    >
      {showHeading && <h2>购票资料</h2>}
      <p>抽奖券和中奖通知发往此邮箱。领奖时，工作人员会核对姓名和班级或办公室。</p>
      <div className="buyer-names">
        <Field
          label="真实姓名"
          name="realName"
          autoComplete="name"
          autoFocus={editing}
          defaultValue={profile.realName}
          maxLength={80}
          required
        />
        <Field
          label="班级／办公室"
          name="className"
          defaultValue={profile.className}
          maxLength={60}
          required
        />
      </div>
      <Field
        label="收票邮箱"
        name="email"
        type="email"
        autoComplete="email"
        defaultValue={profile.email}
        maxLength={254}
        required
      />
      <Feedback a={a} />
      <div className="profile-actions">
        <Button type="submit" disabled={a.busy}>{a.busy ? "正在保存…" : "保存资料"}</Button>
        {onCancel && <button type="button" className="profile-cancel" disabled={a.busy} onClick={onCancel}>取消修改</button>}
      </div>
    </form>
  );
}

let lastProfileWasGuest = false;
export function Account({ initialGuest = false }: { initialGuest?: boolean } = {}) {
  const r = useData("/api/v1/me/profile"),
    [edit, set] = useState(false),
    a = useAction();
  useEffect(() => { if (r.status) lastProfileWasGuest = r.status === 401; }, [r.status]);
  const guest = r.status === 401 || (!r.status && !r.error && (initialGuest || lastProfileWasGuest));
  const editButton = useRef<HTMLButtonElement>(null);
  function closeEditor() {
    set(false);
    requestAnimationFrame(() => editButton.current?.focus());
  }
  return (
    <section className={"salon-suite" + (edit ? " salon-editing" : "")}>
      <div className="salon-wall"><RoomPrint room="account" /></div>
      <div className="salon-desk">
        <header className="salon-identity">
          <h1 translate={!edit && r.data ? "no" : undefined}>{edit ? "管理购票资料" : r.data?.realName || "我的"}</h1>
          {!edit && r.data?.className && <p translate="no">{r.data.className}</p>}
        </header>
      {guest && (
        <div className="actions account-signin">
          <LinkButton href="/login?next=%2Faccount">登录或创建账号</LinkButton>
        </div>
      )}
      {r.data && !edit && <div className="member-services room-services">
        <ServiceLink
          href="/tickets"
          title="我的抽奖券"
          note="完整号码与电子凭证"
        />
        <ServiceLink
          href="/claims"
          title="我的奖品"
          note="领取安排与个人二维码"
        />
      </div>}
      {r.data ? (
        <details className="member-settings room-settings" hidden={edit}>
          <summary>账号资料</summary>
          <dl>
            <dt>购票资料</dt>
            <dd translate={r.data.email ? "no" : undefined}>
              {r.data.email || "首次结账时填写，之后将自动带入。"}
            </dd>
          </dl>
          <button ref={editButton} aria-expanded={edit} aria-controls="member-profile-editor"
            onClick={() => { a.setNote(""); set(!edit); }}>
            {edit ? "收起资料" : r.data.email ? "管理购票资料" : "填写购票资料"}
          </button>
          <Feedback a={a} />
          <div className="underlinks">
            <button
              onClick={() =>
                a.run(async () => {
                  await api("/api/v1/auth/logout", {});
                  location.assign("/");
                })
              }
            >
              退出登录
            </button>
          </div>
        </details>
      ) : !guest ? (
        <p role="status">
          {r.error || "正在读取账号…"}{" "}
          {r.error && <button onClick={r.refresh}>重试</button>}
        </p>
      ) : null}
          <div id="member-profile-editor">
            {edit && <Profile profile={r.data} editing showHeading={false} onCancel={closeEditor} onSave={() => {
              closeEditor();
              a.setNote("购票资料已保存");
              r.refresh();
            }} />}
          </div>
      </div>
    </section>
  );
}
