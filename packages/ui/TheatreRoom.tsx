import { phoneArt, deskArt } from "./phone-art";
import { createContext, useContext, type ReactNode } from "react";

export type Room = "tickets" | "live" | "account";
export const InlineRoomPrint = createContext<{ room: string; src: string } | undefined>(undefined);
const descriptions: Record<Room, string> = {
  tickets: "翡翠色售票柜台后的玻璃壁画上，金色与朱红色的锦鲤游过水波。",
  live: "一名小号手站在朱红色拱形舞台的聚光灯下，前方是观众席。",
  account: "胡桃木休息室中，苍鹭壁画映衬着书桌、蓝色票夹和梅紫色扶手椅。",
};

export function RoomPrint({room, compact = false, portrait = false}: {room: Room; compact?: boolean; portrait?: boolean}) {
  const inline = useContext(InlineRoomPrint);
  return <div className={"room-recess recess-" + room}>
    <picture className="room-print">
      {portrait && <source media="(min-width: 761px)" srcSet={`/programme/rooms/${room}-portrait.webp`} />}
      {!compact && <source media="(max-width: 700px)" type="image/avif" srcSet={inline?.room === room ? inline.src : phoneArt[room]} />}
      {!compact && <source media="(min-width: 701px)" type="image/avif" srcSet={deskArt[room]} />}
      {!compact && <source media="(max-width: 480px)"
        srcSet={`/programme/rooms/${room}-handset.webp`} />}
      {!compact && <source media={room === "account" ? "(min-width: 1px)" : "(max-width: 700px)"}
        srcSet={"/programme/rooms/" + room + "-portrait.webp"} />}
      <source media="(max-width: 700px)" srcSet={"/programme/rooms/" + room + "-small.webp"} />
      <img src={"/programme/rooms/" + room + ".webp"} width="1500" height="600" fetchPriority="high" alt={descriptions[room]} />
    </picture>
  </div>;
}

export function RoomHead({room, title, children, compact = false, showPrint = true, personalTitle = false}: {
  room: Room; title: string; children?: ReactNode; compact?: boolean; showPrint?: boolean; personalTitle?: boolean;
}) {
  return <header className={"room-head room-" + room + (compact ? " room-compact" : "")}>
    {showPrint && <RoomPrint room={room} compact={compact} />}
    <div className="room-caption"><h1 translate={personalTitle ? "no" : undefined}>{title}</h1>{children}</div>
  </header>;
}
