import { useEffect, useRef, useState } from "react";
import { getLocale } from "../../packages/i18n/locale";
import "./campus.css";

export function huntQuestion() {
  return getLocale()==="en"?"Where was this taken?":"照片拍摄于哪里？";
}
export function ModelCredit() {
  return <small className="model-credit">{getLocale()==="en"?"Model by ":"模型制作 "}<strong translate="no">Indie Quest LTD</strong></small>;
}

// Perspective lens looking into the 360° × 90° strip from Blender. No mesh,
// external renderer or continuous draw loop is needed on the projector.
function lens(canvas:HTMLCanvasElement, image:HTMLImageElement) {
  const gl=canvas.getContext("webgl",{alpha:false,antialias:false,depth:false});
  if(!gl) return;
  const program=gl.createProgram()!;
  function shader(type:number,code:string){
    const sh=gl!.createShader(type)!;
    gl!.shaderSource(sh,code);
    gl!.compileShader(sh);
    gl!.attachShader(program,sh);
    gl!.deleteShader(sh);
  }
  shader(gl.VERTEX_SHADER,`
    attribute vec2 position;
    varying vec2 ray;
    void main(){ ray=position; gl_Position=vec4(position,0.,1.); }
  `);
  shader(gl.FRAGMENT_SHADER,`
    precision highp float;
    varying vec2 ray;
    uniform sampler2D viewImage;
    uniform float ratio;
    uniform float heading;
    void main(){
      vec2 xy=ray*vec2(ratio,1.)*min(.91,1.42/ratio);
      float bearing=atan(xy.x,1.);
      float elevation=atan(xy.y,sqrt(1.+xy.x*xy.x));
      gl_FragColor=texture2D(viewImage,vec2(fract(heading+bearing/6.2831853),.5-elevation/1.5707963));
    }
  `);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)) {gl.deleteProgram(program);return;}
  gl.useProgram(program);
  const buf=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buf);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const attr=gl.getAttribLocation(program,"position");
  gl.enableVertexAttribArray(attr);
  gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
  const tex=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,image);
  const ratio=gl.getUniformLocation(program,"ratio");
  const heading=gl.getUniformLocation(program,"heading");
  const dispose=()=>{gl.deleteTexture(tex);gl.deleteBuffer(buf);gl.deleteProgram(program)};
  if(gl.getError()!==gl.NO_ERROR){dispose();return;}
  return {dispose,render(turn:number){
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.uniform1f(ratio,canvas.width/canvas.height);
    gl.uniform1f(heading,turn);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }};
}

export function Panorama({src,stage=false,heading=.5,onTurn,hint}:{
  src:string;stage?:boolean;heading?:number;hint?:string;onTurn?:(angle:number)=>void
}) {
  const en=getLocale()==="en";
  const box=useRef<HTMLDivElement>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const angle=useRef(heading),drag=useRef<{x:number;turn:number}|null>(null);
  const paint=useRef(()=>{});
  const [problem,error]=useState(false),[attempt,retry]=useState(0);
  const [wide,expand]=useState(false);
  const [loaded,ready]=useState(false);
  useEffect(()=>{
    const c=canvas.current!,el=box.current!,image=new Image();
    let gpu:ReturnType<typeof lens>,stopped=false;
    ready(false); error(false); c.style.visibility="hidden";
    el.style.backgroundImage="";
    function refresh(){
      if(!image.naturalWidth || !el.clientWidth || !el.clientHeight)return;
      if(gpu) gpu.render(angle.current);
      else {
        const h=Math.max(el.clientHeight,el.clientWidth/2);
        el.style.backgroundSize="auto "+h+"px";
        el.style.backgroundPosition=(el.clientWidth/2-angle.current*h*4)+"px center";
      }
    }
    function resize(){
      const density=Math.min(2,devicePixelRatio,1800/Math.max(1,el.clientWidth));
      c.width=Math.max(1,Math.round(el.clientWidth*density));
      c.height=Math.max(1,Math.round(el.clientHeight*density));
      refresh();
    }
    const observer=new ResizeObserver(resize);
    observer.observe(el);
    paint.current=refresh;
    function flat(){
      gpu?.dispose();gpu=undefined;
      c.style.visibility="hidden";
      el.style.backgroundImage='url("'+src+'")';
      refresh();
    }
    c.addEventListener("webglcontextlost",flat);
    image.onload=()=>{
      if(stopped)return;
      try {gpu=lens(c,image)}catch {gpu=undefined}
      if(!gpu)flat();
      else c.style.visibility="visible";
      resize();ready(true);
    };
    image.onerror=()=>error(true);
    image.src=src;
    return ()=>{
      stopped=true; observer.disconnect();gpu?.dispose();
      image.onload=image.onerror=null;
      c.removeEventListener("webglcontextlost",flat);
    };
  },[src,attempt]);
  useEffect(()=>{
    if(!wide)return;
    const parent=box.current!.parentElement!;
    const close=parent.querySelector("button");
    function escape(e:KeyboardEvent){
      if(e.key==="Escape")expand(false);
      if(e.key==="Tab"){
        e.preventDefault();
        if(document.activeElement===box.current) close?.focus();
        else box.current?.focus();
      }
    }
    box.current?.focus({preventScroll:true});
    window.addEventListener("keydown",escape);
    return ()=>{
      window.removeEventListener("keydown",escape);
      if(close?.isConnected)close.focus({preventScroll:true});
    };
  },[wide]);
  function turn(n:number){
    angle.current=(n%1+1)%1;
    onTurn?.(angle.current);
    paint.current();
  }
  const label=en?"Look around. Drag or use the left and right arrow keys.":"左右滑动或使用左右方向键环顾四周。";
  return <div role={wide?"dialog":undefined} aria-modal={wide||undefined} aria-label={wide?label:undefined} className={"hunt-lens"+(wide?" enlarged":"")+(stage?" on-screen":"")}>
    <div className="hunt-camera" ref={box} role={stage?"img":"group"} tabIndex={stage?undefined:0}
      aria-label={stage?(en?"Location clue":"地点线索"):label}
      onKeyDown={e=>{
        if(!stage && (e.key==="ArrowLeft"||e.key==="ArrowRight")){
          e.preventDefault();turn(angle.current+(e.key==="ArrowLeft"?-1:1)/12);
        }
      }}
      onPointerDown={e=>{
        if(stage||!e.isPrimary)return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current={x:e.clientX,turn:angle.current};
      }}
      onPointerMove={e=>{
        if(e.isPrimary && drag.current)
          turn(drag.current.turn+(drag.current.x-e.clientX)/Math.max(320,e.currentTarget.clientWidth*3));
      }}
      onLostPointerCapture={()=>drag.current=null}>
      <canvas ref={canvas} aria-hidden="true"/>
    </div>
    {problem?<button type="button" className="lens-retry" onClick={()=>retry(n=>n+1)}>{en?"Reload view":"重新加载全景"}</button>:
      !loaded?<span role="status">{en?"Loading view…":"全景加载中…"}</span>:<>
        <div className="lens-controls">
          {stage?<ModelCredit/>:<span>{hint ?? (en?"Drag to frame the clue":"左右拖动选择大屏画面")}</span>}
          {!stage&&
          <button type="button" aria-label={wide?(en?"Close large view":"退出大图"):(en?"Enlarge view":"放大查看")} onClick={()=>expand(!wide)}>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d={wide?"M4 4L16 16M4 16L16 4":"M2 8V2H8M12 2H18V8M18 12V18H12M8 18H2V12"}/>
            </svg>
          </button>}
        </div>
      </>}
  </div>;
}
