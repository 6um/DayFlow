export const taskLayouts = ["list", "board", "calendar", "table"] as const;
export const taskSorts = ["section", "manual", "title", "priority", "due"];
export const taskGroups = ["auto", "section", "status", "priority"];
export const calendarRanges = ["week", "three", "month", "agenda"];

export type ViewPreferences = {
  layout: string;
  sort: string;
  group: string;
  range: string;
};

export const mobileViewsKey = "dayflow-mobile-views";

export function readMobileViews(): Record<string, Partial<ViewPreferences>> {
  try {
    return JSON.parse(localStorage.getItem(mobileViewsKey) || "{}") || {};
  } catch {
    return {};
  }
}
