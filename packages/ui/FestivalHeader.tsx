import type { ReactNode } from "react";

export function FestivalHeader({ home, children, tools }: {home?: string; children?: ReactNode; tools: ReactNode}) {
  const identity = <><img src="/mark.svg" alt="" /><span>SSBS / NYP</span></>;
  return <header className="festival-head"><div className="fh-row">
    {home ? <a className="fh-brand" href={home}>{identity}</a> : <span className="fh-brand">{identity}</span>}
    {children}
    <div className="fh-tools">{tools}</div>
  </div></header>;
}
