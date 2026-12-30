import { useEffect, useRef } from "react";

export function Fireworks({order, className="box-fireworks"}:{order?:string; className?:string}) {
  const surface = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = surface.current;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    if (!canvas || reduced.matches) return;
    if (order) try {
      if (sessionStorage.getItem("nyp:celebrated") === order) return;
      sessionStorage.setItem("nyp:celebrated",order);
    } catch { /* The animation still ends on its own. */ }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const dpr = Math.min(devicePixelRatio || 1,2);
    canvas.width=width*dpr; canvas.height=height*dpr; ctx.scale(dpr,dpr);
    const bursts = [[.16,.41,0],[.81,.28,380],[.64,.14,820],[.27,.22,1230],[.87,.57,1540]];
    let frame = 0;
    let start = performance.now();
    function stop() { cancelAnimationFrame(frame); ctx!.clearRect(0,0,width,height); }
    function draw(now:number) {
      const time=now-start;
      ctx!.clearRect(0,0,width,height);
      for (const [x,y,delay] of bursts) {
        const age=(time-delay)/1400;
        if (age<0 || age>=1) continue;
        const radius=Math.min(width*.21,150)*(1-Math.pow(1-age,2.6));
        ctx!.globalAlpha=Math.pow(1-age,.85);
        ctx!.lineWidth=1.5;
        for (let i=0;i<36;i++) {
          const a=i*Math.PI/18+delay*.002, r=radius*(i%3===0 ? .66 : 1);
          const dx=Math.cos(a)*r, dy=Math.sin(a)*r;
          const cx=width*x, cy=height*y+age*age*32;
          ctx!.strokeStyle=i%3===0 ? "#f9e8a5" : i%3===1 ? "#d19b58" : "#b9dbbb";
          ctx!.beginPath(); ctx!.moveTo(cx+dx*.76,cy+dy*.76); ctx!.lineTo(cx+dx,cy+dy); ctx!.stroke();
          if (i%3===0) { ctx!.fillStyle="#fff0bd"; ctx!.fillRect(cx+dx-1,cy+dy-1,2,2); }
        }
      }
      if(time<3000) frame=requestAnimationFrame(draw); else stop();
    }
    function visible() {
      if (document.hidden) stop();
      else if (!started && !reduced.matches) { started=true; start=performance.now(); frame=requestAnimationFrame(draw); }
    }
    let started=false;
    visible();
    document.addEventListener("visibilitychange",visible);
    reduced.addEventListener?.("change",stop);
    return () => { stop(); document.removeEventListener("visibilitychange",visible); reduced.removeEventListener?.("change",stop); };
  },[order]);
  return <canvas className={className} ref={surface} aria-hidden="true"/>;
}
