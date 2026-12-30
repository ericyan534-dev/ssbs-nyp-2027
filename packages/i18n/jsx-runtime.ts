import { Fragment, jsx as reactJsx, jsxs as reactJsxs } from "react/jsx-runtime";
import { getLocale, t } from "./locale";
export { Fragment };
export type { JSX } from "react/jsx-runtime";

function children(value: any): any {
  if (typeof value === "string") return t(value);
  return Array.isArray(value) ? value.map(children) : value;
}
export function localProps(type: any, props: any) {
  if (getLocale() !== "en" || !props || props.translate === "no" ||
    (typeof type !== "string" && type !== Fragment)) return props;
  const result = { ...props };
  if (typeof type === "string") {
    for (const key of ["title", "aria-label", "aria-description", "aria-valuetext", "alt", "placeholder"])
      if (typeof result[key] === "string") result[key] = t(result[key]);
    // The selected value is part of the form protocol even when the option has no value attribute.
    if (type === "option" && props.value === undefined && typeof props.children === "string") result.value = props.children;
  }
  if ("children" in props) result.children = children(props.children);
  return result;
}
export const jsx: typeof reactJsx = (type, props, key) => reactJsx(type, localProps(type, props), key);
export const jsxs: typeof reactJsxs = (type, props, key) => reactJsxs(type, localProps(type, props), key);
