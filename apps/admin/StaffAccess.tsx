import type { ReactNode } from "react";
import { FestivalHeader } from "../../packages/ui/FestivalHeader";
import { LanguageSwitch } from "../../packages/i18n/LanguageSwitch";
import { getLocale } from "../../packages/i18n/locale";
import "./staff-access.css";

export function StaffAccess({studentUrl,children,showStudentLink=true}:{studentUrl:string;children:ReactNode;showStudentLink?:boolean}){
  const en=getLocale()==="en";
  return <><FestivalHeader home={studentUrl} tools={<LanguageSwitch/>}><strong className="fh-section">{en?"Production office":"制作办公室"}</strong></FestivalHeader>
    <main className="staff-access">
      <div className="access-sheet"><div className="access-content">{children}</div>
        {showStudentLink&&<a className="student-return" href={studentUrl}>{en?"Back to the student site":"返回学生活动首页"}</a>}
      </div>
      <picture className="access-print" aria-hidden="true">
        <source media="(max-width: 700px)" type="image/avif" srcSet="/programme/rooms/account-phone.avif"/>
        <source type="image/avif" srcSet="/programme/rooms/account-desk.avif"/>
        <img src="/programme/rooms/account-small.webp" width="800" height="800" alt="" decoding="async"/>
      </picture>
    </main></>;
}
