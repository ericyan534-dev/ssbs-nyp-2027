// The build supplies content-addressed URLs shared by the browser, server and offline worker.
declare const __PHONE_ART__: Record<"street" | "tickets" | "live" | "account", string>;
export const phoneArt = __PHONE_ART__;

declare const __DESK_ART__: typeof __PHONE_ART__;
export const deskArt = __DESK_ART__;
