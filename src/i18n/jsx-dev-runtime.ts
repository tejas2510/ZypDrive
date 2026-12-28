import type { ElementType } from "react";
import { Fragment, jsx, jsxs } from "./jsx-runtime";

export { Fragment };
/** The version the dev server uses. `many` is true when the children are a fixed list, which needs no keys. */
export const jsxDEV = (type: ElementType, props: unknown, key?: string, many?: boolean) => (many ? jsxs : jsx)(type, props, key);
