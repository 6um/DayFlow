import { useState, type FormEvent } from "react";
import { TimeInput } from "./TimeInput";
import {
  day,
  fresh,
  instant,
  localTime,
  shift,
  type Row,
  type Data,
} from "./model";
import {
  nextWeekday,
  quickParse,
  ranks,
  rankOf,
  priorityFor,
} from "./workflow";
import { translator } from "./lang";
import { MobileIcon } from "./MobileIcon";
export type Change = { row: Row; archive?: boolean };
type Props = {
  row: Row;
  rows: Row[];
  zone: string;
  lang: string;
  busy: boolean;
  error: string;
  close: () => void;
  commit: (changes: Change[]) => void;
  report: (e: unknown) => void;
};
export function TaskComposer({
  row,
  rows,
  zone,
  lang,
  busy,
  error,
  close,
  commit,
  report,
}: Props) {
  const t = translator(lang),
    projects = rows.filter((r) => r.data.kind === "project");
  const [d, set] = useState({ ...row.data }),
    [raw, setRaw] = useState(row.data.title);
  const parsed = row.revision
    ? { title: raw, fields: {}, clock: "" }
    : quickParse(raw, day(Date.now(), zone), projects);
  const data = { ...d, ...parsed.fields, title: parsed.title };
  const patch = (field: keyof Data, value: string) =>
    set((prev) => ({ ...prev, [field]: value }));
  const [linked] = useState(() =>
    rows.filter((r) => r.data.kind === "block" && r.data.task === row.id),
  );
  const [slots, setSlots] = useState(() =>
    linked.map((b) => ({
      row: b,
      local: localTime(b.data.start!, zone),
      minutes: String(
        Math.round(
          (Date.parse(b.data.end!) - Date.parse(b.data.start!)) / 60000,
        ),
      ),
    })),
  );
  const [extra, setExtra] = useState<string | undefined>(
      !row.revision ? row.data.start?.slice(11, 16) : undefined,
    ),
    [children, setChildren] = useState<string[]>([]),
    [child, childText] = useState("");
  const descendants = new Set([row.id]);
  for (let n = 0; n < rows.length; n++) {
    const size = descendants.size;
    for (const r of rows)
      if (descendants.has(r.data.parent || "")) descendants.add(r.id);
    if (size === descendants.size) break;
  }
  const parentChoices = rows.filter(
    (r) =>
      r.data.kind === "task" &&
      !descendants.has(r.id) &&
      (r.data.project || "") === (data.project || ""),
  );
  const repeats = ["daily", "weekly", "monthly"];
  /** Changing the day also moves that day's time slots, keeping their clock time. */
  function setPlanDate(value: string) {
    const previous = data.planDate;
    patch("planDate", value);
    if (previous && value)
      setSlots((current) =>
        current.map((s) =>
          s.local.slice(0, 10) === previous
            ? { ...s, local: value + s.local.slice(10) }
            : s,
        ),
      );
  }
  function duplicate() {
    const copies: Change[] = [];
    function copyTask(source: Row, parent?: string) {
      const copy = fresh("task", {
        ...source.data,
        parent,
        status: "todo",
        completedAt: "",
      });
      copies.push({ row: copy });
      for (const block of rows.filter(
        (r) => r.data.kind === "block" && r.data.task === source.id,
      )) {
        copies.push({ row: fresh("block", { ...block.data, task: copy.id }) });
      }
      for (const child of rows.filter(
        (r) => r.data.parent === source.id && r.data.status !== "done",
      ))
        copyTask(child, copy.id);
    }
    copyTask(row, row.data.parent);
    commit(copies);
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    try {
      delete data.start;
      if (
        data.planDate !== row.data.planDate ||
        data.repeat !== row.data.repeat
      )
        delete data.monthDay;
      if (!data.title.trim()) throw Error("title");
      if (data.status !== row.data.status)
        data.completedAt =
          data.status === "done" ? new Date().toISOString() : "";
      data.rank = rankOf(data);
      data.priority = priorityFor(data.rank);
      const changes: Change[] = [{ row: { ...row, data } }];
      if (data.project !== row.data.project)
        for (const child of rows.filter(
          (r) => r.id !== row.id && descendants.has(r.id),
        ))
          changes.push({
            row: {
              ...child,
              data: {
                ...child.data,
                project: data.project,
                section: data.section,
              },
            },
          });
      const clock = slots.length ? "" : (extra ?? parsed.clock);
      const start = clock
        ? (data.planDate || day(Date.now(), zone)) + "T" + clock
        : "";
      if (clock && !data.planDate) data.planDate = start.slice(0, 10);
      if (start) {
        const iso = instant(start, zone);
        const minutes = Number(data.duration || 30);
        changes.push({
          row: fresh("block", {
            task: row.id,
            start: iso,
            end: new Date(Date.parse(iso) + minutes * 60000).toISOString(),
          }),
        });
      }
      for (const b of linked)
        if (!slots.some((s) => s.row.id === b.id))
          changes.push({ row: b, archive: true });
      for (const s of slots) {
        const iso = instant(s.local, zone),
          end = new Date(
            Date.parse(iso) + Number(s.minutes) * 60000,
          ).toISOString();
        if (iso !== s.row.data.start || end !== s.row.data.end)
          changes.push({
            row: { ...s.row, data: { ...s.row.data, start: iso, end } },
          });
      }
      if (data.repeat && !data.planDate && !slots.length && !start)
        data.planDate = day(Date.now(), zone);
      for (const title of [...children, child.trim()].filter(Boolean))
        changes.push({
          row: fresh("task", {
            title,
            project: data.project,
            parent: row.id,
            section: data.section,
            status: "todo",
            priority: "low",
            rank: "p4",
          }),
        });
      commit(changes);
    } catch (e) {
      report(e);
    }
  }
  const today = day(Date.now(), zone),
    projectTitle =
      projects.find((p) => p.id === data.project)?.data.title || t("inbox");
  const quickDates: [string, string][] = [
    ["today", today],
    ["tomorrow", shift(today, 1)],
    ["nextMonday", nextWeekday(today, 1)],
    ["clearDate", ""],
  ];
  return (
    <div className="shade">
      <section
        className="composer"
        role="dialog"
        aria-modal="true"
        aria-label={t("task")}
      >
        <form onSubmit={submit}>
          <div className="dialoghead">
            <small className="composerCrumb">
              {row.revision ? "" : t("add") + " · "}# {projectTitle}
              {data.section ? " / " + data.section : ""}
            </small>
            <button
              type="button"
              className="composerClose"
              aria-label={t("cancel")}
              onClick={close}
            >
              <span className="sheetCloseDisc">
                <MobileIcon name="close" size={18} />
              </span>
            </button>
          </div>
          <div className="composerBody">
            <div className="composerMain">
              <input
                className="taskTitle"
                autoFocus
                required
                aria-label={t("title")}
                placeholder={t("taskName")}
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
              />
              <textarea
                aria-label={t("description")}
                placeholder={t("description")}
                value={d.description || ""}
                onChange={(e) => patch("description", e.target.value)}
              />
              {Object.keys(parsed.fields).length > 0 && (
                <p className="parsed capturePreview">
                  {[
                    data.planDate &&
                      "▦ " +
                        data.planDate +
                        (parsed.clock ? " " + parsed.clock : ""),
                    parsed.fields.duration &&
                      "◷ " + parsed.fields.duration + " " + t("minutes"),
                    parsed.fields.rank &&
                      "⚑ " + parsed.fields.rank.toUpperCase(),
                    parsed.fields.tags && "@ " + parsed.fields.tags,
                    parsed.fields.project && "# " + projectTitle,
                    parsed.fields.repeat && "↻ " + t(parsed.fields.repeat),
                    parsed.fields.due && t("dueOn") + " " + parsed.fields.due,
                  ]
                    .filter(Boolean)
                    .map((chip) => (
                      <span className="chip" key={String(chip)}>
                        {chip}
                      </span>
                    ))}
                </p>
              )}
              <section className="composerBlock">
                <h3>{t("subtasks")}</h3>
                {rows
                  .filter((r) => r.data.parent === row.id)
                  .map((r) => (
                    <p
                      key={r.id}
                      className={
                        "subtaskLine" +
                        (r.data.status === "done" ? " completedTask" : "")
                      }
                    >
                      <span aria-hidden="true">
                        {r.data.status === "done" ? "✓" : "○"}
                      </span>{" "}
                      {r.data.title}
                    </p>
                  ))}
                {children.map((c, i) => (
                  <p className="subtaskLine" key={i}>
                    <span aria-hidden="true">○</span> {c}
                  </p>
                ))}
                <div className="subtaskAdd">
                  <input
                    aria-label={t("subtask")}
                    placeholder={"＋ " + t("subtask")}
                    value={child}
                    onChange={(e) => childText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && child.trim()) {
                        e.preventDefault();
                        setChildren([...children, child.trim()]);
                        childText("");
                      }
                    }}
                  />
                  <button
                    type="button"
                    aria-label={t("subtask")}
                    disabled={!child.trim()}
                    onClick={() => {
                      setChildren([...children, child.trim()]);
                      childText("");
                    }}
                  >
                    ＋
                  </button>
                </div>
              </section>
              {(slots.length > 0 || row.revision > 0) && (
                <section className="composerBlock">
                  <h3>{t("workSessions")}</h3>
                  {slots.map((s, i) => (
                    <div className="slotEditor" key={s.row.id}>
                      <label>
                        {t("start")}
                        <input
                          required
                          type="datetime-local"
                          value={s.local}
                          onChange={(e) =>
                            setSlots(
                              slots.map((v, j) =>
                                i === j ? { ...v, local: e.target.value } : v,
                              ),
                            )
                          }
                        />
                      </label>
                      <label>
                        {t("slotMinutes")}
                        <input
                          required
                          type="number"
                          min="1"
                          value={s.minutes}
                          onChange={(e) =>
                            setSlots(
                              slots.map((v, j) =>
                                i === j ? { ...v, minutes: e.target.value } : v,
                              ),
                            )
                          }
                        />
                      </label>
                      <button
                        type="button"
                        aria-label={t("archive") + " " + t("start")}
                        onClick={() => setSlots(slots.filter((v) => v !== s))}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="linkButton"
                    onClick={() => {
                      setExtra(undefined);
                      setSlots([
                        ...slots,
                        {
                          row: fresh("block", { task: row.id }),
                          local: (data.planDate || today) + "T09:00",
                          minutes: data.duration || "60",
                        },
                      ]);
                    }}
                  >
                    ＋ {t("addSlot")}
                  </button>
                </section>
              )}
            </div>
            <div
              className="composerSide"
              role="group"
              aria-label={t("properties")}
            >
              <label>
                {t("project")}
                <select
                  value={data.project || ""}
                  onChange={(e) =>
                    set({
                      ...d,
                      project: e.target.value,
                      section: "",
                      parent: "",
                    })
                  }
                >
                  <option value="">{t("inbox")}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.data.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("section")}
                <input
                  list="sections"
                  value={d.section || ""}
                  onChange={(e) => patch("section", e.target.value)}
                />
                <datalist id="sections">
                  {Array.from(
                    new Set(
                      [
                        ...(
                          projects.find((p) => p.id === data.project)?.data
                            .sections || ""
                        ).split("\n"),
                        ...rows
                          .filter((r) => r.data.project === data.project)
                          .map((r) => r.data.section),
                      ].filter(Boolean),
                    ),
                  ).map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </label>
              <label>
                {t("planDate")}
                <input
                  type="date"
                  value={data.planDate || ""}
                  onChange={(e) => setPlanDate(e.target.value)}
                />
              </label>
              <div
                className="dateChips"
                role="group"
                aria-label={t("quickDates")}
              >
                {quickDates.map(([key, value]) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={(data.planDate || "") === value}
                    onClick={() => setPlanDate(value)}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
              {slots.length === 0 && (
                <div className="timeLabel">
                  <span>{t("startTime")}</span>
                  <TimeInput
                    lang={lang}
                    value={extra ?? parsed.clock}
                    onChange={setExtra}
                  />
                </div>
              )}
              <label>
                {t("duration")}
                <input
                  type="number"
                  min="1"
                  max="1440"
                  value={data.duration || ""}
                  onChange={(e) => patch("duration", e.target.value)}
                />
              </label>
              <label>
                {t("due")}
                <input
                  type="date"
                  value={data.due?.slice(0, 10) || ""}
                  onChange={(e) => patch("due", e.target.value)}
                />
              </label>
              <div
                className="priorityPicker"
                role="group"
                aria-label={t("priority")}
              >
                <span>{t("priority")}</span>
                <div>
                  {ranks.map((v) => (
                    <button
                      type="button"
                      key={v}
                      className={"flag " + v}
                      aria-pressed={rankOf(data) === v}
                      onClick={() =>
                        set({ ...d, rank: v, priority: priorityFor(v) })
                      }
                    >
                      ⚑ {v.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
              <label>
                {t("repeat")}
                <select
                  value={data.repeat || ""}
                  onChange={(e) => patch("repeat", e.target.value)}
                >
                  <option value="">{t("none")}</option>
                  {repeats.map((v) => (
                    <option key={v} value={v}>
                      {t(v)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("reminder")}
                <select
                  value={d.reminder || ""}
                  onChange={(e) => patch("reminder", e.target.value)}
                >
                  <option value="">{t("none")}</option>
                  {[0, 5, 15, 30, 60].map((n) => (
                    <option key={n} value={n}>
                      {n === 0
                        ? t("atStart")
                        : t("before") + " " + n + " " + t("minutes")}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("tags")}
                <input
                  value={data.tags || ""}
                  onChange={(e) => patch("tags", e.target.value)}
                />
              </label>
              <label>
                {t("place")}
                <input
                  value={d.place || ""}
                  onChange={(e) => patch("place", e.target.value)}
                />
              </label>
              <label>
                {t("status")}
                <select
                  value={d.status || "todo"}
                  onChange={(e) => patch("status", e.target.value)}
                >
                  {["todo", "doing", "done"].map((s) => (
                    <option key={s} value={s}>
                      {t(s)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("parent")}
                <select
                  value={d.parent || ""}
                  onChange={(e) => patch("parent", e.target.value)}
                >
                  <option value="">{t("none")}</option>
                  {parentChoices.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.data.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
          {error && <p role="alert">{t(error)}</p>}
          <div className="actions">
            {row.revision > 0 && (
              <button type="button" disabled={busy} onClick={duplicate}>
                {t("duplicateTask")}
              </button>
            )}
            {row.revision > 0 && (
              <button
                type="button"
                disabled={busy}
                className="danger"
                onClick={() =>
                  commit([
                    ...rows
                      .filter(
                        (r) =>
                          descendants.has(r.id) ||
                          descendants.has(r.data.task || ""),
                      )
                      .map((r) => ({
                        row: r.id === row.id ? row : r,
                        archive: true,
                      })),
                  ])
                }
              >
                {t("archive")}
              </button>
            )}
            <span className="spacer" />
            <button type="button" disabled={busy} onClick={close}>
              {t("cancel")}
            </button>
            <button disabled={busy} className="primary">
              {t(row.revision ? "save" : "quickAdd")}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
