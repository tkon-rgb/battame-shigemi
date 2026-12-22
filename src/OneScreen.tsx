// Full-viewport column layout for the static build.
//
// The Muse Space version gets this component from the Space SDK,
// where it also accounts for the host app's header and tab bar. On
// the open web there is no host chrome, so the column is simply the
// dynamic viewport height; safe-area padding inside the game still
// comes from the tailwindcss-safe-area utilities (pb-safe etc.).

import type { CSSProperties, HTMLAttributes, ReactNode } from "react";

interface OneScreenProps extends HTMLAttributes<HTMLDivElement> {
  maxWidth?: string;
  children?: ReactNode;
}

function OneScreenRoot({
  maxWidth = "36rem",
  className,
  style,
  ...props
}: OneScreenProps) {
  const managedStyle: CSSProperties = {
    ...style,
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    width: "100%",
    maxWidth,
    marginInline: "auto",
    height: "100dvh",
    minHeight: 0,
  };
  return <div {...props} className={className} style={managedStyle} />;
}

interface OneScreenFillProps extends HTMLAttributes<HTMLDivElement> {
  scroll?: boolean;
  children?: ReactNode;
}

/** The part of a OneScreen that shrinks to the space its rows leave. */
function OneScreenFill({
  scroll = false,
  className,
  style,
  ...props
}: OneScreenFillProps) {
  const managedStyle: CSSProperties = {
    ...style,
    flex: "1 1 0%",
    minHeight: 0,
  };
  if (scroll) {
    managedStyle.overflowY = "auto";
    managedStyle.overscrollBehavior = "contain";
  }
  return <div {...props} className={className} style={managedStyle} />;
}

export const OneScreen = Object.assign(OneScreenRoot, {
  Fill: OneScreenFill,
});
