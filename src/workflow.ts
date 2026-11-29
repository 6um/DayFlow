import {
  day,
  shift,
  instant,
  localTime,
  type Row,
  type Data,
} from "./model.ts";
export const ranks = ["p1", "p2", "p3", "p4"];
export const priorityFor = (rank: string) =>
  ({ p1: "high", p2: "high", p3: "normal", p4: "low" })[rank] || "normal";
export const rankOf = (d: Data) =>
  d.rank ||
  { high: "p1", normal: "p3", low: "p4" }[d.priority || "normal"] ||
  "p4";

/** Manual positions belong to a project's section and sibling level. */
export function sortTasks(
  tasks: Row[],
  blocks: Row[],
  zone: string,
  sort: string,
) {
  const agenda = new Map(tasks.map((r) => [r.id, agendaKey(r, blocks, zone)]));
  const position = (r: Row) =>
    r.data.position && /^\d+$/.test(r.data.position)
      ? Number(r.data.position)
      : Number.MAX_SAFE_INTEGER;
  return [...tasks].sort((a, b) => {
    if (sort === "manual") {
      const delta = position(a) - position(b);
      if (delta) return delta;
    }
    return (
      Number(a.data.status === "done") - Number(b.data.status === "done") ||
      (sort === "priority"
        ? rankOf(a.data).localeCompare(rankOf(b.data))
        : sort === "due"
          ? (a.data.due || "z").localeCompare(b.data.due || "z")
          : sort === "title"
            ? a.data.title.localeCompare(b.data.title)
            : 0) ||
      (agenda.get(a.id)! < agenda.get(b.id)!
        ? -1
        : agenda.get(a.id)! > agenda.get(b.id)!
          ? 1
          : 0)
    );
  });
}

export function sameTaskSection(a: Row, b: Row) {
  return (
    a.data.kind === "task" &&
    b.data.kind === "task" &&
    (a.data.project || "") === (b.data.project || "") &&
    (a.data.section || "") === (b.data.section || "") &&
    (a.data.parent || "") === (b.data.parent || "")
  );
}

/** Reindex all siblings, including filtered-out tasks, in one revision-checked batch. */
export function reorderTasks(
  ordered: Row[],
  sourceId: string,
  anchorId: string,
  after: boolean,
) {
  const source = ordered.find((r) => r.id === sourceId);
  const anchor = ordered.find((r) => r.id === anchorId);
  if (
    !source ||
    !anchor ||
    sourceId === anchorId ||
    !sameTaskSection(source, anchor)
  )
    return [];
  const siblings = ordered.filter((r) => sameTaskSection(r, source));
  const next = siblings.filter((r) => r.id !== sourceId);
  next.splice(
    next.findIndex((r) => r.id === anchorId) + Number(after),
    0,
    source,
  );
  if (next.every((r, i) => r.id === siblings[i].id)) return [];
  return next.flatMap((r, i) =>
    r.data.position === String(i + 1)
      ? []
      : [{ row: { ...r, data: { ...r.data, position: String(i + 1) } } }],
  );
}
const cnWeekdays = "日一二三四五六天",
  enWeekdays = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ];
const dow = (date: string) => new Date(date + "T12:00Z").getUTCDay();
/** The next date (today included) that falls on the given weekday, 0 = Sunday. */
export const weekday = (today: string, target: number) =>
  shift(today, (target - dow(today) + 7) % 7);
/** The given weekday in the following Monday-based week. */
export const nextWeekday = (today: string, target: number) =>
  shift(today, 7 - ((dow(today) + 6) % 7) + ((target + 6) % 7));
export function quickParse(text: string, today: string, projects: Row[]) {
  const fields: Partial<Data> = {};
  let clock = "";
  function consume(re: RegExp, apply: (m: string[]) => boolean | void) {
    text = text.replace(re, (...args) =>
      apply(args) === false ? args[0] : " ",
    );
  }
  consume(/(?:^|\s)#([^#\s]+)/gu, (m) => {
    const p = projects.find(
      (r) => r.data.title.toLowerCase() === m[1].toLowerCase(),
    );
    if (!p) return false;
    fields.project = p.id;
  });
  consume(/(?:^|\s)[@%]([^\s@%]+)/gu, (m) => {
    fields.tags = [fields.tags, m[1]].filter(Boolean).join(", ");
  });
  consume(/\bp([1-4])\b/i, (m) => {
    fields.rank = "p" + m[1];
    fields.priority = priorityFor(fields.rank);
  });
  consume(
    /(?:every day|every week|every month|每天|每周([一二三四五六日天])?|每月)/i,
    (m) => {
      fields.repeat =
        /day|天/i.test(m[0]) && !m[1]
          ? "daily"
          : /week|周/i.test(m[0])
            ? "weekly"
            : "monthly";
      if (m[1]) fields.planDate = weekday(today, cnWeekdays.indexOf(m[1]) % 7);
    },
  );
  consume(/\{(\d{4}-\d{2}-\d{2})\}/, (m) => {
    fields.due = m[1];
  });
  consume(
    /明天|今天|后天|\btomorrow\b|\btoday\b|\b\d{4}-\d{2}-\d{2}\b/i,
    (m) => {
      fields.planDate = /明天|tomorrow/i.test(m[0])
        ? shift(today, 1)
        : /后天/.test(m[0])
          ? shift(today, 2)
          : /今天|today/i.test(m[0])
            ? today
            : m[0];
    },
  );
  if (!fields.planDate)
    consume(
      /(下个?|\bnext\s+|本|这个?)?(?:周|星期|礼拜)([一二三四五六日天])|(下周|\bnext\s+)?\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|下周|\bnext week\b/i,
      (m) => {
        if (m[2] || m[4]) {
          const target = m[2]
            ? cnWeekdays.indexOf(m[2]) % 7
            : enWeekdays.indexOf(m[4].toLowerCase());
          fields.planDate = /下|next/i.test(m[1] || m[3] || "")
            ? nextWeekday(today, target)
            : weekday(today, target);
        } else fields.planDate = nextWeekday(today, 1);
      },
    );
  if (!fields.planDate)
    consume(
      /(?<![\d/])(1[0-2]|0?[1-9])(?:月|\/)(3[01]|[12]\d|0?[1-9])(?:日|号)?(?![\d/])/,
      (m) => {
        const year = Number(today.slice(0, 4)),
          date = (y: number) =>
            `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
        const candidate = date(year);
        if (new Date(candidate + "T12:00Z").getUTCDate() !== Number(m[2]))
          return false;
        fields.planDate = candidate < today ? date(year + 1) : candidate;
      },
    );
  consume(
    /(?:下午|上午|晚上)?(?:[01]?\d|2[0-3])(?:[:：][0-5]\d|点(?:半|[0-5]?\d分?)?)(?:\s*(?:am|pm))?/i,
    (m) => {
      const parts = m[0].match(/\d+/g)!;
      let h = +parts[0];
      if (/pm|下午|晚上/i.test(m[0]) && h < 12) h += 12;
      if (/am|上午/i.test(m[0]) && h === 12) h = 0;
      clock =
        String(h).padStart(2, "0") +
        ":" +
        (m[0].includes("半") ? "30" : (parts[1] || "00").padStart(2, "0"));
    },
  );
  consume(/(?:for\s+)?(\d+)\s*(分钟|小时|mins?\b|hours?\b|[mh]\b)/i, (m) => {
    const n = +m[1] * (/小时|h/i.test(m[2]) ? 60 : 1);
    if (n < 1 || n > 1440) return false;
    fields.duration = String(n);
  });
  if ((clock || fields.repeat) && !fields.planDate) fields.planDate = today;
  return { title: text.replace(/\s+/g, " ").trim(), fields, clock };
}
export function advance(
  date: string,
  repeat: string,
  anchor = Number(date.slice(8, 10)),
) {
  if (repeat === "daily" || repeat === "weekly")
    return shift(date, repeat === "daily" ? 1 : 7);
  const d = new Date(date + "T12:00Z"),
    n = anchor;
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  const last = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  d.setUTCDate(Math.min(n, last));
  return d.toISOString().slice(0, 10);
}
export function completion(
  row: Row,
  blocks: Row[],
  zone: string,
  today = day(Date.now(), zone),
) {
  const d = row.data;
  if (!d.repeat || d.status === "done")
    return [
      {
        row: {
          ...row,
          data: {
            ...d,
            status: d.status === "done" ? "todo" : "done",
            completedAt: d.status === "done" ? "" : new Date().toISOString(),
          },
        },
      },
    ];
  const slots = blocks.filter((b) => b.data.task === row.id);
  const original =
    d.planDate ||
    slots.map((b) => day(Date.parse(b.data.start!), zone)).sort()[0] ||
    today;
  const anchor = Number(d.monthDay) || Number(original.slice(8, 10));
  let next = advance(original, d.repeat, anchor);
  while (next <= today) next = advance(next, d.repeat, anchor);
  const delta = Math.round(
    (Date.parse(next) - Date.parse(original)) / 86400000,
  );
  return [
    {
      row: {
        ...row,
        data: {
          ...d,
          ...(d.repeat === "monthly" ? { monthDay: String(anchor) } : {}),
          planDate: next,
          status: "todo",
        },
      },
    },
    ...slots.map((b) => {
      const old = localTime(b.data.start!, zone),
        start = instant(shift(old.slice(0, 10), delta) + old.slice(10), zone);
      const end = new Date(
        Date.parse(start) + Date.parse(b.data.end!) - Date.parse(b.data.start!),
      ).toISOString();
      return { row: { ...b, data: { ...b.data, start, end } } };
    }),
  ];
}

/**
 * Default ordering inside a group: timed work first by local start time, then
 * dated tasks, then deadlines, then priority and title (Todoist-like agenda order).
 */
export function agendaKey(task: Row, blocks: Row[], zone: string) {
  const starts = blocks
    .filter((b) => b.data.task === task.id)
    .map((b) => localTime(b.data.start!, zone))
    .sort();
  const d = task.data;
  return (
    (starts[0] ||
      (d.planDate && d.planDate + "T~") ||
      (d.due && localTime(d.due, zone).slice(0, 10) + "T~~") ||
      "~") +
    "|" +
    rankOf(d) +
    "|" +
    d.title
  );
}
