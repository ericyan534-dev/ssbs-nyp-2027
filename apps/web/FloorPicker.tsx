import { floors, type Floor, type FloorPlans } from "../../packages/game-scoring/floors";
import { t } from "../../packages/i18n/locale";

export const levelName = (f: Floor) => f === "Gym" ? t("体育馆") : f;
export function FloorPicker({floor, plans, choose}: {
  floor: Floor; plans: FloorPlans; choose: (f: Floor) => void;
}) {
  const available=floors.filter(f=>plans[f]);
  if(available.length<2)return null;
  return <div className="level-strip" style={{gridTemplateColumns:"repeat("+available.length+", minmax(0,1fr))"}} role="group" aria-label="选择楼层">
    {available.map(f => <button key={f} type="button" aria-pressed={f===floor}
      title={levelName(f)} onClick={() => choose(f)}>{levelName(f)}</button>)}
  </div>;
}
