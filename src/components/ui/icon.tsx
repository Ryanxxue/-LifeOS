import type { CSSProperties } from "react";
import { ICON_PATHS, type IconName } from "../icons";

export type { IconName };

export function Icon({
  name,
  size = 20,
  strokeWidth = 1.9,
  className,
  style,
}: {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const path = ICON_PATHS[name] ?? ICON_PATHS.check;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: path }}
    />
  );
}
