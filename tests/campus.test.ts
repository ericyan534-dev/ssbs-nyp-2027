import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { campusSize, campusFloors, cutawayPoint, planPoint } from "../packages/game-scoring/campus.ts";
import { geoScore, clueDiagonal } from "../packages/game-scoring/index.ts";
import { floorCredit } from "../packages/game-scoring/floors.ts";

const keys = JSON.parse(readFileSync(new URL("../scripts/campus/renders/targets.json",import.meta.url),"utf8"));
test("Plan and 3D pins use a single frame for all six camera positions",()=>{
  for(const floor of campusFloors){
    const p=keys[floor];
    for(const kind of ["view","plan","pano"]){
      const file=readFileSync(new URL("../scripts/campus/renders/"+kind+"-"+floor+".webp",import.meta.url));
      assert.equal(file.toString("ascii",8,12),"WEBP");
    }
    const q=cutawayPoint(p);
    assert(q.x>=0&&q.x<=1&&q.y>=0&&q.y<=1);
    assert(Math.hypot(planPoint(q).x-p.x, planPoint(q).y-p.y)<1e-12);
  }
  // Increasing world X runs slightly down to the right in the cutaway.
  assert(cutawayPoint({x:.9,y:.5}).y>.5);
});
test("Tuxun scales by the camera bounds, without a flat five-metre bonus",()=>{
  const {width,height}=campusSize;
  const diagonal=clueDiagonal(Object.values(keys),width,height);
  assert(Math.abs(diagonal-90.10007158709698)<1e-9);
  const score=(metres:number)=>geoScore(metres/width,0,0,0,width,height,diagonal).score;
  assert.equal(score(0),5000);
  assert.equal(score(diagonal/10),1839);
  assert.equal(score(diagonal),0);
  assert(score(1)<5000&&score(1)>score(5));
  assert.throws(()=>clueDiagonal([keys.B1],width,height));
  assert.equal(geoScore(0,0,0.1,0,3,4).score,2744);
});

test("Floor credit is symmetric, counts B1 next to 1F and scales before rounding",()=>{
  for (const [gap,level] of campusFloors.entries()) {
    const credit=floorCredit(level,"B1");
    assert.equal(credit,floorCredit("B1",level));
    assert.equal(geoScore(0,0,0,0,112,68,90,credit).score,[5000,1000,500,250,125,63][gap]);
    assert.equal(geoScore(9/112,0,0,0,112,68,90,credit).score,[1839,368,184,92,46,23][gap]);
    assert.equal(floorCredit(level,"Gym"),0);
  }
  assert.equal(floorCredit("Gym","Gym"),1);
});
