import { useContinuousCalendar } from "./useContinuousCalendar";
import { CalendarTaskCard } from "./CalendarTaskCard";
import { calendarColor, projectColor } from "./projectColor";
import { advance } from "./workflow";
import { Timeline, hourHeight } from "./Timeline";
import { useState, useEffect, useRef } from "react";
import { day, shift, instant, localTime, fresh, type Row } from "./model";
import { translator } from "./lang";
import { calendarRanges } from "./viewOptions";
import { MobileIcon } from "./MobileIcon";
type Props = {
  tasks: Row[];
  projects: Row[];
  fixedDate?: string;
  mobileOptions?: { range: string; forecast: boolean };
  blocks: Row[];
  zone: string;
  lang: string;
  open: (r: Row) => void;
  busy: boolean;
  complete: (r: Row) => void;
  add: (date: string, time?: string) => void;
  schedule: (r: Row) => void;
  commit: (r: Row, related?: Row) => void;
  report: (e: unknown) => void;
};
export function Planner({
  tasks,
  projects,
  fixedDate,
  mobileOptions,
  blocks,
  zone,
  lang,
  open,
  busy,
  complete,
  add,
  schedule,
  commit,
  report,
}: Props) {
  const t = translator(lang),
    today = day(Date.now(), zone);
  const [date, select] = useState(today);
  const [desktopRange, setDesktopRange] = useState("week");
  const [desktopForecast, setDesktopForecast] = useState(false);
  const mode = mobileOptions?.range ?? desktopRange;
  const forecast = mobileOptions?.forecast ?? desktopForecast;
  const [navigation, setNavigation] = useState({ date: today, mode });
  if (navigation.mode !== mode) setNavigation({ date, mode });
  function navigate(next: string, range = mode) {
    select(next);
    setNavigation({ date: next, mode: range });
  }
  const viewport = useRef<HTMLDivElement>(null);
  const minuteNow = () => {
    const clock = localTime(new Date().toISOString(), zone).slice(11, 16);
    return Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
  };
  const [now, setNow] = useState(minuteNow);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(minuteNow()), 60000);
    return () => window.clearInterval(timer);
  }, [zone]);
  const monday = shift(
    date,
    -((new Date(date + "T12:00Z").getUTCDay() + 6) % 7),
  );
  const month = date.slice(0, 7) + "-01";
  const grid = !fixedDate && (mode === "week" || mode === "three");
  const strip = useContinuousCalendar(
    viewport,
    grid,
    mode === "three" ? 3 : 7,
    navigation,
    select,
  );
  const first = grid
    ? strip.start
    : fixedDate ||
      (mode === "month"
        ? shift(month, -((new Date(month + "T12:00Z").getUTCDay() + 6) % 7))
        : monday);
  const showsToday = (list: string[]) => list.includes(today);
  const days = Array.from(
    { length: grid ? strip.count : fixedDate ? 1 : mode === "month" ? 42 : 7 },
    (_, i) => shift(first, i),
  );
  const visibleDates = grid
    ? Array.from({ length: mode === "three" ? 3 : 7 }, (_, i) => shift(date, i))
    : days;
  const scrollFocusDate = grid ? navigation.date : first;
  useEffect(() => {
    if (
      !viewport.current ||
      !(mode === "week" || mode === "three" || fixedDate)
    )
      return;
    // Like Todoist, open the time grid around the current time (or the morning).
    const minute = showsToday(visibleDates) ? Math.max(0, now - 90) : 7 * 60;
    viewport.current.scrollTop = Math.round((minute * hourHeight) / 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, scrollFocusDate]);
  const fmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(lang, { ...opts, timeZone: "UTC" }).format(
      new Date(d + "T12:00Z"),
    );
  const allowed = new Set(tasks.map((r) => r.id)),
    slots = blocks.filter((r) => allowed.has(r.data.task || "")),
    unscheduled = tasks.filter(
      (r) => !r.data.planDate && !slots.some((b) => b.data.task === r.id),
    );
  const upcoming = new Map<string, Row[]>();
  if (forecast)
    for (const r of tasks.filter(
      (r) => r.data.repeat && r.data.status !== "done",
    )) {
      const base =
        r.data.planDate ||
        slots
          .filter((b) => b.data.task === r.id)
          .map((b) => day(Date.parse(b.data.start!), zone))
          .sort()[0];
      if (!base) continue;
      const anchor = Number(r.data.monthDay) || Number(base.slice(8, 10));
      for (
        let next = advance(base, r.data.repeat!, anchor);
        next <= days[days.length - 1];
        next = advance(next, r.data.repeat!, anchor)
      ) {
        if (next >= first)
          upcoming.set(next, [...(upcoming.get(next) || []), r]);
      }
    }
  const [drag, setDrag] = useState<Row | null>(null);
  function move(d: string, minute?: number) {
    if (!drag) return;
    try {
      if (drag.data.kind === "task" && minute === undefined) {
        commit({ ...drag, data: { ...drag.data, planDate: d } });
        return;
      }
      const old = drag.data.kind === "block",
        clock =
          minute !== undefined
            ? String(Math.floor(minute / 60)).padStart(2, "0") +
              ":" +
              String(minute % 60).padStart(2, "0")
            : localTime(drag.data.start!, zone).slice(11);
      const start = instant(d + "T" + clock, zone),
        length = old
          ? Date.parse(drag.data.end!) - Date.parse(drag.data.start!)
          : Number(drag.data.duration || 30) * 60000;
      const row = old ? drag : fresh("block", { task: drag.id });
      const task = old ? tasks.find((r) => r.id === drag.data.task) : drag;
      const previous = old
        ? day(Date.parse(drag.data.start!), zone)
        : task?.data.planDate;
      const movePlan =
        task?.data.planDate &&
        task.data.planDate === previous &&
        previous !== d &&
        !slots.some(
          (b) =>
            b.id !== row.id &&
            b.data.task === task.id &&
            day(Date.parse(b.data.start!), zone) === previous,
        );
      commit(
        {
          ...row,
          data: {
            ...row.data,
            start,
            end: new Date(Date.parse(start) + length).toISOString(),
          },
        },
        movePlan && task
          ? { ...task, data: { ...task.data, planDate: d } }
          : undefined,
      );
    } catch (e) {
      report(e);
    } finally {
      setDrag(null);
    }
  }
  function step(n: number) {
    if (mode !== "month") {
      navigate(shift(date, n * (mode === "three" ? 3 : 7)));
      return;
    }
    const d = new Date(month + "T12:00Z");
    d.setUTCMonth(d.getUTCMonth() + n);
    navigate(d.toISOString().slice(0, 10));
  }
  const projectColors = new Map(projects.map((p) => [p.id, projectColor(p)]));
  const tasksById = new Map(tasks.map((t) => [t.id, t]));
  function eventColor(row: Row) {
    const task =
      row.data.kind === "block" ? tasksById.get(row.data.task || "") : row;
    return projectColors.get(task?.data.project || "");
  }
  const taskOf = (r: Row) =>
    r.data.kind === "block" ? tasksById.get(r.data.task || "")! : r;
  function tile(r: Row, text: string, className = "") {
    return (
      <CalendarTaskCard
        key={r.id + text}
        task={taskOf(r)}
        text={text}
        lang={lang}
        busy={busy}
        className={className}
        style={calendarColor(eventColor(r))}
        open={open}
        complete={complete}
        drag={() => setDrag(r)}
        endDrag={() => setDrag(null)}
      />
    );
  }
  const dateInput = (
    <input
      aria-label={t("planDate")}
      type="date"
      value={date}
      onChange={(e) => e.target.value && navigate(e.target.value)}
    />
  );
  return (
    <section className="planner">
      {!fixedDate && (
        <div className="tools">
          <strong className="plannerTitle">
            {fmt(
              grid
                ? shift(date, mode === "three" ? 1 : 3)
                : days[Math.min(3, days.length - 1)],
              {
                year: "numeric",
                month: "long",
              },
            )}
          </strong>
          <div className="stepper">
            <button aria-label={t("prev")} onClick={() => step(-1)}>
              ‹
            </button>
            <button onClick={() => navigate(today)}>{t("today")}</button>
            <button aria-label={t("next")} onClick={() => step(1)}>
              ›
            </button>
          </div>
          {mobileOptions ? (
            <label className="mobileCalendarDate">
              <span aria-hidden="true">
                {fmt(date, { month: "short", day: "numeric" })}
              </span>
              <MobileIcon name="calendar" size={18} />
              {dateInput}
            </label>
          ) : (
            dateInput
          )}
          {!mobileOptions && (
            <select
              aria-label={t("calendarRange")}
              value={mode}
              onChange={(e) => {
                navigate(date, e.target.value);
                setDesktopRange(e.target.value);
              }}
            >
              {calendarRanges.map((v) => (
                <option value={v} key={v}>
                  {t(v === "week" ? "weekLayout" : v)}
                </option>
              ))}
            </select>
          )}
          {!mobileOptions && (
            <label className="inline">
              <input
                type="checkbox"
                checked={forecast}
                onChange={(e) => setDesktopForecast(e.target.checked)}
              />
              {t("forecast")}
            </label>
          )}
        </div>
      )}
      <div
        ref={viewport}
        style={
          grid
            ? {
                gridTemplateColumns: `52px repeat(${strip.count}, ${strip.width}px)`,
              }
            : undefined
        }
        className={
          "plannerDays " +
          (grid ? "continuous " : "") +
          (fixedDate ? "singleDay " : "") +
          (grid || fixedDate ? "withGutter " : "") +
          mode
        }
      >
        {(grid || fixedDate) && (
          <div className="timeGutter" aria-hidden="true">
            <div className="dayhead" />
            <div className="allDayBand">
              <small>{t("allDay")}</small>
            </div>
            <div className="gutterHours" style={{ height: hourHeight * 24 }}>
              {Array.from({ length: 23 }, (_, h) => (
                <span key={h} style={{ top: (h + 1) * hourHeight }}>
                  {String(h + 1).padStart(2, "0")}:00
                </span>
              ))}
              {showsToday(visibleDates) && (
                <span
                  className="gutterNow"
                  style={{ top: (now * hourHeight) / 60 }}
                >
                  {String(Math.floor(now / 60)).padStart(2, "0")}:
                  {String(now % 60).padStart(2, "0")}
                </span>
              )}
            </div>
          </div>
        )}
        {days.map((d) => {
          const timed = slots
            .filter(
              (b) =>
                day(Date.parse(b.data.start!), zone) <= d &&
                day(Date.parse(b.data.end!) - 1, zone) >= d,
            )
            .sort((a, b) => a.data.start!.localeCompare(b.data.start!));
          const timedTile = (b: Row) =>
            tile(
              b,
              localTime(b.data.start!, zone).slice(11) +
                " – " +
                localTime(b.data.end!, zone).slice(11),
            );
          return (
            <article
              key={d}
              data-date={d}
              className={d === today ? "currentDay" : ""}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                move(d);
              }}
            >
              <div className="dayhead">
                <strong>
                  {grid ? (
                    <>
                      {fmt(d, { weekday: "short" })}{" "}
                      <span className="dayNumber">
                        {fmt(d, { day: "numeric" })}
                      </span>
                    </>
                  ) : (
                    fmt(d, { month: "short", day: "numeric", weekday: "short" })
                  )}
                </strong>
                <button aria-label={t("add") + " " + d} onClick={() => add(d)}>
                  ＋
                </button>
              </div>
              <div className={grid || fixedDate ? "allDayBand" : ""}>
                {upcoming.get(d)?.map((r) => (
                  <button
                    key={"future" + r.id}
                    className="slot forecast"
                    style={calendarColor(eventColor(r))}
                    onClick={() => open(r)}
                  >
                    <small>↻ {t("forecast")}</small>
                    {r.data.title}
                  </button>
                ))}
                {tasks
                  .filter(
                    (r) =>
                      (r.data.planDate === d ||
                        (fixedDate &&
                          r.data.status === "done" &&
                          !r.data.planDate)) &&
                      !timed.some((b) => b.data.task === r.id),
                  )
                  .map((r) => tile(r, t("allDay")))}
                {tasks
                  .filter(
                    (r) =>
                      r.data.due &&
                      localTime(r.data.due, zone).slice(0, 10) === d,
                  )
                  .map((r) => tile(r, t("dueOn"), "deadlineChip"))}
              </div>
              {grid || fixedDate ? (
                <Timeline
                  now={d === today ? now : undefined}
                  date={d}
                  zone={zone}
                  blocks={timed}
                  task={taskOf}
                  color={eventColor}
                  open={(r) => open(taskOf(r))}
                  lang={lang}
                  busy={busy}
                  complete={complete}
                  add={(clock) => add(d, clock)}
                  drop={(minute) => move(d, minute)}
                  drag={setDrag}
                  commit={commit}
                  report={report}
                  resizeLabel={t("duration")}
                />
              ) : (
                timed.map(timedTile)
              )}
            </article>
          );
        })}
      </div>
      {!fixedDate && unscheduled.length > 0 && (
        <article>
          <h2>{t("unscheduled")}</h2>
          {unscheduled.map((r) => tile(r, t("task")))}
        </article>
      )}
    </section>
  );
}
