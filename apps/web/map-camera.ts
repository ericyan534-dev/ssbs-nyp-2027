// The image and scoring coordinates always stay in their original orientation.
// Only the viewport turns to use the longer edge of a portrait phone.
export type Point = { x:number; y:number };
export type Camera = { center:Point; zoom:number };
export type Frame = { width:number; height:number; sideways:boolean };
export const homeView:Camera={center:{x:.5,y:.5},zoom:1};
export const maxZoom=6;
export function mapFrame(width:number,height:number,rotate:boolean):Frame {
  const sideways=(height>width)!==rotate;
  const unit=Math.min((sideways?height:width)/28,(sideways?width:height)/17);
  return {width:28*unit,height:17*unit,sideways};
}
// Pixel positions are relative to the centre of the viewport.
export function toScreen(p:Point,frame:Frame,view:Camera):Point {
  const x=(p.x-view.center.x)*frame.width*view.zoom;
  const y=(p.y-view.center.y)*frame.height*view.zoom;
  return frame.sideways?{x:-y,y:x}:{x,y};
}
export function fromScreen(p:Point,frame:Frame,view:Camera):Point {
  return {
    x:view.center.x+(frame.sideways?p.y:p.x)/(frame.width*view.zoom),
    y:view.center.y+(frame.sideways?-p.x:p.y)/(frame.height*view.zoom)
  };
}
export function moveMap(frame:Frame,view:Camera,from:Point,to:Point,scale=1):Camera {
  const zoom=Math.max(1,Math.min(maxZoom,view.zoom*scale));
  const anchor=fromScreen(from,frame,view);
  const offset=fromScreen(to,frame,{center:{x:0,y:0},zoom});
  // Keep some of the building in reach even after a long drag.
  const bound=(v:number)=>Math.max(.1/zoom,Math.min(1-.1/zoom,v));
  return {zoom,center:{x:bound(anchor.x-offset.x),y:bound(anchor.y-offset.y)}};
}
