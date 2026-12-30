import { useState } from "react";
import { t } from "../../packages/i18n/locale";
import {
  api,
  Button,
  Field,
  Feedback,
  requestId,
  useAction,
  useData,
} from "../../packages/ui/forms";
import { floors, type Floor, type FloorPlans } from "../../packages/game-scoring/floors";
import { levelName } from "../web/FloorPicker";
import { MapInput } from "../web/MapInput";
import { modeName } from "../web/Live";
const formats: Record<string, string> = {
  single: "单选",
  multiple: "多选",
  ranking: "排序",
  word: "词云",
  numeric: "数值",
};
export function Editor({ after, round, active, initialHunt=false, campus }: { campus?:any; initialHunt?:boolean; after: (id?:string) => void; round?: any; active: boolean }) {
  const old = round?.config || (campus ? {width:campus.width,height:campus.height,plans:campus.plans,floor:campus.floor} : {}),
    [mode, type] = useState(old.mode || (initialHunt?"geo":"poll")),
    [format, setFormat] = useState(old.format || "single"),
    [plans, setPlans] = useState<FloorPlans>(old.plans || (old.map ? {"1F": old.map} : {})),
    [floor, selectFloor] = useState<Floor>(old.floor || "1F"),
    [pin, place] = useState<any>(old.x == null ? null : { x: old.x, y: old.y }),
    assets = useData(active ? "/live/v1/admin/assets" : ""),
    a = useAction();
  return (
    <form
      className="desk-form"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget,
          b: any = Object.fromEntries(new FormData(form));
        a.run(async () => {
          if (mode === "geo" && !pin) throw Error("请在地图上设置正确位置。");
          const result=await api(
            "/live/v1/admin/rounds" +
              (round ? "/" + encodeURIComponent(round.id) : ""),
            {
              ...b,
              mode,
              format,
              scheduledAt: b.scheduledAt
                ? Date.parse(b.scheduledAt)
                : undefined,
              showLiveCounts: b.showLiveCounts === "on",
              hideCount: b.hideCount === "on",
              duration: +b.duration,
              min: b.min ? +b.min : undefined,
              max: b.max ? +b.max : undefined,
              choices: b.choices
                ?.split("\n")
                .map((v: string) => v.trim())
                .filter(Boolean),
              answer: +b.answer,
              width: +b.width,
              height: +b.height,
              ...(mode === "geo" ? {plans, floor, ...pin} : {}),
              ...(mode==="geo" && old.views && b.image===old.image && JSON.stringify(plans)===JSON.stringify(old.plans)
                ? {panorama:old.panorama, heading:old.heading, views:old.views, maxDistance:old.maxDistance} : {}),
            },
            "POST",
            requestId(),
          );
          if (!round) {
            form.reset();
            place(null);
            setPlans({});
            selectFloor("1F");
            type("poll");
            setFormat("single");
          }
          after(result.id);
          a.setNote(round ? "已保存节目修改。" : "已加入待播节目单。");
        });
      }}
    >
      <fieldset>
        {!initialHunt && <label>
          节目类型
          <select
            value={mode}
            onChange={(e) => {
              type(e.target.value);
              setFormat("single");
            }}
          >
            {Object.entries(modeName).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>}
        <Field
          label="作答时长（秒）"
          name="duration"
          type="number"
          min={5}
          max={3600}
          defaultValue={old.duration || 60}
          required
        />
        {!initialHunt && <Field
          label="计划开始（本机时间，选填）"
          type="datetime-local"
          name="scheduledAt"
          defaultValue={
            old.scheduledAt
              ? new Date(
                  old.scheduledAt -
                    new Date(old.scheduledAt).getTimezoneOffset() * 60000,
                )
                  .toISOString()
                  .slice(0, 16)
              : ""
          }
        />}
        <label className="full">
          节目题目
          <textarea
            name="title"
            defaultValue={old.title || (initialHunt?t("这是哪里？"):undefined)}
            maxLength={240}
            required
          />
        </label>
        {["poll", "wrapped"].includes(mode) && (
          <>
            <label>
              题型
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value)}
              >
                {Object.entries(formats).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            {!["word", "numeric"].includes(format) && (
              <label className="full">
                选项（每行一个）
                <textarea
                  name="choices"
                  defaultValue={old.choices?.join("\n")}
                  required
                />
              </label>
            )}
            {format === "numeric" && (
              <>
                <Field
                  label="最小值"
                  name="min"
                  type="number"
                  defaultValue={old.min ?? 0}
                />
                <Field
                  label="最大值"
                  name="max"
                  type="number"
                  defaultValue={old.max ?? 100}
                />
              </>
            )}
            {format === "multiple" && (
              <Field
                label="最多可选（留空可选全部）"
                name="max"
                type="number"
                min={1}
                max={20}
                defaultValue={old.max}
              />
            )}
          </>
        )}
        {mode !== "danmu" && (
          <label>
            节目图片{mode !== "geo" ? "（选填）" : ""}
            <select
              name="image"
              required={mode === "geo"}
              defaultValue={old.image || ""}
            >
              <option value="">选择预载素材</option>
              {(assets.data || []).map((x: any) => (
                <option key={x.url} value={x.url}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {mode === "geo" && (
          <>
            <div className="full plan-setup">
              {initialHunt && <p className="media-links"><a href="/control#media" target="_blank" rel="noreferrer">添加题图与平面图 ↗</a> <button type="button" onClick={assets.refresh}>刷新素材</button></p>}
              {!initialHunt&&<><h3>楼层平面图</h3>
              <p>未设置的楼层将无法选择。选择正确楼层后，在图上标记答案。</p></>}
              {initialHunt && floors.some(f=>!(f in plans)) && <label>添加楼层<select value="" onChange={e=>{setPlans({...plans,[e.target.value]:""})}}>
                <option value="" disabled>选择楼层</option>
                {floors.filter(f=>!(f in plans)).map(f=><option key={f} value={f}>{levelName(f)}</option>)}
              </select></label>}
              <div className="plan-fields">{floors.filter(f=>!initialHunt || f in plans).map(f => <label key={f}>{levelName(f)}
                <select value={plans[f] || ""} onChange={e => {
                  const next = {...plans, [f]:e.target.value};
                  setPlans(next);
                  if (floor === f || !plans[floor]) {selectFloor(e.target.value?f:(floors.find(x=>next[x])||f)); place(null);}
                }}>
                  <option value="">尚无平面图</option>
                  {(assets.data || []).map((x:any)=><option key={x.url} value={x.url}>{x.name}</option>)}
                </select>
              </label>)}</div>
              {(!initialHunt || Object.values(plans).filter(Boolean).length>1) && <label>正确楼层<select required value={plans[floor] ? floor : ""} onChange={e=>{selectFloor(e.target.value as Floor); place(null);}}>
                <option value="" disabled>选择楼层</option>
                {floors.filter(f=>plans[f]).map(f=><option key={f} value={f}>{levelName(f)}</option>)}
              </select></label>}
            </div>
            <div className="plan-scale full"><Field
              label="地图宽度（米）"
              name="width"
              defaultValue={old.width}
              type="number"
              min={1}
              required
            />
            <Field
              label="地图高度（米）"
              name="height"
              defaultValue={old.height}
              type="number"
              min={1}
              required
            />
            </div>
            {plans[floor] && (
              <div className="full">
                <h3>校准正确位置</h3>
                <MapInput key={floor} src={plans[floor]} value={pin} onChange={place} />
                {pin && !initialHunt && (
                  <p>
                    横坐标 {pin.x.toFixed(4)} · 纵坐标 {pin.y.toFixed(4)}
                  </p>
                )}
              </div>
            )}
          </>
        )}
        {mode === "ai" && (
          <>
            <label>
              正确答案
              <select name="answer" defaultValue={old.answer ?? 0}>
                <option value="0">人类</option>
                <option value="1">AI</option>
              </select>
            </label>
            <Field
              label="揭晓说明"
              name="explanation"
              defaultValue={old.explanation}
              required
            />
          </>
        )}
        {mode === "wrapped" && (
          <Field
            label="历史调查结果"
            name="fact"
            defaultValue={old.fact}
            required
          />
        )}
        {["ai", "wrapped"].includes(mode) && (
          <Field
            label="资料来源和授权"
            name="source"
            defaultValue={old.source}
            required
          />
        )}
        {mode === "poll" && format === "single" && <label>双选项投影图表
          <select name="chart" defaultValue={old.chart || "ring"}>
            <option value="ring">环形图</option><option value="columns">柱状图</option><option value="dots">点阵图</option>
          </select>
        </label>}
        {mode === "poll" && (
          <label className="check">
            <input
              type="checkbox"
              name="showLiveCounts" onChange={e=>{if(e.target.checked) e.target.form!.hideCount.checked=false;}}
              defaultChecked={old.showLiveCounts ?? !old.hideCount}
            />
            作答时公开统计
          </label>
        )}
        {!initialHunt && <label className="check">
          <input
            type="checkbox"
            name="hideCount" onChange={e=>{if(e.target.checked && e.target.form!.showLiveCounts) e.target.form!.showLiveCounts.checked=false;}}
            defaultChecked={old.hideCount}
          />
          揭晓前隐藏人数
        </label>}
        <Button disabled={a.busy}>
          {initialHunt ? "保存地图" : round ? "保存节目修改" : "加入节目单"}
        </Button>
      </fieldset>
      <Feedback a={a} />
    </form>
  );
}
