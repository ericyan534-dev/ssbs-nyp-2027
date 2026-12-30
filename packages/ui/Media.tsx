import { useId, useRef, useState } from "react";
import { t } from "../i18n/locale";
import {
  api,
  useData,
  useAction,
  Field,
  Button,
  Feedback,
  Resource,
} from "./forms";
export function Media({ path }: { path: string }) {
  const r = useData(path),
    a = useAction(),
    [query, setQuery] = useState(""),
    [copied, setCopied] = useState(""),
    [manual, setManual] = useState(""),
    copyRequest = useRef(0),
    fileHint = useId();
  async function copyPath(url: string) {
    const request = ++copyRequest.current;
    setCopied("");
    setManual("");
    try {
      await navigator.clipboard.writeText(url);
      if (copyRequest.current === request) setCopied(url);
    } catch {
      if (copyRequest.current === request) setManual(url);
    }
  }
  const filter = query.trim().toLocaleLowerCase();
  const matches = (r.data || []).filter((asset: {name: string; source: string}) =>
    [asset.name, asset.source].some(value => value.toLocaleLowerCase().includes(filter)));

  return (
    <div className="desk-media">
      <details open={!r.data?.length} className="desk-disclosure">
        <summary>上传授权素材</summary>
        <form
          className="desk-form"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget,
              f = new FormData(form),
              file = f.get("file") as File;
            a.run(async () => {
              if (!file.size || file.size > 6 * 1024 * 1024)
                throw Error("请选择不超过 6 MB 的图片。");
              const data = await new Promise<string>((yes, no) => {
                const reader = new FileReader();
                reader.onload = () => yes(String(reader.result).split(",")[1]);
                reader.onerror = () => no(Error("文件读取失败，请重选。"));
                reader.readAsDataURL(file);
              });
              await api(path, {
                data,
                name: f.get("name"),
                source: f.get("source"),
              });
              form.reset();
              setQuery("");
              r.refresh();
              a.setNote("图片已压缩并存入素材库。");
            });
          }}
        >
          <fieldset disabled={a.busy}>
            <Field
              label="校园照片、地图或奖品图片"
              type="file"
              name="file"
              accept="image/jpeg,image/png,image/webp,image/svg+xml"
              aria-describedby={fileHint}
              required
            />
            <small id={fileHint}>每张图片最多 6 MB。支持 JPG、PNG、WebP 和 SVG。</small>
            <Field label="素材名称" name="name" required />
            <Field label="来源和授权" name="source" required />
            <Button>{a.busy ? "正在上传图片…" : "上传并压缩"}</Button>
          </fieldset>
        </form>
      </details>
      <Feedback a={a} />
      <Resource r={r}>
        {(items: any[]) =>
          items.length ? (
            <>
              {(items.length > 6 || query) && <label className="media-search">
                <span>查找素材</span>
                <input type="search" placeholder="名称或来源" value={query} onChange={event => setQuery(event.target.value)} />
              </label>}
              <div className="asset-grid">
              {matches.map((x: any) => (
                <article key={x.digest}>
                  <img loading="lazy" src={x.url} alt="" />
                  <div>
                    <h3 translate="no">{x.name}</h3>
                    <p translate="no">{x.source}</p>
                    <small>WebP · {Math.ceil(x.bytes / 1024)} KB</small>
                    <button
                      type="button"
                      aria-label={t("复制{asset}的路径", { asset: x.name })}
                      onClick={() => void copyPath(x.url)}
                    >
                      复制路径
                    </button>
                    {copied === x.url && <small role="status">素材路径已复制。</small>}
                    {manual === x.url && (
                      <label>
                        请复制此路径
                        <input readOnly value={x.url} autoFocus onFocus={event => event.target.select()} />
                      </label>
                    )}
                  </div>
                </article>
              ))}
              </div>
              {filter && !matches.length &&
                <div className="desk-empty" role="status">没有匹配的素材。 <button type="button" onClick={() => setQuery("")}>清除搜索</button></div>}
            </>
          ) : (
            <p className="desk-empty">
              素材库为空。上传后可预览图片、核对授权并复制路径。
            </p>
          )
        }
      </Resource>
    </div>
  );
}
