export const floors = ["B1", "1F", "2F", "3F", "4F", "5F", "Gym"] as const;
export type Floor = typeof floors[number];
export type FloorPlans = Partial<Record<Floor, string>>;

// B1 and 1F are adjacent. Never base the gap on which maps are enabled.
export function floorCredit(guess: Floor, target: Floor): number {
  if (guess === target) return 1;
  if (guess === "Gym" || target === "Gym") return 0;
  const gap = Math.abs(floors.indexOf(guess) - floors.indexOf(target));
  return 0.2 / 2 ** (gap - 1);
}
