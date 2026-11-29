import type { CSSProperties } from "react";
import type { Row } from "./model";

export const projectPalette = {
  blue: "#285bb0",
  teal: "#087e83",
  green: "#388051",
  purple: "#7549a9",
  pink: "#a83771",
  red: "#b74245",
  orange: "#ac5b20",
  ochre: "#8d6a12",
};

export function projectColor(project: Row) {
  const color = project.data.color;
  if (color && /^#[\da-f]{6}$/i.test(color)) return color;
  const palette = Object.values(projectPalette);
  const index = [...project.id].reduce(
    (hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0,
    0,
  );
  return palette[index % palette.length];
}

export function calendarColor(color?: string): CSSProperties | undefined {
  return color
    ? ({ "--calendar-project-color": color } as CSSProperties)
    : undefined;
}
