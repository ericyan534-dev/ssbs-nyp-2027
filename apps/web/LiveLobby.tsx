import type { ReactNode } from "react";
import { RoomHead } from "../../packages/ui/TheatreRoom";

export function LiveLobby({ venue, title, disconnected, accountAction, feedback }: {
  venue: string; title?: string; disconnected?: boolean; accountAction: ReactNode; feedback?: ReactNode;
}) {
  return (
    <section>
      <RoomHead room="live" title="现场">
        <p>{disconnected ? "现场连接中断" : title ? <span translate="no">{title}</span> : "连接晚会现场，加入正在进行的节目。"}</p>
      </RoomHead>
      <p>所有观众都可以投票、答题和发弹幕。使用手机流量或普通 Wi-Fi 即可。</p>
      <div className="actions">
        <a className="button" href={venue + "/live"}>直接参加互动</a>
        {accountAction}
      </div>
      {feedback}
    </section>
  );
}
