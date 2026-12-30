import test from "node:test";
import assert from "node:assert/strict";
import {fromScreen,homeView,mapFrame,moveMap,toScreen,type Point} from "../apps/web/map-camera.ts";
import {cutawayPoint,planPoint} from "../packages/game-scoring/campus.ts";

function same(a:Point,b:Point) {
  assert(Math.hypot(a.x-b.x,a.y-b.y)<1e-8);
}

test("A phone drag pans at fit, pinch follows the moving midpoint and zoom is bounded",()=>{
  for(const [width,height] of [[390,599],[557,390],[320,323]]){
    const frame=mapFrame(width,height,false);
    const start={x:-26,y:40},end={x:32,y:58};
    const drag=moveMap(frame,homeView,start,end);
    assert.equal(drag.zoom,1);
    same(fromScreen(start,frame,homeView),fromScreen(end,frame,drag));
    const pinch=moveMap(frame,drag,end,start,2.7);
    same(fromScreen(end,frame,drag),fromScreen(start,frame,pinch));
    assert.equal(moveMap(frame,pinch,start,start,50).zoom,6);
    assert.equal(moveMap(frame,pinch,start,start,.02).zoom,1);
  }
});
test("Turning and scaling the displayed model does not change the submitted location",()=>{
  const pin={x:.73,y:.35};
  for(const [width,height] of [[375,473],[740,375],[980,595]]){
    for(const turn of [true,false]){
      const frame=mapFrame(width,height,turn);
      assert.equal(frame.sideways,(width<height)!==turn);
      for(const zoom of [1,2,4.25,6]){
        const view={center:{x:.67,y:.38},zoom};
        same(fromScreen(toScreen(pin,frame,view),frame,view),pin);
        const hit=fromScreen(toScreen(cutawayPoint(pin),frame,view),frame,view);
        same(planPoint(hit),pin);
      }
    }
  }
});
