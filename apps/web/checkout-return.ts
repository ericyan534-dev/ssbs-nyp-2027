export const returnPage = "/tickets?payment=return";
const key = "nyp_box_return";
const valid = (id: string | null | undefined) => id && /^[a-f0-9]{32}$/.test(id) ? id : "";

function shared() {
  return valid(document.cookie.split("; ").find(item => item.startsWith(key+"="))?.slice(key.length+1));
}
function tab() {
  try { return valid(sessionStorage.getItem(key)); } catch { return ""; }
}
function writeCookie(id: string) {
  document.cookie = key+"="+id+"; Path=/; SameSite=Lax; Max-Age="+(id ? 14400 : 0)+(location.protocol==="https:" ? "; Secure" : "");
}
export function openTicketDesk(id: string) {
  try { sessionStorage.setItem(key,id); } catch { /* The cookie also survives the round trip. */ }
  writeCookie(id);
  location.assign(returnPage+"&ref="+encodeURIComponent(id)+"&pay=1");
}
export function returnReference() {
  const params = new URLSearchParams(location.search);
  return valid(params.get("ref")) || valid(params.get("x_field_1")) || tab() || shared();
}
export function finishReturn(id: string) {
  if (shared() === id) writeCookie("");
  if (tab() === id) {
    try { sessionStorage.removeItem(key); } catch { /* Storage is optional. */ }
  }
}
export function resumeCheckout() {
  const url = new URL(location.href);
  if (url.pathname === "/tickets" && url.searchParams.get("payment") === "return") return;
  if (!["/", "/checkout", "/tickets", "/account", "/lottery"].includes(url.pathname)) return;
  const id = shared();
  if (id) location.replace(returnPage+"&ref="+(tab() || id));
}
