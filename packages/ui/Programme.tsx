import { RoomHead } from "./TheatreRoom";
import type { ReactNode } from "react";

export type Department =
  "box" | "awards" | "live" | "identity" | "archive" | "control";
const names: Record<Department, string> = {
  box: "Box Office",
  awards: "Prize Gallery",
  live: "Live Programme",
  identity: "Members’ Desk",
  archive: "Draw Registry",
  control: "Production Desk",
};

// The line work follows the stepped proscenium and engraved brass on the programme cover.
export function Engraving({ kind }: { kind: Department }) {
  return (
    <svg
      className={"engraving engraving-" + kind}
      viewBox="0 0 340 180"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
    >
      {kind === "box" ? (
        <>
          <g transform="translate(31 19) rotate(-8 140 70)">
            <path
              className="ink-fill"
              d="M6 2h258v18a8 8 0 0 0 0 16v16a8 8 0 0 0 0 16v16a8 8 0 0 0 0 16v20H6v-20a8 8 0 0 0 0-16V68a8 8 0 0 0 0-16V36a8 8 0 0 0 0-16Z"
            />
            <path d="M18 13h233v95H18z" />
          </g>
          <g transform="translate(44 39) rotate(7 132 64)">
            <path
              className="paper-fill"
              d="M2 4h257v42a15 15 0 0 0 0 30v44H2V76a15 15 0 0 0 0-30z"
            />
            <g className="ticket-ink">
              <path
                d="M14 17h232v23m0 41v26H14V81m0-41V17M189 14v94"
                strokeDasharray="3 3"
              />
              <path d="M32 88h133M32 30h133" />
              <text x="98" y="76" textAnchor="middle" fontSize="50">
                2027
              </text>
              <g transform="translate(216 60)">
                <path d="m0-17 14 17L0 17-14 0zM0-11 8 0 0 11-8 0z" />
              </g>
            </g>
          </g>
        </>
      ) : kind === "live" || kind === "control" ? (
        <>
          {[0, 1, 2].map((i) => (
            <path
              key={i}
              opacity={0.3 + i * 0.22}
              d={
                "M" +
                (32 + i * 7) +
                " 154V64h15V43h18V29h21V16h168v13h21v14h18v21h15v90"
              }
            />
          ))}
          {Array.from({ length: 29 }, (_, i) => {
            const x = 67 + i * 7.35,
              h = 12 + Math.abs(Math.sin(i * 0.59) * Math.cos(i * 0.21)) * 57;
            return (
              <path
                key={i}
                d={`M${x} ${89 - h / 2}v${h}`}
                strokeWidth={i % 3 === 0 ? 3 : 1.3}
              />
            );
          })}
          <path d="M28 154h284m-261 7h210m-177 7h145" />
        </>
      ) : kind === "identity" ? (
        <>
          <g transform="rotate(-5 174 87)">
            <rect
              x="32"
              y="22"
              width="276"
              height="138"
              rx="4"
              className="ink-fill"
            />
            <path d="M40 44h9V31h242v13h9v95h-9v13H49v-13h-9z" />
            <path d="M65 47h82m-82 8h48m-48 76h124m-124 7h68" />
            <text x="64" y="108" className="plate-text" fontSize="45">
              SSBS
            </text>
            <g transform="translate(245 88)">
              {Array.from({ length: 15 }, (_, i) => (
                <path
                  key={i}
                  d="M0 -32l6 16-6 9-6-9z"
                  transform={"rotate(" + i * 24 + ")"}
                />
              ))}
              <circle r="12" />
              <path d="M0-8l6 8-6 8-6-8z" />
            </g>
          </g>
        </>
      ) : kind === "awards" ? (
        <>
          {[50, 55, 72].map((r) => (
            <circle
              key={r}
              cx="170"
              cy="85"
              r={r}
              opacity={r === 55 ? 0.38 : 0.75}
            />
          ))}
          {Array.from({ length: 32 }, (_, i) => (
            <path
              key={i}
              d="M170 21v6"
              transform={"rotate(" + i * 11.25 + " 170 85)"}
            />
          ))}
          <path d="M143 59h54l-4 24q-6 24-21 25v10h15v6h-34v-6h15v-10q-18-5-21-25zM143 64h-11q-3 22 17 23m48-23h11q3 22-17 23" />
          <path d="M73 78h28m-41 7h40m-27 7h28m139-14h28m-28 7h40m-40 7h28" />
        </>
      ) : (
        <>
          {Array.from({ length: 12 }, (_, i) => (
            <ellipse
              key={i}
              cx="172"
              cy="88"
              rx="91"
              ry="31"
              transform={"rotate(" + i * 15 + " 172 88)"}
              opacity=".58"
            />
          ))}
          <path className="ink-fill" d="M172 41l47 47-47 47-47-47z" />
          <path d="m172 51 37 37-37 37-37-37zM153 88l12 12 27-28" />
        </>
      )}
    </svg>
  );
}
export function ProgrammeHead({
  kind,
  title,
  children,
  art = true,
  photo,
}: {
  kind: Department;
  title: string;
  children?: ReactNode;
  art?: boolean;
  photo?: "stage" | "box";
}) {
  if (kind !== "control") {
    const room = kind === "live" ? "live" : kind === "identity" || ["/tickets", "/claims"].includes(typeof location === "undefined" ? "" : location.pathname) ? "account" : "tickets";
    return <RoomHead room={room} title={title} compact showPrint={kind === "identity"}>{children}</RoomHead>;
  }
  return (
    <header
      className={
        "programme-head dept-" +
        kind +
        (photo ? " photo-head photo-" + photo : "")
      }
    >
      {photo && (
        <img
          className="programme-photo"
          src={"/programme/" + photo + ".webp"}
          alt=""
          fetchPriority="high"
        />
      )}
      <div className="programme-heading">
        <div className="dept-sign">
          <span lang="en">{names[kind]}</span>
          <i />
        </div>
        <h1>{title}</h1>
        {children && <div className="programme-note">{children}</div>}
      </div>
      {art && !photo && <Engraving kind={kind} />}
    </header>
  );
}
export function ServiceLink({
  href,
  title,
  note,
}: {
  href: string;
  title: string;
  note: string;
}) {
  return (
    <a className="service-link" href={href}>
      <span>
        <strong>{title}</strong>
        <small>{note}</small>
      </span>
      <i aria-hidden="true">→</i>
    </a>
  );
}
