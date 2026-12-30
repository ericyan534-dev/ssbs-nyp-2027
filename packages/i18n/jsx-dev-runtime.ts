import { jsxDEV as original } from "react/jsx-dev-runtime";
import { localProps } from "./jsx-runtime";
export { Fragment } from "react/jsx-dev-runtime";
export type { JSX } from "react/jsx-dev-runtime";
export const jsxDEV: typeof original = (type, props, ...rest) => original(type, localProps(type, props), ...rest);
