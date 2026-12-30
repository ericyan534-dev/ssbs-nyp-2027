// Tuxun, 距离计算: https://www.yuque.com/chaofun/tuxun/guide
// A set of locations uses the diagonal of its bounding rectangle. A single
// manually uploaded plan has no shared clue set, so use its own extent.
export function clueDiagonal(points: {x:number;y:number}[], width:number, height:number) {
  const xs=points.map(p=>p.x), ys=points.map(p=>p.y);
  const span=(values:number[])=>Math.max(...values)-Math.min(...values);
  const size=Math.hypot(span(xs)*width,span(ys)*height);
  if (!Number.isFinite(size) || size<=0) throw Error("Distinct clue locations required");
  return size;
}
export function geoScore(
  x: number,
  y: number,
  correctX: number,
  correctY: number,
  width: number,
  height: number,
  maxDistance = Math.hypot(width, height),
  credit = 1,
) {
  const distance = Math.hypot((x - correctX) * width, (y - correctY) * height);
  return {
    distance,
    score: Math.round(5000 * Math.exp(-10 * distance / maxDistance) * credit),
  };
}
