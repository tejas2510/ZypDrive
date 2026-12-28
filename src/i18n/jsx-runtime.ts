// React's own JSX functions, with every piece of text looked up in the chosen language first. See index.ts.
import * as React from "react/jsx-runtime";
import { t } from "./index";

const ATTRIBUTES = ["placeholder", "aria-label", "alt", "title"];

function translate(props: Record<string, unknown>) {
  const next = { ...props };
  const { children } = props;
  if (typeof children === "string") next.children = t(children);
  else if (Array.isArray(children)) next.children = children.map((c) => (typeof c === "string" ? t(c) : c));
  for (const name of ATTRIBUTES) if (typeof props[name] === "string") next[name] = t(props[name] as string);
  return next;
}

export const Fragment = React.Fragment;
export const jsx: typeof React.jsx = (type, props, key) => React.jsx(type, translate(props as Record<string, unknown>), key);
export const jsxs: typeof React.jsxs = (type, props, key) => React.jsxs(type, translate(props as Record<string, unknown>), key);
