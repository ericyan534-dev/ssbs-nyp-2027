import { useRef, useState } from "react";
import { getLocale, t } from "../../packages/i18n/locale";

export function MapInput({ src, value, onChange, level, readOnly=false }: any) {
  const en=getLocale()==="en";
  const [broken,fail]=useState(""),[tries,retry]=useState(0);
  const [zoom, scale] = useState(1),
    pane = useRef<HTMLDivElement>(null),
    drag = useRef<{
      x: number;
      y: number;
      left: number;
      top: number;
      moved: boolean;
    } | null>(null);
  function resize(next: number) {
    const el = pane.current;
    if (!el) return;
    const x = value?.x ?? (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth;
    const y = value?.y ?? (el.scrollTop + el.clientHeight / 2) / el.scrollHeight;
    scale(next);
    requestAnimationFrame(() => {
      el.scrollTo(x * el.scrollWidth - el.clientWidth / 2, y * el.scrollHeight - el.clientHeight / 2);
    });
  }
  function recenter() {
    scale(1);
    pane.current?.scrollTo(0, 0);
  }
  return (
    <section className="pin-map">
      <div className="map-tools">
        <span>{level && <strong>{level}</strong>}{readOnly?(en?"View only":"仅查看"):zoom>1 ? t("拖动地图") : t("点按地图放置标记")}</span>
        <button type="button" aria-label={t("缩小")} disabled={zoom===1} onClick={()=>resize(Math.max(1,Math.ceil(zoom)-1))}>−</button>
        <button type="button" aria-label={t("放大")} disabled={zoom===4} onClick={()=>resize(Math.min(4,Math.floor(zoom)+1))}>+</button>
        {zoom>1 && <button type="button" aria-label={t("地图居中")} onClick={recenter}>↺</button>}
      </div>
      {broken===src && <button type="button" onClick={()=>{fail("");retry(n=>n+1)}}>{en?"Reload map":"重新加载地图"}</button>}
      <div
        className="map-viewport"
        tabIndex={0}
        role="group"
        aria-label={readOnly?(en?"Floor map":"楼层地图"):t("点按地图放置标记。按回车键居中放置，用方向键微调。")}
        style={{touchAction:zoom===1?"pan-y":"none", maxHeight:"min(49svh, 570px)"}}
        onKeyDown={e=>{
          if(readOnly)return;
          const {key}=e;
          if(!["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Enter"," "].includes(key))return;
          e.preventDefault();
          const step=e.shiftKey ? .05 : .005;
          const clamp=(n:number)=>Math.min(1,Math.max(0,n));
          const x=clamp((value?.x??.5)+step*Number(key==="ArrowRight")-step*Number(key==="ArrowLeft"));
          const y=clamp((value?.y??.5)+step*Number(key==="ArrowDown")-step*Number(key==="ArrowUp"));
          onChange({x,y});
          const el=e.currentTarget;
          if(zoom>1)el.scrollTo(x*el.scrollWidth-el.clientWidth/2,y*el.scrollHeight-el.clientHeight/2);
        }}
        ref={pane}
        onPointerDown={(e) => {
          const p = e.currentTarget;
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            left: p.scrollLeft,
            top: p.scrollTop,
            moved: false,
          };
          p.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x,
            dy = e.clientY - d.y;
          if (Math.hypot(dx, dy) > 5) d.moved = true;
          if (d.moved && (zoom>1 || e.pointerType==="mouse")) {
            e.currentTarget.scrollLeft = d.left - dx;
            e.currentTarget.scrollTop = d.top - dy;
          }
        }}
        onLostPointerCapture={()=>drag.current=null}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (readOnly || !d || d.moved) return;
          const image = e.currentTarget.querySelector("img");
          if (!image?.complete || !image.naturalWidth) return;
          const rect = image.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          onChange({
            x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
            y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
          });
        }}
      >
        <div className="campus" style={{ width: zoom * 100 + "%" }}>
          <img key={src+tries} alt="校园地图" src={src} draggable={false} onError={()=>{fail(src);recenter()}}/>
          {value && (
            <b style={{ left: value.x * 100 + "%", top: value.y * 100 + "%" }}>
              ◎
            </b>
          )}
        </div>
      </div>
      {value && <span className="sr-only" role="status">{t("标记位置 {x}% × {y}%",{x:Math.round(value.x*1000)/10,y:Math.round(value.y*1000)/10})}</span>}
    </section>
  );
}
