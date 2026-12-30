import { getLocale, t } from "../../packages/i18n/locale";
import { api, Button, Feedback, Field, Resource, useAction, useData } from "../../packages/ui/forms";
import { Panel } from "./Desk";

export function GrandPrizeDesk() {
  const p = useData("/api/v1/programme", 8000, true), action = useAction();
  return <Panel title="大奖阶段"><Resource r={p}>{(event: any) => {
    const { stage, category } = event.grandPrize;
    if (event.grandPrize.band !== undefined) return <p>{getLocale() === "en" ? "Confirmed ticket sales advance the prize stage automatically." : "购票确认后，大奖进度会自动更新。"} <strong>{t("第 {n} 阶段，共 4 阶段", { n: stage })}</strong></p>;
    return <form className="grand-editor" onSubmit={e => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      void action.run(async () => {
        await api("/api/v1/admin/grand-prize", { stage: stage + 1,
          categoryZh: data.get("categoryZh"), categoryEn: data.get("categoryEn") });
        p.refresh();
      });
    }}>
      <p>{category && <strong translate="no">{category[getLocale() === "en" ? "en" : "zh"]} · </strong>}
        {stage ? t("第 {n} 阶段，共 4 阶段", { n: stage }) : "早鸟轮尚未开始"}</p>
      {!stage && <><p>开始早鸟轮时，以下大奖种类将同步公布在奖品目录。</p>
        <Field name="categoryZh" label="大奖种类（中文）" required maxLength={100} />
        <Field name="categoryEn" label="大奖种类（英文）" required maxLength={140} /></>}
      {stage > 0 && stage < 3 && <p>升级后，所有访客都会看到新阶段。</p>}
      {stage === 3 && <p>下一步将解锁最终大奖并进入常规轮。</p>}
      {stage < 4 ? <Button type="submit" disabled={action.busy}>{!stage ? t("公布种类并开始早鸟轮") :
        stage === 3 ? t("解锁第 4 阶段并进入常规轮") : t("升级至第 {n} 阶段", { n: stage + 1 })}</Button>
        : <p>最终大奖已解锁，常规轮已开启。</p>}
      <Feedback a={action} />
    </form>;
  }}</Resource></Panel>;
}
