import { drawPagesOpen } from "../../packages/ui/event-phase";
import { PrizeRooms } from "./PrizeRooms";

import { RegularShowcase } from "./RegularAwards";

export function Home({ programme, checking = false }: { programme: any; live?: any; phonePrint?: string; checking?: boolean }) {
  return <>
    {programme?.grandPrize?.stage === 4 ? <RegularShowcase programme={programme} /> : <PrizeRooms programme={programme} checking={checking} />}
    {drawPagesOpen(programme) && !checking && <div className="underlinks"><a href="/results">开奖结果</a><a href="/verify">验证开奖</a></div>}
  </>;
}
