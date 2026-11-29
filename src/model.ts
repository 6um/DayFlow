export type Kind = "task" | "project" | "idea" | "block" | "view" | "pref";
export type Data = {
  kind: Kind;
  title: string;
  description?: string;
  section?: string;
  sections?: string;
  planDate?: string;
  repeat?: string;
  reminder?: string;
  monthDay?: string;
  rank?: string;
  position?: string;
  color?: string;
  status?: string;
  completedAt?: string;
  archived?: string;
  duration?: string;
  priority?: string;
  due?: string;
  place?: string;
  tags?: string;
  project?: string;
  parent?: string;
  task?: string;
  start?: string;
  end?: string;
  goal?: string;
  zone?: string;
  lang?: string;
};
export type Row = { id: string; data: Data; revision: number };
export type Snapshot = {
  records: Row[];
  history: {
    id: number;
    at: string;
    count: number;
    items: { action: string; kind: string; title: string; fields: string[] }[];
    undone: boolean;
    reverses: number | null;
  }[];
};
export const prefId = "00000000-0000-4000-8000-000000000002";
export const fresh = (kind: Kind, fields: Partial<Data> = {}): Row => ({
  id: crypto.randomUUID(),
  revision: 0,
  data: { kind, title: "", ...fields },
});
export function day(ms: number, zone: string) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ms);
}
export function localTime(iso: string, zone: string) {
  if (!iso || iso.length === 10) return iso;
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    dateStyle: "short",
    timeStyle: "short",
  })
    .format(new Date(iso))
    .replace(" ", "T");
}
export function instant(local: string, zone: string) {
  if (local.length <= 10) return local;
  const nominal = Date.parse(local + "Z");
  let guess = nominal;
  for (let i = 0; i < 4; i++) {
    const shown = localTime(new Date(guess).toISOString(), zone);
    if (shown === local) return new Date(guess).toISOString();
    guess += nominal - Date.parse(shown + "Z");
  }
  throw Error("invalidTime");
}
export function shift(date: string, n: number) {
  return new Date(Date.parse(date + "T12:00Z") + n * 86400000)
    .toISOString()
    .slice(0, 10);
}
