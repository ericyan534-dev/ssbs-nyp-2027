// The orthographic cameras in scripts/campus/cutaway.py look at the same
// floor origin. Only the flat plan's normalized coordinates go over the wire.
export const campusFloors = ["B1", "1F", "2F", "3F", "4F", "5F"] as const;
export const campusSize = { width: 112, height: 68 };
type Point = { x: number; y: number };
const yaw = 10 * Math.PI / 180;
const c = Math.cos(yaw), s = Math.sin(yaw);
const foreshortening = Math.cos(42 * Math.PI / 180);
const width = 120, height = width * campusSize.height / campusSize.width;

export function cutawayPoint(p: Point): Point {
  const east = (p.x - .5) * campusSize.width;
  const north = (.5 - p.y) * campusSize.height;
  return {
    x: .5 + (c * east + s * north) / width,
    y: .5 - (c * north - s * east) * foreshortening / height,
  };
}
export function planPoint(p: Point): Point {
  const across = (p.x - .5) * width;
  const up = (.5 - p.y) * height / foreshortening;
  return {
    x: .5 + (c * across - s * up) / campusSize.width,
    y: .5 - (c * up + s * across) / campusSize.height,
  };
}
