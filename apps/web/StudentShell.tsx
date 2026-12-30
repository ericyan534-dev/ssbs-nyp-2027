import type { ReactNode, MouseEventHandler } from "react";
import { FestivalHeader } from "../../packages/ui/FestivalHeader";
export const nav = [
  ["/lottery", "购票"],
  ["/live", "现场"],
  ["/account", "我的"],
];

type Props = {
  path: string; route: string; room: string; active: string;
  studentLink: (path: string) => string;
  language: ReactNode; children: ReactNode; notice?: ReactNode; onClick?: MouseEventHandler<HTMLElement>;
};
export function StudentShell({path, route, room, active, studentLink, language, children, notice, onClick}: Props) {
  const links = nav.map(([href, name]) => (
    <a
      key={href}
      href={studentLink(href)}
      aria-current={active === href ? (path === href ? "page" : "location") : undefined}
    >
      {name}
    </a>
  ));
  return (
    <div className={"house house-" + room} onClick={onClick}>
      <a className="skip" href="#content">
        跳至正文
      </a>
      <FestivalHeader home={studentLink("/")} tools={language}>
        <nav aria-label="主导航">{links}</nav>
      </FestivalHeader>
      <main
        id="content"
        key={route}
        tabIndex={-1}
        className={"wrap " + (path === "/" ? "home" : "interior")}
      >
        {children}
      </main>
      {notice}
    </div>
  );
}
