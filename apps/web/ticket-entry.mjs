// Listeners belong to the server-rendered controls and disappear when React takes over.
// The ordinary ticket page handles validation, prices and rendering for every package.
export function enablePrintedCounter() {
  const form = document.querySelector("form[data-printed-counter]");
  if (!form) return;
  const bundle = form.elements.namedItem("bundle");
  const qty = form.elements.namedItem("qty");
  bundle.disabled = qty.disabled = false;
  const language = new URLSearchParams(location.search).get("lang");
  const href = path => {
    const params = new URLSearchParams({ bundle: bundle.value, qty: qty.value });
    if (language) params.set("lang", language);
    return path + "?" + params;
  };
  form.addEventListener("input", () => {
    // Preserve a change made while the application bundle is loading.
    history.replaceState(history.state, "", href("/lottery"));
    const checkout = form.querySelector('a[href^="/checkout"]');
    if (checkout) checkout.href = href("/checkout");
  });
  form.addEventListener("change", () => {
    if (form.reportValidity()) location.replace(href("/lottery"));
  });
  form.addEventListener("click", event => {
    if (event.target.closest('a[href^="/checkout"]') && !form.reportValidity()) event.preventDefault();
  });
}
