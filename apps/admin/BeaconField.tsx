import { chain } from "../../packages/lottery-verifier";
import { t } from "../../packages/i18n/locale";
import { Field } from "../../packages/ui/forms";

export function BeaconField({ round, optional = false }: { round: number; optional?: boolean }) {
  return <>
    <p className="desk-note">{optional
      ? "服务会自动获取信标。无法连接时，可从另一台联网设备保存指定轮次的 JSON 文件。"
      : "在可上网的设备上保存指定轮次的 JSON 文件，再通过本地文件传给导播机。"}</p>
    <a href={`https://api.drand.sh/${chain}/public/${round}`} className="desk-link" rel="noreferrer" target="_blank">
      {t("打开 Quicknet 第 {round} 轮 ↗", { round })}
    </a>
    <Field type="file" name="beacon" accept="application/json,.json" required={!optional}
      label={optional ? "签名信标 JSON（选填）" : "签名信标 JSON"} />
  </>;
}

export async function readBeacon(file: FormDataEntryValue | null, round: number) {
  if (!(file instanceof File) || !file.name) return undefined;
  if (file.size > 64 * 1024) throw Error("信标文件超过 64 KB。");
  let value;
  try { value = JSON.parse(await file.text()); }
  catch { throw Error("请选择有效的 Quicknet JSON 文件。"); }
  if (value?.round !== round) throw Error(t("此文件必须属于已承诺的第 {round} 轮。", { round }));
  return value;
}
