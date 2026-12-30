import { useSyncExternalStore } from "react";
import { getLocale, setLocale, subscribeLocale } from "./locale";
export function LanguageSwitch() {
  const english = useSyncExternalStore(subscribeLocale, getLocale, getLocale) === "en";
  return <button type="button" className="language-switch" onClick={() => setLocale(english ? "zh-CN" : "en")}
    lang={english ? "zh-CN" : "en"} aria-label={english ? "切换为中文" : "Switch to English"}>
    {english ? "中文" : <><span className="language-full">English</span><span className="language-short" aria-hidden="true">EN</span></>}
  </button>;
}
