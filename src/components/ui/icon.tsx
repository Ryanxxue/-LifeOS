import type { CSSProperties } from "react";
import {
  ICON_PATHS,
  HABIT_ICON_PATHS,
  type IconName,
  type HabitIconName,
} from "../icons";

export type { IconName, HabitIconName };

export function HabitIcon({
  name,
  size = 20,
  className,
  style,
}: {
  name: HabitIconName | string;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const key = (
    name && name in HABIT_ICON_PATHS ? name : "check"
  ) as HabitIconName;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="none"
      className={className}
      style={style}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: HABIT_ICON_PATHS[key] }}
    />
  );
}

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
