import { useEffect, useLayoutEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { accessEnabled, Apply, useReview } from "./Access";
import { Sidebar } from "./Sidebar";
import { TaskCheck } from "./TaskCheck";
import { TaskComposer } from "./TaskComposer";
import { Reminders } from "./Reminders";
import { projectColor, projectPalette } from "./projectColor";
import { Planner } from "./Planner";
import { MobileIcon } from "./MobileIcon";
import { dismissOverlay } from "./dismissOverlay";
import {
  MobileDisplay,
  MobileSheet,
  type FilterField,
  type MobileDisplayValues,
} from "./MobileWorkspace";
import {
  mobileViewsKey,
  readMobileViews,
  taskGroups,
  taskLayouts,
  taskSorts,
  type ViewPreferences,
} from "./viewOptions";
import {
  sortTasks,
  sameTaskSection,
  reorderTasks,
  completion,
  quickParse,
  rankOf,
  priorityFor,
  ranks,
} from "./workflow";
import { cloud, read, save, undo, batch } from "./api";
import {
  day,
  fresh,
  instant,
  localTime,
  prefId,
  shift,
  type Data,
  type Row,
  type Snapshot,
} from "./model";
import { interfaceLanguage, translator } from "./lang";
import "./style.css";

function suggestedEnd(
  start: string,
  duration: string | undefined,
  zone: string,
) {
  const minutes = Number(duration) || 60;
  return localTime(
    new Date(Date.parse(instant(start, zone)) + minutes * 60000).toISOString(),
    zone,
  );
}
type Notice = { key: string; id?: number; text?: string; open?: string };
type MobilePanel = "display" | "search" | "add" | "capture";
const states = ["todo", "doing", "done"],
  priorities = ["high", "normal", "low"];
const initialLang = () =>
  interfaceLanguage(
    localStorage.getItem("dayflow-language") || navigator.language,
  );
const icons: Record<string, string> = {
  today: "◷",
  inbox: "▱",
  upcoming: "◴",
  tasks: "☷",
  calendar: "▦",
  projects: "▤",
  history: "↶",
};
const mobileTabs = ["inbox", "today", "calendar"] as const;
function App() {
  const [session, setSession] = useState(cloud ? "" : "local");
  useEffect(() => {
    if (!cloud) return;
    const { data } = cloud.auth.onAuthStateChange((_event, s) =>
      setSession(s?.user.id ?? ""),
    );
    return () => data.subscription.unsubscribe();
  }, []);
  return <Workspace key={session} session={session} />;
}
function Workspace({ session }: { session: string }) {
  const [snap, setSnap] = useState<Snapshot>({ records: [], history: [] });
  const [ready, setReady] = useState(false),
    [error, err] = useState(""),
    [busy, lock] = useState(false);
  const [lang, language] = useState(initialLang),
    [page, go] = useState("today"),
    [draft, edit] = useState<Row | null>(null);
  const [quick, typeQuick] = useState(""),
    [filters, filter] = useState<Record<string, string>>({});
  const [layouts, setLayouts] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem("dayflow-layouts") || "{}");
    } catch {
      return {};
    }
  });
  const [display, setDisplay] = useState<
    Record<string, { group?: string; sort?: string }>
  >(() => {
    try {
      return JSON.parse(localStorage.getItem("dayflow-display") || "{}");
    } catch {
      return {};
    }
  });
  const [narrow, setNarrow] = useState(
    () => window.matchMedia("(max-width: 800px)").matches,
  );
  const [mobileViews, setMobileViews] = useState(readMobileViews);
  const [mobilePanel, setMobilePanel] = useState<MobilePanel | null>(null);
  const [mobileForecast, setMobileForecast] = useState(false);
  const [mobileArchived, setMobileArchived] = useState(false);
  const defaultLayout = page === "calendar" ? "calendar" : "list";
  const mobileView: ViewPreferences = {
    layout: defaultLayout,
    group: "auto",
    sort: "section",
    range: "agenda",
    ...mobileViews[page],
  };
  const layout = narrow ? mobileView.layout : layouts[page] || defaultLayout;
  const { group = "auto", sort = "section" } = narrow
    ? mobileView
    : display[page] || {};
  function changeMobileView(options: Partial<ViewPreferences>) {
    setMobileViews((views) => {
      const next = { ...views, [page]: { ...views[page], ...options } };
      localStorage.setItem(mobileViewsKey, JSON.stringify(next));
      return next;
    });
  }
  function chooseLayout(value: string) {
    const next = { ...layouts, [page]: value };
    setLayouts(next);
    localStorage.setItem("dayflow-layouts", JSON.stringify(next));
  }
  function changeDisplay(options: { group?: string; sort?: string }) {
    if (narrow) {
      changeMobileView(options);
      return;
    }
    const next = { ...display, [page]: { ...display[page], ...options } };
    setDisplay(next);
    localStorage.setItem("dayflow-display", JSON.stringify(next));
  }
  const [desktopArchived, setShowArchived] = useState(false);
  const showArchived = narrow ? mobileArchived : desktopArchived;
  const [captureKind, setCaptureKind] = useState("task");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [columnDraft, setColumnDraft] = useState("");
  useEffect(() => {
    const media = window.matchMedia("(max-width: 800px)");
    const update = () => {
      setNarrow(media.matches);
      if (!media.matches) {
        setMobilePanel(null);
        setMobileMenu(false);
      }
    };
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [folded, setFolded] = useState<string[]>([]),
    [sectionInput, setSectionInput] = useState("");
  const [sectionEdit, setSectionEdit] = useState<string | null>(null),
    [sectionName, setSectionName] = useState("");
  const [dragged, setDragged] = useState(""),
    [target, setTarget] = useState<string | null>(null),
    [landed, setLanded] = useState("");
  const [insertion, setInsertion] = useState<{
    id: string;
    after: boolean;
  } | null>(null);
  const [search, query] = useState(""),
    [mobileMenu, setMobileMenu] = useState(false);
  const t = translator(lang),
    rows = snap.records.filter((r) => r.data),
    of = (kind: string) => rows.filter((r) => r.data.kind === kind);
  const pref = rows.find((r) => r.id === prefId),
    zone = pref?.data.zone || "Europe/Berlin";
  const today = day(Date.now(), zone),
    projects = of("project"),
    tasks = of("task"),
    blocks = of("block");
  const activeProjects = projects.filter((r) => !r.data.archived);
  const archivedIds = new Set(
    projects.filter((r) => r.data.archived).map((r) => r.id),
  );
  const scheduleDates = new Map<string, string[]>();
  for (const b of blocks) {
    const id = b.data.task!;
    const date = day(Date.parse(b.data.start!), zone);
    const last = day(Date.parse(b.data.end!) - 1, zone);
    scheduleDates.set(id, [...(scheduleDates.get(id) || []), date, last]);
  }
  const datesOf = (r: Row) =>
    [
      r.data.planDate,
      r.data.due && localTime(r.data.due, zone).slice(0, 10),
      ...(scheduleDates.get(r.id) || []),
    ].filter((d): d is string => !!d);
  const doneToday = (r: Row) =>
    !!r.data.completedAt && day(Date.parse(r.data.completedAt), zone) === today;
  /** Open work whose scheduled days (or, without a schedule, the deadline) are all in the past. */
  const isOverdue = (r: Row) => {
    if (r.data.status === "done") return false;
    const plan = [r.data.planDate, ...(scheduleDates.get(r.id) || [])].filter(
      (d): d is string => !!d,
    );
    const due = r.data.due && localTime(r.data.due, zone).slice(0, 10);
    return (
      (!!due && due < today) ||
      (plan.length > 0 && plan.every((d) => d < today))
    );
  };
  const dateGroup = (r: Row) => {
    const dates = datesOf(r).sort();
    return dates.find((d) => d >= today) || dates[0] || "";
  };
  const selected = rows.find((r) => r.id === page),
    project = selected?.data.kind === "project" ? selected : null;
  const byId = (id?: string) => rows.find((r) => r.id === id);
  const format = (date: string, opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(lang, {
      ...opts,
      timeZone: date.length === 10 ? "UTC" : zone,
    }).format(new Date(date));
  const time = (iso: string) =>
    format(iso, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const dateLabel = (date: string) =>
    format(date, { month: "short", day: "numeric" });
  const relativeDay = (date: string) =>
    date === today
      ? t("today")
      : date === shift(today, 1)
        ? t("tomorrow")
        : format(date, { month: "short", day: "numeric", weekday: "short" });
  function report(e: unknown) {
    const msg = String(e);
    err(
      msg.includes("revision_conflict")
        ? "conflict"
        : msg.includes("linked_record")
          ? "linked"
          : msg.includes("invalidTime")
            ? "invalidTime"
            : "failed",
    );
  }
  async function refresh() {
    const data = await read();
    setSnap(data);
    setReady(true);
    const l = data.records.find((r) => r.id === prefId)?.data?.lang;
    if (l) {
      const current = interfaceLanguage(l);
      language(current);
      localStorage.setItem("dayflow-language", current);
    }
  }
  useEffect(() => {
    if (!session) return;
    const update = () => refresh().catch(report);
    update();
    window.addEventListener("focus", update);
    const timer = window.setInterval(() => {
      if (!document.hidden) update();
    }, 20000);
    return () => {
      window.removeEventListener("focus", update);
      window.clearInterval(timer);
    };
  }, [session]);
  useLayoutEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  }, [lang]);
  async function run(
    fn: () => Promise<unknown>,
    close = false,
    message: string | (() => Omit<Notice, "id">) = "updated",
  ) {
    if (busy) return;
    const activeEditor =
      close && narrow ? document.querySelector(".shell > .shade") : null;
    lock(true);
    err("");
    setNotice(null);
    try {
      const result = await fn();
      if (typeof result === "number") {
        const info = typeof message === "string" ? { key: message } : message();
        setNotice({
          ...info,
          id: info.key === "undone" ? undefined : result,
        });
      }
      if (close && (!activeEditor || activeEditor.isConnected)) closeEditor();
      await refresh();
      return true;
    } catch (e) {
      report(e);
    } finally {
      lock(false);
    }
  }
  const captureParsed = quickParse(quick, today, activeProjects);
  async function captureTask() {
    if (captureKind === "idea") {
      const id = await save(fresh("idea", { title: quick.trim() }));
      typeQuick("");
      captured = { key: "addedTo", text: t("inbox") };
      return id;
    }
    const d = fresh("task", {
      status: "todo",
      priority: "normal",
      duration: "60",
      planDate: page === "today" ? today : "",
      ...captureParsed.fields,
      title: captureParsed.title,
    });
    const start = captureParsed.clock
      ? instant(d.data.planDate + "T" + captureParsed.clock, zone)
      : "";
    const slot = start
      ? fresh("block", {
          task: d.id,
          start,
          end: new Date(
            Date.parse(start) + Number(d.data.duration) * 60000,
          ).toISOString(),
        })
      : undefined;
    const id = await save(d, false, slot);
    typeQuick("");
    captured = {
      key: "addedTo",
      text: byId(d.data.project)?.data.title || t("inbox"),
      open: d.id,
    };
    return id;
  }
  let captured: Omit<Notice, "id"> = { key: "updated" };
  const prefs = () => pref || { ...fresh("pref", { zone, lang }), id: prefId };
  function toggle() {
    const l = lang === "en" ? "zh" : "en";
    language(l);
    localStorage.setItem("dayflow-language", l);
    if (session && ready) {
      const p = prefs();
      void run(() => save({ ...p, data: { ...p.data, lang: l } }));
    }
  }
  function nav(p: string, f: Record<string, string> = {}) {
    go(p);
    closeMobileMenu();
    setMobilePanel(null);
    setMobileForecast(false);
    setSectionInput("");
    setSectionEdit(null);
    filter(f);
    query("");
    typeQuick("");
    setCaptureKind("task");
  }
  function closeEditor() {
    dismissOverlay(
      narrow ? document.querySelector(".shell > .shade") : null,
      () => edit(null),
    );
  }
  function closeMobileMenu(restoreFocus = false) {
    const drawer =
      narrow && mobileMenu
        ? document.querySelector<HTMLElement>("aside.expanded")
        : null;
    dismissOverlay(drawer, () => {
      setMobileMenu(false);
      if (restoreFocus)
        requestAnimationFrame(() =>
          document.querySelector<HTMLElement>(".mobileBrowse")?.focus(),
        );
    });
  }
  const addTask = () =>
    edit(
      fresh("task", {
        priority: "normal",
        duration: "60",
        status: "todo",
        project: project?.id || filters.project || "",
        planDate: page === "today" ? today : "",
      }),
    );
  function openSearch() {
    nav("tasks");
    if (narrow) setMobilePanel("search");
    else {
      requestAnimationFrame(() =>
        document.querySelector<HTMLInputElement>(".toolbarSearch")?.focus(),
      );
    }
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        !session ||
        !ready ||
        mobilePanel ||
        mobileMenu ||
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      if (e.key === "Escape" && draft) {
        closeEditor();
        return;
      }
      if (
        draft ||
        /input|textarea|select/i.test((e.target as HTMLElement).tagName)
      )
        return;
      if (e.key.toLowerCase() === "q") {
        e.preventDefault();
        addTask();
      }
      if (e.key === "/") {
        e.preventDefault();
        openSearch();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [
    session,
    draft,
    ready,
    page,
    filters.project,
    today,
    narrow,
    mobilePanel,
    mobileMenu,
  ]);
  function editor(r: Row) {
    closeMobileMenu();
    if (r.data.kind === "task") {
      edit(r);
      return;
    }
    const d = { ...r.data };
    for (const k of ["start", "end", "due"] as const)
      if (d[k]) d[k] = localTime(d[k]!, zone);
    edit({ ...r, data: d });
  }
  const filtered = sortTasks(
    tasks.filter(
      (r) =>
        (project
          ? r.data.project === project.id
          : !archivedIds.has(r.data.project || "")) &&
        (page !== "inbox" || !r.data.project) &&
        (page !== "today" ||
          (r.data.status === "done"
            ? doneToday(r) || datesOf(r).includes(today)
            : datesOf(r).some((d) => d <= today))) &&
        (page !== "upcoming" ||
          (datesOf(r).length > 0 &&
            (r.data.status !== "done" ||
              doneToday(r) ||
              dateGroup(r) >= today))) &&
        (page !== "calendar" ||
          layout === "calendar" ||
          datesOf(r).length > 0) &&
        ["project", "priority", "status"].every(
          (k) => !filters[k] || r.data[k as keyof Data] === filters[k],
        ) &&
        (!filters.tags ||
          r.data.tags
            ?.split(/[,，]/)
            .map((s) => s.trim())
            .includes(filters.tags)) &&
        [r.data.title, r.data.description, r.data.tags, r.data.place]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase()),
    ),
    blocks,
    zone,
    sort,
  );
  function canReorder(source: Row | undefined, anchor: Row) {
    return (
      !busy &&
      !project?.data.archived &&
      grouping === "section" &&
      !!source &&
      source.id !== anchor.id &&
      sameTaskSection(source, anchor)
    );
  }
  function clearDrag() {
    setDragged("");
    setTarget(null);
    setInsertion(null);
  }
  function reorder(source: Row, anchor: Row, after: boolean) {
    clearDrag();
    if (!canReorder(source, anchor)) return;
    const changes = reorderTasks(
      sortTasks(tasks, blocks, zone, sort),
      source.id,
      anchor.id,
      after,
    );
    if (!changes.length) return;
    void run(() => batch(changes), false, "tasksReordered").then((saved) => {
      if (saved) {
        changeDisplay({ sort: "manual" });
        setLanded(source.id);
      }
    });
  }
  function pointerTarget(source: Row, x: number, y: number) {
    const element = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>(".taskline[data-task-id]");
    const anchor = byId(element?.dataset.taskId);
    if (!element || !anchor || !canReorder(source, anchor)) return null;
    const box = element.getBoundingClientRect();
    return { anchor, after: y > box.top + box.height / 2 };
  }
  function completeTask(r: Row) {
    void run(
      () => batch(completion(r, blocks, zone, today)),
      false,
      r.data.status === "done"
        ? "taskReopened"
        : r.data.repeat
          ? "repeatAdvanced"
          : "taskCompleted",
    );
  }
  function toggleArchive(p: Row) {
    void run(
      () =>
        save({
          ...p,
          data: { ...p.data, archived: p.data.archived ? "" : "yes" },
        }),
      false,
      p.data.archived ? "projectRestored" : "projectArchived",
    );
  }
  function rescheduleToToday(list: Row[]) {
    const open = list.filter((r) => r.data.status !== "done");
    const ops = open.flatMap((r) => [
      { row: { ...r, data: { ...r.data, planDate: today } } },
      ...blocks
        .filter(
          (b) =>
            b.data.task === r.id &&
            day(Date.parse(b.data.start!), zone) < today,
        )
        .map((b) => {
          const start = instant(
            today + localTime(b.data.start!, zone).slice(10),
            zone,
          );
          const end = new Date(
            Date.parse(start) +
              Date.parse(b.data.end!) -
              Date.parse(b.data.start!),
          ).toISOString();
          return { row: { ...b, data: { ...b.data, start, end } } };
        }),
    ]);
    if (ops.length)
      void run(
        () => batch(ops),
        false,
        () => ({ key: "movedToToday", text: String(open.length) }),
      );
  }
  function taskLine(r: Row) {
    const d = r.data,
      segments = blocks
        .filter((b) => b.data.task === r.id)
        .sort((a, b) => a.data.start!.localeCompare(b.data.start!));
    const next =
      segments.find((b) => Date.parse(b.data.end!) > Date.now()) || segments[0];
    return (
      <div
        className={[
          "taskline",
          d.status === "done" ? "completedTask" : "",
          dragged === r.id ? "dragSource" : "",
          landed === r.id ? "dragLanded" : "",
          insertion?.id === r.id
            ? insertion.after
              ? "insertAfter"
              : "insertBefore"
            : "",
        ].join(" ")}
        key={r.id}
        data-task-id={r.id}
        draggable={!busy && !project?.data.archived}
        onDragStart={(e) => {
          e.dataTransfer.setData("text/dayflow", r.id);
          e.dataTransfer.effectAllowed = "move";
          setDragged(r.id);
          setLanded("");
          setInsertion(null);
        }}
        onDragEnd={clearDrag}
        onDragOver={(e) => {
          if (!canReorder(byId(dragged), r)) return;
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "move";
          const box = e.currentTarget.getBoundingClientRect();
          setInsertion({
            id: r.id,
            after: e.clientY > box.top + box.height / 2,
          });
          setTarget(null);
        }}
        onDragLeave={(e) => {
          if (
            !(e.relatedTarget instanceof Node) ||
            !e.currentTarget.contains(e.relatedTarget)
          )
            setInsertion((current) => (current?.id === r.id ? null : current));
        }}
        onDrop={(e) => {
          const source = byId(e.dataTransfer.getData("text/dayflow"));
          if (!canReorder(source, r)) return;
          e.preventDefault();
          e.stopPropagation();
          const box = e.currentTarget.getBoundingClientRect();
          reorder(source!, r, e.clientY > box.top + box.height / 2);
        }}
        onAnimationEnd={() => {
          if (landed === r.id) setLanded("");
        }}
      >
        {grouping === "section" && !project?.data.archived && (
          <button
            type="button"
            className="taskDragHandle"
            disabled={busy}
            aria-label={t("moveTask")}
            title={t("moveTask")}
            onDragStart={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onPointerDown={(e) => {
              if (e.button !== 0 || busy) return;
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragged(r.id);
              setLanded("");
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const hit = pointerTarget(r, e.clientX, e.clientY);
              setInsertion(
                hit ? { id: hit.anchor.id, after: hit.after } : null,
              );
            }}
            onPointerUp={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const hit = pointerTarget(r, e.clientX, e.clientY);
              e.currentTarget.releasePointerCapture(e.pointerId);
              if (hit) reorder(r, hit.anchor, hit.after);
              else clearDrag();
            }}
            onLostPointerCapture={clearDrag}
            onPointerCancel={clearDrag}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                clearDrag();
                return;
              }
              if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
              e.preventDefault();
              const siblings = filtered.filter((task) =>
                sameTaskSection(task, r),
              );
              const index = siblings.findIndex((task) => task.id === r.id);
              const anchor = siblings[index + (e.key === "ArrowUp" ? -1 : 1)];
              if (anchor) reorder(r, anchor, e.key === "ArrowDown");
            }}
          >
            <span aria-hidden="true">⠿</span>
          </button>
        )}
        <TaskCheck task={r} lang={lang} busy={busy} complete={completeTask} />
        <button className="item" onClick={() => editor(r)}>
          <strong>{d.title}</strong>
          {d.description && <small>{d.description}</small>}
          {next && (
            <small
              className={"scheduleText" + (isOverdue(r) ? " overdueText" : "")}
            >
              {dateLabel(next.data.start!)} {time(next.data.start!)}–
              {time(next.data.end!)}{" "}
              {segments.length > 1 && " +" + (segments.length - 1)}
            </small>
          )}
          <small>
            {[
              byId(d.project)?.data.title,
              byId(d.parent)?.data.title,
              d.duration && d.duration + " " + t("minutes"),
              d.place,
              d.tags,
              !next && d.planDate && dateLabel(d.planDate),
              d.repeat && t(d.repeat),
              d.due && t("dueOn") + " " + dateLabel(d.due),
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </button>
      </div>
    );
  }
  const themePicker = (
    <select
      aria-label={t("theme")}
      title={t("theme")}
      defaultValue={document.documentElement.style.colorScheme || "system"}
      onChange={({ currentTarget: { value } }) => {
        document.documentElement.style.colorScheme =
          value === "system" ? "" : value;
        localStorage.setItem("dayflow-theme", value);
      }}
    >
      <option value="system">{t("systemTheme")}</option>
      <option value="light">{t("lightTheme")}</option>
      <option value="dark">{t("darkTheme")}</option>
    </select>
  );
  const langButton = (
    <button
      className="lang"
      disabled={busy}
      aria-label={t("language")}
      title={t("switchLanguage")}
      onClick={toggle}
    >
      {t(session ? "languageLabel" : "alternateLanguage")}
    </button>
  );
  const review = useReview(lang, session);
  const settingButtons = (
    <>
      {themePicker} {langButton}{" "}
      <button onClick={() => editor(prefs())}>{t("pref")}</button>{" "}
      {review?.button}
      {cloud && (
        <button onClick={() => cloud!.auth.signOut()}>{t("logout")}</button>
      )}
    </>
  );
  if (!session)
    return (
      <main className="login">
        <div className="dialoghead">
          <h1>DayFlow</h1>
          {langButton}
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const { error } = await cloud!.auth.signInWithPassword({
              email: String(f.get("email")),
              password: String(f.get("password")),
            });
            err(error ? "failed" : "");
          }}
        >
          <label>
            {t("email")}
            <input required name="email" type="email" />
          </label>
          <label>
            {t("password")}
            <input required name="password" type="password" />
          </label>
          <button className="primary">{t("login")}</button>
        </form>
        {error && t(error)}
        {accessEnabled && <Apply lang={lang} />}
      </main>
    );
  const scoped = project
    ? tasks.filter((r) => r.data.project === project.id)
    : tasks;
  const active = project ? "projects" : selected ? "tasks" : page;
  const taskView =
    ["tasks", "today", "upcoming", "calendar", "inbox"].includes(page) ||
    Boolean(selected && selected.data.kind !== "pref");
  const hasFilters = Boolean(search || Object.values(filters).some(Boolean));
  const filterFields: FilterField[] = ["project", "status", "priority"]
    .filter((key) => key !== "project" || (!project && page !== "inbox"))
    .map((key) => ({
      key,
      options:
        key === "project"
          ? projects.map((r) => [r.id, r.data.title])
          : (key === "status" ? states : priorities).map((value) => [
              value,
              t(value),
            ]),
    }));
  function clearFilters() {
    query("");
    filter({});
  }
  function saveView(filtersToSave: Record<string, string>) {
    const open = () =>
      edit(
        fresh("view", {
          ...filtersToSave,
          project: project?.id || filtersToSave.project,
        }),
      );
    if (mobilePanel) closeMobilePanel(open);
    else open();
  }
  function applyMobileDisplay(options: MobileDisplayValues) {
    if (page === "projects") setMobileArchived(options.archived);
    else {
      changeMobileView(options.view);
      filter(options.filters);
      query(options.search);
      setMobileForecast(options.forecast);
    }
    closeMobilePanel();
  }
  function closeMobilePanel(
    next?: () => void,
    sheet = document.querySelector<HTMLDialogElement>(".mobileSheet[open]"),
  ) {
    const trigger =
      mobilePanel === "display" || mobilePanel === "search"
        ? ".mobileDisplayTrigger"
        : ".fab";
    dismissOverlay(sheet, () => {
      setMobilePanel(null);
      if (next) next();
      else
        requestAnimationFrame(() =>
          document.querySelector<HTMLElement>(trigger)?.focus(),
        );
    });
  }
  const openBlock = (date = today) =>
    edit(
      fresh("block", {
        task: filtered[0]?.id,
        start: date + "T09:00",
        end: suggestedEnd(date + "T09:00", filtered[0]?.data.duration, zone),
      }),
    );
  const grouping =
    group === "auto"
      ? (page === "calendar" && layout !== "calendar") ||
        page === "upcoming" ||
        (page === "today" && layout === "list")
        ? "date"
        : layout === "board" && !project
          ? "status"
          : "section"
      : group;
  const groupOf = (r: Row) =>
    grouping === "date"
      ? page === "today"
        ? isOverdue(r)
          ? "overdue"
          : today
        : page === "upcoming" && isOverdue(r)
          ? "overdue"
          : page === "upcoming" && dateGroup(r) < today
            ? today
            : dateGroup(r)
      : grouping === "status"
        ? r.data.status || "todo"
        : grouping === "priority"
          ? rankOf(r.data)
          : r.data.section || "";
  const sections = project
    ? [
        ...new Set([
          ...(project.data.sections || "").split("\n"),
          ...scoped.map((r) => r.data.section || ""),
        ]),
      ].filter(Boolean)
    : [];
  function saveSections(next: string[], from?: string, to?: string) {
    if (!project) return;
    return run(async () => {
      const id = await batch([
        {
          row: {
            ...project,
            data: { ...project.data, sections: next.join("\n") },
          },
        },
        ...scoped
          .filter((r) => from && r.data.section === from)
          .map((r) => ({ row: { ...r, data: { ...r.data, section: to } } })),
      ]);
      setSectionEdit(null);
      setSectionInput("");
      return id;
    });
  }
  const groups =
    grouping === "date"
      ? [...new Set(filtered.map(groupOf))].sort((a, b) =>
          a === "overdue" ? -1 : b === "overdue" ? 1 : a.localeCompare(b),
        )
      : grouping === "status"
        ? states
        : grouping === "priority"
          ? ranks
          : [...new Set(["", ...sections, ...filtered.map(groupOf)])];
  const groupData = (g: string) =>
    grouping === "date"
      ? { planDate: g === "overdue" ? today : g }
      : grouping === "priority"
        ? { rank: g, priority: priorityFor(g) }
        : grouping === "status"
          ? { status: g }
          : { section: g };
  function planner(scope: Row[]) {
    return (
      <Planner
        tasks={scope}
        projects={projects}
        fixedDate={page === "today" ? today : undefined}
        mobileOptions={
          narrow
            ? { range: mobileView.range, forecast: mobileForecast }
            : undefined
        }
        blocks={blocks}
        zone={zone}
        lang={lang}
        open={editor}
        busy={busy}
        complete={completeTask}
        add={(date, clock) =>
          edit(
            fresh("task", {
              planDate: date,
              start: clock ? date + "T" + clock : "",
              project: project?.id || filters.project || "",
              status: "todo",
              priority: "low",
              duration: "30",
            }),
          )
        }
        schedule={(r) =>
          edit(
            fresh("block", {
              task: r.id,
              start: today + "T09:00",
              end: suggestedEnd(today + "T09:00", r.data.duration, zone),
            }),
          )
        }
        commit={(r, related) =>
          run(() =>
            batch([r, ...(related ? [related] : [])].map((row) => ({ row }))),
          )
        }
        report={report}
      />
    );
  }
  const canCapture = page === "inbox" || page === "today";
  const canAddBlock = layout === "calendar" && filtered.length > 0;
  const createProject = () => edit(fresh("project", { status: "doing" }));
  function mobileAdd() {
    if (page === "projects") createProject();
    else if (canCapture || canAddBlock) setMobilePanel("add");
    else addTask();
  }
  const captureForm = (
    <form
      className="capture"
      onSubmit={(e) => {
        e.preventDefault();
        const sheet =
          e.currentTarget.closest<HTMLDialogElement>(".mobileSheet");
        if (quick.trim() && (captureKind === "idea" || captureParsed.title))
          void run(captureTask, false, () => captured).then((saved) => {
            if (saved && sheet?.isConnected) closeMobilePanel(undefined, sheet);
          });
      }}
    >
      <div className="captureBody">
        <input
          aria-label={t("captureInput")}
          placeholder={t(captureKind === "task" ? "captureHint" : "quick")}
          value={quick}
          onChange={(e) => typeQuick(e.target.value)}
        />
        {quick.trim() && captureKind === "task" && (
          <div className="capturePreview" aria-live="polite">
            {[
              "# " +
                (byId(captureParsed.fields.project)?.data.title || t("inbox")),
              (captureParsed.fields.planDate || page === "today") &&
                "▦ " +
                  relativeDay(captureParsed.fields.planDate || today) +
                  (captureParsed.clock ? " " + captureParsed.clock : ""),
              captureParsed.fields.duration &&
                "◷ " + captureParsed.fields.duration + " " + t("minutes"),
              captureParsed.fields.rank &&
                "⚑ " + captureParsed.fields.rank.toUpperCase(),
              captureParsed.fields.repeat &&
                "↻ " + t(captureParsed.fields.repeat),
              captureParsed.fields.due &&
                t("dueOn") + " " + dateLabel(captureParsed.fields.due),
              captureParsed.fields.tags && "@ " + captureParsed.fields.tags,
            ]
              .filter(Boolean)
              .map((chip) => (
                <span
                  key={String(chip)}
                  className={
                    "chip" +
                    (String(chip).startsWith("⚑ P")
                      ? " " + captureParsed.fields.rank
                      : "")
                  }
                >
                  {chip}
                </span>
              ))}
            {!captureParsed.title && (
              <span className="chip warn">{t("titleRequired")}</span>
            )}
          </div>
        )}
      </div>
      {(page === "inbox" || narrow) && (
        <select
          aria-label={t("captureType")}
          value={captureKind}
          onChange={(e) => setCaptureKind(e.target.value)}
        >
          <option value="task">{t("task")}</option>
          <option value="idea">{t("idea")}</option>
        </select>
      )}
      <button
        className="primary"
        disabled={
          busy ||
          !quick.trim() ||
          (captureKind === "task" && !captureParsed.title)
        }
      >
        {t(captureKind === "task" ? "quickAdd" : "capture")} ↵
      </button>
    </form>
  );
  return (
    <div className="shell">
      {review?.panel}
      <Sidebar
        narrow={narrow}
        mobileOpen={mobileMenu}
        setMobileOpen={(open) => {
          if (open) setMobileMenu(true);
          else closeMobileMenu(true);
        }}
        lang={lang}
      >
        <button
          className="sideAdd"
          disabled={!ready || busy}
          onClick={() => {
            closeMobileMenu();
            addTask();
          }}
        >
          <i aria-hidden="true">＋</i>
          {t("quickAdd")}
          <kbd>Q</kbd>
        </button>
        <button className="sideSearch" onClick={openSearch}>
          <i aria-hidden="true">⌕</i>
          {t("search")}
          <kbd>/</kbd>
        </button>
        <small>{t("workspace")}</small>
        <nav>
          {Object.keys(icons).map((p) => (
            <button
              key={p}
              className={active === p ? "sel" : ""}
              aria-current={active === p ? "page" : undefined}
              onClick={() => nav(p)}
            >
              <i aria-hidden="true">{icons[p]}</i>
              {t(p)}
              {["today", "inbox", "upcoming"].includes(p) && (
                <span className="navCount" aria-hidden="true">
                  {tasks.filter(
                    (r) =>
                      r.data.status !== "done" &&
                      !archivedIds.has(r.data.project || "") &&
                      (p === "inbox"
                        ? !r.data.project
                        : datesOf(r).some((d) =>
                            p === "today" ? d <= today : !!d,
                          )),
                  ).length + (p === "inbox" ? of("idea").length : 0) || ""}
                </span>
              )}
            </button>
          ))}
        </nav>
        <details className="sideProjects" open>
          <summary>{t("projects")}</summary>
          {activeProjects.map((p) => (
            <div
              className={"sideProjectRow" + (p.id === page ? " sel" : "")}
              key={p.id}
            >
              <button
                className="sideProjectLink"
                aria-current={p.id === page ? "page" : undefined}
                onClick={() => nav(p.id)}
              >
                <span
                  className="projectDot"
                  aria-hidden="true"
                  style={{ background: projectColor(p) }}
                />
                <span className="projectName">{p.data.title}</span>
                <span className="projectTaskCount" aria-hidden="true">
                  {
                    tasks.filter(
                      (r) =>
                        r.data.project === p.id && r.data.status !== "done",
                    ).length
                  }
                </span>
              </button>
              <button
                className="sideProjectEdit"
                aria-label={t("editProject") + " · " + p.data.title}
                title={t("editProject")}
                onClick={() => editor(p)}
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  aria-hidden="true"
                >
                  <path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15Z" />
                </svg>
              </button>
            </div>
          ))}
        </details>
        <small>{t("views")}</small>
        {of("view").map((r) => (
          <button
            key={r.id}
            className="saved"
            onClick={() => {
              nav(
                r.id,
                Object.fromEntries(
                  ["project", "priority", "status", "tags"].map((k) => [
                    k,
                    r.data[k as keyof Data] || "",
                  ]),
                ),
              );
            }}
          >
            ◇ {r.data.title}
          </button>
        ))}
        {narrow && <div className="sideSettings">{settingButtons}</div>}
        <footer>
          <span className="dot" /> {t(cloud ? "cloud" : "local")}
        </footer>
      </Sidebar>
      <main inert={narrow && (mobileMenu || Boolean(draft))}>
        {!narrow && (
          <header>
            <span>
              DayFlow　/　{t(active)}
              {project && <>　/　{project.data.title}</>}
            </span>
            <div>{settingButtons}</div>
          </header>
        )}
        <Reminders
          rows={rows.filter((r) => !archivedIds.has(r.data.project || ""))}
          zone={zone}
          lang={lang}
          open={editor}
        />
        <section className="heading">
          <div>
            {(!narrow || page === "today") && (
              <small>
                {format(today, {
                  weekday: "long",
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}
              </small>
            )}
            <h1>{selected?.data.title || t(page)}</h1>
            {page === "today" && ready && (
              <p className="daySummary">
                <span>
                  ✓{" "}
                  {t("openCount").replace(
                    "{n}",
                    String(
                      filtered.filter((r) => r.data.status !== "done").length,
                    ),
                  )}
                </span>
                <span>
                  ◷{" "}
                  {t("hoursPlanned").replace(
                    "{h}",
                    String(
                      Math.round(
                        filtered
                          .filter((r) => r.data.status !== "done")
                          .reduce(
                            (sum, r) => sum + (Number(r.data.duration) || 0),
                            0,
                          ) / 6,
                      ) / 10,
                    ),
                  )}
                </span>
              </p>
            )}
          </div>
          {narrow && ready && (taskView || page === "projects") && (
            <button
              className="mobileDisplayTrigger"
              type="button"
              aria-label={t("displayOptions")}
              title={t("displayOptions")}
              aria-haspopup="dialog"
              data-filtered={page === "projects" ? showArchived : hasFilters}
              onClick={() => setMobilePanel("display")}
            >
              <MobileIcon name="display" size={21} />
            </button>
          )}
          {!narrow && page !== "history" && !project?.data.archived && (
            <button
              className="primary"
              disabled={!ready}
              onClick={
                page === "projects"
                  ? createProject
                  : canAddBlock
                    ? () => openBlock()
                    : addTask
              }
            >
              ＋{" "}
              {t(
                page === "projects"
                  ? "newProject"
                  : canAddBlock
                    ? "newBlock"
                    : "add",
              )}
            </button>
          )}
        </section>
        {!narrow && ready && taskView && (
          <div className="projectLayouts" role="group" aria-label={t("layout")}>
            {taskLayouts.map((l) => (
              <button
                type="button"
                key={l}
                aria-pressed={layout === l}
                onClick={() => chooseLayout(l)}
              >
                {t(l)}
              </button>
            ))}
          </div>
        )}
        {notice && (
          <div className="saveNotice" role="status">
            <span>✓ {t(notice.key).replace("{x}", notice.text || "")}</span>
            {notice.open && byId(notice.open) && (
              <button
                onClick={() => {
                  editor(byId(notice.open)!);
                  setNotice(null);
                }}
              >
                {t("open")}
              </button>
            )}
            {notice.id !== undefined && (
              <button
                disabled={busy}
                onClick={() => {
                  const id = notice.id!;
                  void run(async () => {
                    await undo(id);
                    setNotice({ key: "undone" });
                  });
                }}
              >
                {t("undo")}
              </button>
            )}
            <button aria-label={t("dismiss")} onClick={() => setNotice(null)}>
              ×
            </button>
          </div>
        )}
        {error && mobilePanel !== "capture" && (
          <p role="alert">
            {t(error)}{" "}
            <button onClick={() => run(async () => {})}>{t("retry")}</button>
          </p>
        )}
        {!ready ? (
          <p>{t("loading")}</p>
        ) : (
          <>
            {!narrow && canCapture && captureForm}
            {page === "inbox" && of("idea").length > 0 && (
              <article className="ideaList">
                <h2>{t("ideasToProcess")}</h2>
                {of("idea").length
                  ? of("idea").map((r) => (
                      <div className="taskline" key={r.id}>
                        <button className="item" onClick={() => editor(r)}>
                          {r.data.title}
                        </button>
                        <button
                          onClick={() =>
                            edit({
                              ...r,
                              data: {
                                ...r.data,
                                kind: "task",
                                duration: "60",
                                status: "todo",
                                priority: "normal",
                              },
                            })
                          }
                        >
                          {t("convert")}
                        </button>
                      </div>
                    ))
                  : !tasks.some(
                      (r) => !r.data.project && r.data.status !== "done",
                    ) && t("empty")}
              </article>
            )}
            {page === "projects" && (
              <>
                {!narrow && (
                  <label className="inline">
                    <input
                      type="checkbox"
                      checked={showArchived}
                      onChange={(e) => setShowArchived(e.target.checked)}
                    />
                    {t("archivedProjects")}
                  </label>
                )}
                {narrow && showArchived && (
                  <div className="filterSummary">
                    <span>{t("archivedProjects")}</span>
                    <button onClick={() => setMobileArchived(false)}>
                      {t("clearFilters")}
                    </button>
                  </div>
                )}
                <div className="grid">
                  {(showArchived
                    ? projects.filter((r) => r.data.archived)
                    : activeProjects
                  ).map((r) => (
                    <article className="projectCard" key={r.id}>
                      <button
                        className="projectCardOpen"
                        onClick={() => nav(r.id)}
                      >
                        <span
                          className="projectDot"
                          aria-hidden="true"
                          style={{ background: projectColor(r) }}
                        />
                        <h2>{r.data.title}</h2>
                        {r.data.goal && <p>{r.data.goal}</p>}
                        <small>
                          {tasks.filter((s) => s.data.project === r.id).length}{" "}
                          {t("task")}
                        </small>
                      </button>
                      <div className="projectCardActions">
                        <button onClick={() => editor(r)}>{t("edit")}</button>
                        <button
                          disabled={busy}
                          onClick={() => {
                            if (
                              r.data.archived ||
                              window.confirm(
                                t("archiveConfirm").replace(
                                  "{x}",
                                  r.data.title,
                                ),
                              )
                            )
                              toggleArchive(r);
                          }}
                        >
                          {t(
                            r.data.archived
                              ? "restoreProject"
                              : "archiveProject",
                          )}
                        </button>
                      </div>
                    </article>
                  ))}
                  {!(showArchived
                    ? projects.length - activeProjects.length
                    : activeProjects.length) && <article>{t("empty")}</article>}
                </div>
              </>
            )}
            {project?.data.archived && (
              <p className="archivedProjectNotice">
                {t("archivedNotice")}{" "}
                <button disabled={busy} onClick={() => toggleArchive(project)}>
                  {t("restoreProject")}
                </button>
              </p>
            )}
            {selected?.data.kind === "view" && (
              <button onClick={() => editor(selected)}>{t("edit")}</button>
            )}
            {taskView && (
              <>
                {!narrow && (
                  <div className="toolbar">
                    <div
                      className="toolbarControls"
                      role="group"
                      aria-label={t("viewOptions")}
                    >
                      {filterFields.map(({ key: k, options }) => (
                        <select
                          aria-label={t(k)}
                          className={"filterSelect " + k}
                          key={k}
                          value={filters[k] || ""}
                          onChange={(e) =>
                            filter({ ...filters, [k]: e.target.value })
                          }
                        >
                          <option value="">
                            {t(k)} · {t("all")}
                          </option>
                          {options.map(([v, l]) => (
                            <option key={v} value={v}>
                              {l}
                            </option>
                          ))}
                        </select>
                      ))}
                      <input
                        className="tagFilter"
                        aria-label={t("tag")}
                        placeholder={t("tag")}
                        value={filters.tags || ""}
                        onChange={(e) =>
                          filter({ ...filters, tags: e.target.value })
                        }
                      />
                      <button onClick={() => saveView(filters)}>
                        {t("view")}
                      </button>
                      <select
                        className="sortSelect"
                        aria-label={t("sort")}
                        value={sort}
                        onChange={(e) =>
                          changeDisplay({ sort: e.target.value })
                        }
                      >
                        {taskSorts.map((l) => (
                          <option key={l} value={l}>
                            {t(l === "section" ? "timePrioritySort" : l)}
                          </option>
                        ))}
                      </select>
                      <select
                        className="groupSelect"
                        aria-label={t("group")}
                        value={group}
                        onChange={(e) =>
                          changeDisplay({ group: e.target.value })
                        }
                      >
                        {taskGroups.map((k) => (
                          <option key={k} value={k}>
                            {t(k)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <span className="resultCount">
                      {filtered.length} {t("taskCount")}
                    </span>
                    <input
                      className="toolbarSearch"
                      placeholder={t("search")}
                      aria-label={t("search")}
                      value={search}
                      onChange={(e) => query(e.target.value)}
                    />
                  </div>
                )}
                {hasFilters && (
                  <div className="filterSummary">
                    <span>
                      {t("filteredResults")}
                      {search ? ` · “${search}”` : ""}
                    </span>
                    <button onClick={clearFilters}>{t("clearFilters")}</button>
                  </div>
                )}
                {filtered.length === 0 &&
                  layout !== "calendar" &&
                  ((narrow && hasFilters) ||
                    !(page === "inbox" && of("idea").length)) && (
                    <div className="emptyState">
                      <span className="emptyIcon" aria-hidden="true">
                        {hasFilters ? "⌕" : page === "today" ? "☀" : "✓"}
                      </span>
                      <h2>
                        {t(
                          hasFilters
                            ? "noMatches"
                            : page === "today"
                              ? "todayClear"
                              : page === "upcoming"
                                ? "futureClear"
                                : "startHere",
                        )}
                      </h2>
                      <p>
                        {t(
                          hasFilters
                            ? "adjustFilters"
                            : page === "today"
                              ? "todayClearHint"
                              : "startHereHint",
                        )}
                      </p>
                      {!narrow &&
                        (hasFilters ? (
                          <button onClick={clearFilters}>
                            {t("clearFilters")}
                          </button>
                        ) : (
                          !project?.data.archived && (
                            <button onClick={addTask}>
                              ＋ {t("quickAdd")}
                            </button>
                          )
                        ))}
                    </div>
                  )}
                {project && !project.data.archived && (
                  <details className="sectionManager" key={project.id}>
                    <summary>{t("manageSections")}</summary>
                    {sections.map((name, index) => (
                      <div className="sectionManagerRow" key={name}>
                        {sectionEdit === name ? (
                          <form
                            className="sectionForm"
                            onSubmit={(e) => {
                              e.preventDefault();
                              const next = sectionName.trim();
                              if (
                                next &&
                                next !== name &&
                                !sections.includes(next)
                              )
                                void saveSections(
                                  sections.map((s) => (s === name ? next : s)),
                                  name,
                                  next,
                                );
                            }}
                          >
                            <input
                              aria-label={t("renameSection")}
                              value={sectionName}
                              onChange={(e) => setSectionName(e.target.value)}
                              autoFocus
                            />
                            <button
                              disabled={
                                busy ||
                                !sectionName.trim() ||
                                sections.includes(sectionName.trim())
                              }
                            >
                              {t("save")}
                            </button>
                            <button
                              type="button"
                              onClick={() => setSectionEdit(null)}
                            >
                              {t("cancel")}
                            </button>
                          </form>
                        ) : (
                          <>
                            <strong>{name}</strong>
                            <button
                              disabled={busy}
                              onClick={() => {
                                setSectionEdit(name);
                                setSectionName(name);
                              }}
                            >
                              {t("renameSection")}
                            </button>
                            {[-1, 1].map((offset) => (
                              <button
                                key={offset}
                                type="button"
                                disabled={busy || !sections[index + offset]}
                                aria-label={t(
                                  offset < 0
                                    ? "moveSectionUp"
                                    : "moveSectionDown",
                                )}
                                onClick={() => {
                                  const next = [...sections];
                                  [next[index], next[index + offset]] = [
                                    next[index + offset],
                                    next[index],
                                  ];
                                  void saveSections(next);
                                }}
                              >
                                {offset < 0 ? "↑" : "↓"}
                              </button>
                            ))}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                saveSections(
                                  sections.filter((s) => s !== name),
                                  name,
                                  "",
                                )
                              }
                            >
                              {t("removeSection")}
                            </button>
                          </>
                        )}
                      </div>
                    ))}
                    <form
                      className="sectionForm"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const name = sectionInput.trim();
                        if (name && !sections.includes(name))
                          void saveSections([...sections, name]);
                      }}
                    >
                      <input
                        aria-label={t("newSection")}
                        placeholder={t("newSection")}
                        value={sectionInput}
                        onChange={(e) => setSectionInput(e.target.value)}
                      />
                      <button
                        disabled={
                          busy ||
                          !sectionInput.trim() ||
                          sections.includes(sectionInput.trim())
                        }
                      >
                        ＋
                      </button>
                    </form>
                  </details>
                )}
                {layout === "table" ? (
                  <div className="tableWrap">
                    <table>
                      <thead>
                        <tr>
                          {[
                            "task",
                            "section",
                            "priority",
                            "planDate",
                            "due",
                            "status",
                          ].map((k) => (
                            <th key={k}>{t(k)}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.map((r) => (
                          <tr
                            key={r.id}
                            className={
                              r.data.status === "done" ? "completedTask" : ""
                            }
                            onClick={(e) => {
                              if (
                                !(e.target as HTMLElement).closest(
                                  "button, a, input, select, textarea",
                                )
                              )
                                editor(r);
                            }}
                          >
                            <td>
                              <div className="tableTask">
                                <TaskCheck
                                  task={r}
                                  lang={lang}
                                  busy={busy}
                                  complete={completeTask}
                                />
                                <button
                                  className="taskTitleButton"
                                  onClick={() => editor(r)}
                                >
                                  {r.data.title}
                                </button>
                              </div>
                            </td>
                            <td>{r.data.section}</td>
                            <td>{rankOf(r.data).toUpperCase()}</td>
                            <td>
                              {r.data.planDate ||
                                blocks
                                  .find((b) => b.data.task === r.id)
                                  ?.data.start?.slice(0, 10)}
                            </td>
                            <td>{r.data.due && dateLabel(r.data.due)}</td>
                            <td>{t(r.data.status || "todo")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : layout === "calendar" ? (
                  planner(filtered)
                ) : (
                  <div
                    className={
                      layout === "board" ? "board kanban" : "taskGroups"
                    }
                  >
                    {(filtered.length || project || layout === "board"
                      ? groups
                      : []
                    ).map((g) => {
                      const list = filtered.filter((r) => groupOf(r) === g);
                      function tree(r: Row, level = 0): React.ReactNode {
                        const children = list.filter(
                          (c) => c.data.parent === r.id,
                        );
                        return (
                          <div
                            key={r.id}
                            style={{ marginInlineStart: level ? 16 : 0 }}
                          >
                            {taskLine(r)}
                            {children.length > 0 && (
                              <button
                                className="disclose"
                                onClick={() =>
                                  setFolded(
                                    folded.includes(r.id)
                                      ? folded.filter((id) => id !== r.id)
                                      : [...folded, r.id],
                                  )
                                }
                              >
                                {folded.includes(r.id) ? "▸" : "▾"}{" "}
                                {children.length} {t("subtasks")}
                              </button>
                            )}
                            {!folded.includes(r.id) &&
                              children.map((c) => tree(c, level + 1))}
                          </div>
                        );
                      }
                      return (
                        <article
                          key={g}
                          className={target === g ? "dropTarget" : undefined}
                          onDragOver={(e) => {
                            const task = byId(dragged);
                            if (
                              !busy &&
                              task &&
                              grouping !== "date" &&
                              groupOf(task) !== g
                            ) {
                              e.preventDefault();
                              e.dataTransfer.dropEffect = "move";
                              setTarget(g);
                              setInsertion(null);
                            } else setTarget(null);
                          }}
                          onDragLeave={(e) => {
                            if (
                              !(e.relatedTarget instanceof Node) ||
                              !e.currentTarget.contains(e.relatedTarget)
                            )
                              setTarget((current) =>
                                current === g ? null : current,
                              );
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const r = byId(
                              e.dataTransfer.getData("text/dayflow"),
                            );
                            clearDrag();
                            if (
                              r?.data.kind === "task" &&
                              grouping !== "date" &&
                              groupOf(r) !== g
                            )
                              void run(async () => {
                                await save({
                                  ...r,
                                  data: {
                                    ...r.data,
                                    ...groupData(g),
                                    ...(grouping === "section"
                                      ? { position: undefined }
                                      : {}),
                                  },
                                });
                              }).then((saved) => {
                                if (saved) setLanded(r.id);
                              });
                          }}
                        >
                          <h2>
                            {grouping === "date"
                              ? g === "overdue"
                                ? t("overdue")
                                : g === today
                                  ? t("today")
                                  : dateLabel(g)
                              : grouping === "status"
                                ? t(g)
                                : g || t("noSection")}{" "}
                            <small>{list.length}</small>
                          </h2>
                          {grouping === "date" &&
                            g === "overdue" &&
                            list.some((r) => r.data.status !== "done") && (
                              <button
                                className="groupAction"
                                disabled={busy}
                                onClick={() => rescheduleToToday(list)}
                              >
                                {t("rescheduleToday")}
                              </button>
                            )}
                          {list
                            .filter(
                              (r) => !list.some((c) => c.id === r.data.parent),
                            )
                            .map((r) => tree(r))}
                          {target === g && (
                            <div className="dropHint" aria-hidden="true">
                              {t("dropHere")}
                            </div>
                          )}
                          {!project?.data.archived && g !== "overdue" && (
                            <button
                              className="addInline"
                              onClick={() =>
                                edit(
                                  fresh("task", {
                                    project:
                                      project?.id || filters.project || "",
                                    status: "todo",
                                    duration: "60",
                                    priority: "low",
                                    rank: "p4",
                                    planDate: page === "today" ? today : "",
                                    ...groupData(g),
                                  }),
                                )
                              }
                            >
                              ＋ {t("task")}
                            </button>
                          )}
                        </article>
                      );
                    })}
                    {project &&
                      layout === "board" &&
                      grouping === "section" &&
                      !project.data.archived && (
                        <article className="addSectionColumn">
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const name = columnDraft.trim();
                              if (name && !sections.includes(name))
                                void saveSections([...sections, name])?.then(
                                  () => setColumnDraft(""),
                                );
                            }}
                          >
                            <input
                              aria-label={t("sectionName")}
                              placeholder={"＋ " + t("newSection")}
                              value={columnDraft}
                              onChange={(e) => setColumnDraft(e.target.value)}
                            />
                          </form>
                        </article>
                      )}
                  </div>
                )}
              </>
            )}
            {page === "history" && (
              <article>
                {snap.history
                  .filter((h) => !h.reverses)
                  .map((h) => (
                    <div className="taskline" key={h.id}>
                      <div className="item">
                        <strong>
                          {h.items.map((item, i) => (
                            <span key={i} style={{ display: "block" }}>
                              {t(item.action)} ·{" "}
                              {t(
                                item.kind === "project"
                                  ? "projects"
                                  : item.kind === "view"
                                    ? "views"
                                    : item.kind,
                              )}{" "}
                              {item.title}{" "}
                              {item.action === "edited" &&
                                item.fields.map((f) => t(f)).join("、")}
                            </span>
                          ))}
                        </strong>
                        <small>
                          {dateLabel(h.at)} {time(h.at)}{" "}
                          {h.reverses
                            ? " · " + t("reversal") + " #" + h.reverses
                            : ""}
                        </small>
                      </div>
                      <button
                        disabled={busy || h.undone}
                        onClick={() => run(() => undo(h.id), false, "undone")}
                      >
                        {t(h.undone ? "undone" : "undo")}
                      </button>
                    </div>
                  ))}
                {!snap.history.length && t("empty")}
              </article>
            )}
          </>
        )}
      </main>
      {narrow && (
        <nav
          className="mobileTabs"
          aria-label={t("mobileNavigation")}
          inert={mobileMenu || Boolean(draft)}
        >
          {mobileTabs.map((tab) => (
            <button
              key={tab}
              type="button"
              aria-current={page === tab ? "page" : undefined}
              onClick={() => {
                if (page !== tab) nav(tab);
              }}
            >
              <MobileIcon name={tab} />
              {t(tab)}
            </button>
          ))}
          <button
            className="mobileBrowse"
            type="button"
            aria-current={
              !mobileTabs.some((tab) => tab === page) ? "page" : undefined
            }
            aria-expanded={mobileMenu}
            aria-controls="workspace-sidebar"
            aria-haspopup="dialog"
            onClick={() => setMobileMenu(true)}
          >
            <MobileIcon name="browse" />
            {t("browse")}
          </button>
        </nav>
      )}
      {narrow &&
        ready &&
        !draft &&
        !mobileMenu &&
        page !== "history" &&
        !project?.data.archived && (
          <button
            className="fab"
            type="button"
            aria-label={t(
              page === "projects"
                ? "newProject"
                : canCapture || canAddBlock
                  ? "createMenu"
                  : "quickAdd",
            )}
            aria-haspopup={canCapture || canAddBlock ? "dialog" : undefined}
            onClick={mobileAdd}
          >
            <MobileIcon name="add" size={25} />
          </button>
        )}
      {narrow && (mobilePanel === "display" || mobilePanel === "search") && (
        <MobileDisplay
          key={page}
          lang={lang}
          initial={{
            view: mobileView,
            filters,
            search,
            forecast: mobileForecast,
            archived: mobileArchived,
          }}
          overview={page === "projects"}
          fixedDate={page === "today"}
          focusSearch={mobilePanel === "search"}
          fields={filterFields}
          close={closeMobilePanel}
          apply={applyMobileDisplay}
          saveView={saveView}
        />
      )}
      {narrow && (mobilePanel === "add" || mobilePanel === "capture") && (
        <MobileSheet
          key="create"
          title={t(mobilePanel === "capture" ? "captureInput" : "createMenu")}
          close={closeMobilePanel}
          closeLabel={t("cancel")}
          focus={mobilePanel === "capture" ? ".captureBody input" : undefined}
        >
          {mobilePanel === "capture" ? (
            <div className="sheetBody mobileCaptureBody" key="capture">
              {captureForm}
              {error && <p role="alert">{t(error)}</p>}
            </div>
          ) : (
            <div className="sheetBody mobileAddActions" key="add">
              <button type="button" onClick={() => closeMobilePanel(addTask)}>
                <MobileIcon name="add" size={20} />
                {t("quickAdd")}
              </button>
              {canCapture && (
                <button type="button" onClick={() => setMobilePanel("capture")}>
                  <MobileIcon name="capture" size={20} />
                  {t("captureInput")}
                </button>
              )}
              {canAddBlock && (
                <button
                  type="button"
                  onClick={() => closeMobilePanel(() => openBlock())}
                >
                  <MobileIcon name="clock" size={20} />
                  {t("newBlock")}
                </button>
              )}
            </div>
          )}
        </MobileSheet>
      )}
      {draft?.data.kind === "task" && (
        <TaskComposer
          key={draft.id}
          row={draft}
          rows={rows}
          zone={zone}
          lang={lang}
          busy={busy}
          error={error}
          close={() => {
            closeEditor();
            err("");
          }}
          commit={(ops) =>
            run(
              () => batch(ops),
              true,
              () =>
                ops[0]?.archive
                  ? { key: "archivedNotice" }
                  : ops[0]?.row.revision === 0
                    ? {
                        key: "addedTo",
                        text:
                          byId(ops[0].row.data.project)?.data.title ||
                          t("inbox"),
                        open: ops[0].row.id,
                      }
                    : { key: "updated" },
            )
          }
          report={report}
        />
      )}
      {draft && draft.data.kind !== "task" && (
        <Editor
          key={draft.id + draft.data.kind}
          row={draft}
          rows={
            draft.data.kind === "block" && project
              ? rows.filter(
                  (r) =>
                    r.data.kind !== "task" || r.data.project === project.id,
                )
              : rows
          }
          lang={lang}
          zone={zone}
          busy={busy}
          error={error}
          close={() => {
            closeEditor();
            err("");
          }}
          submit={async (r, archive, block) => {
            await run(
              async () => {
                const id = await save(r, archive, block);
                if (!archive && r.id === page && r.data.kind === "view")
                  filter(
                    Object.fromEntries(
                      ["project", "priority", "status", "tags"].map((k) => [
                        k,
                        r.data[k as keyof Data] || "",
                      ]),
                    ),
                  );
                if (archive && page === r.id) nav("tasks");
                return id;
              },
              true,
              archive ? "archivedNotice" : "updated",
            );
          }}
          report={report}
        />
      )}
    </div>
  );
}
type EditorProps = {
  row: Row;
  rows: Row[];
  lang: string;
  zone: string;
  busy: boolean;
  error: string;
  close: () => void;
  submit: (r: Row, archive?: boolean, block?: Row) => Promise<void>;
  report: (e: unknown) => void;
};
function Editor({
  row,
  rows,
  lang,
  zone,
  busy,
  error,
  close,
  submit,
  report,
}: EditorProps) {
  const [planned, setPlanned] = useState("");
  const [d, set] = useState({ ...row.data }),
    [dueDate, setDate] = useState(d.due?.slice(0, 10) || ""),
    [dueTime, setTime] = useState(d.due?.slice(11, 16) || "");
  const t = translator(lang),
    is = (k: string) => d.kind === k;
  function change(k: keyof Data, v: string) {
    set((prev) => ({
      ...prev,
      [k]: v,
      ...(k === "project" ? { parent: "" } : {}),
      ...(k === "task" && prev.kind === "block" && !row.revision && prev.start
        ? {
            end: suggestedEnd(
              prev.start,
              rows.find((r) => r.id === v)?.data.duration,
              zone,
            ),
          }
        : {}),
    }));
  }
  function field(k: keyof Data, type = "text", required = false) {
    return (
      <label>
        {t(k)}
        <input
          required={required}
          autoFocus={k === "title"}
          type={type}
          value={d[k] || ""}
          onChange={(e) => change(k, e.target.value)}
        />
      </label>
    );
  }
  function select(k: keyof Data, options: string[][], required = false) {
    return (
      <label>
        {t(k)}
        <select
          required={required}
          value={d[k] || ""}
          onChange={(e) => change(k, e.target.value)}
        >
          {!required && <option value="">{t("none")}</option>}
          {options.map(([id, l]) => (
            <option key={id} value={id}>
              {l}
            </option>
          ))}
        </select>
      </label>
    );
  }
  function descendants(id: string) {
    const seen = new Set<string>();
    let current = rows.find((r) => r.id === id);
    while (current) {
      if (current.id === row.id || seen.has(current.id)) return true;
      seen.add(current.id);
      current = rows.find((r) => r.id === current?.data.parent);
    }
    return false;
  }
  const opts = (kind: string) =>
    rows.filter((r) => r.data.kind === kind).map((r) => [r.id, r.data.title]);
  function accept(e: FormEvent) {
    e.preventDefault();
    try {
      const data = { ...d, title: d.title.trim() };
      if (!is("pref") && !is("block") && !data.title) throw Error("title");
      if (is("task"))
        data.due = instant(
          dueDate + (dueDate && dueTime ? "T" + dueTime : ""),
          zone,
        );
      if (is("block")) {
        data.start = instant(d.start!, zone);
        data.end = instant(d.end!, zone);
        if (data.end <= data.start) throw Error("invalidTime");
      }
      if (is("pref")) {
        new Intl.DateTimeFormat(lang, { timeZone: d.zone });
        data.lang = lang;
      }
      const start = planned ? instant(planned, zone) : "";
      const block = start
        ? fresh("block", {
            task: row.id,
            start,
            end: new Date(
              Date.parse(start) + Number(data.duration) * 60000,
            ).toISOString(),
          })
        : undefined;
      void submit(
        {
          ...row,
          revision: is("pref")
            ? rows.find((r) => r.id === prefId)?.revision || 0
            : row.revision,
          data,
        },
        false,
        block,
      );
    } catch (e) {
      report(e);
    }
  }
  return (
    <div className="shade">
      <section role="dialog" aria-modal="true" aria-label={t(d.kind)}>
        <div className="dialoghead">
          <h2>{t(d.kind)}</h2>
        </div>
        <form onSubmit={accept}>
          {!is("pref") && !is("block") && field("title", "text", true)}
          {is("project") && (
            <>
              {field("goal")}
              <label>
                {t("projectColor")}
                <div className="projectColorControl">
                  <span
                    className="projectColorSwatch"
                    aria-hidden="true"
                    style={{
                      backgroundColor: projectColor({ ...row, data: d }),
                    }}
                  />
                  <select
                    value={d.color || ""}
                    onChange={(e) => change("color", e.target.value)}
                  >
                    <option value="">{t("autoColor")}</option>
                    {Object.entries(projectPalette).map(([name, value]) => (
                      <option key={value} value={value}>
                        {t(name)}
                      </option>
                    ))}
                    {d.color &&
                      !Object.values(projectPalette).includes(d.color) && (
                        <option value={d.color}>{d.color}</option>
                      )}
                  </select>
                </div>
              </label>
            </>
          )}
          {(is("task") || is("project")) &&
            select(
              "status",
              states.map((s) => [s, t(s)]),
              true,
            )}
          {is("task") && (
            <>
              {select("project", opts("project"))}
              {select(
                "parent",
                rows
                  .filter(
                    (r) =>
                      r.data.kind === "task" &&
                      (r.data.project || "") === (d.project || "") &&
                      !descendants(r.id),
                  )
                  .map((r) => [r.id, r.data.title]),
              )}
              {select(
                "priority",
                priorities.map((s) => [s, t(s)]),
                true,
              )}
              <div className="twocol">
                <label>
                  {t("due")}
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
                <label>
                  {t("time")}
                  <input
                    type="time"
                    disabled={!dueDate}
                    value={dueTime}
                    onChange={(e) => setTime(e.target.value)}
                  />
                </label>
              </div>
              <label>
                {t("duration")}
                <input
                  type="number"
                  min="1"
                  step="1"
                  required={!!planned}
                  value={d.duration || ""}
                  onChange={(e) => change("duration", e.target.value)}
                />
              </label>
              <label>
                {t("plannedStart")}
                <input
                  type="datetime-local"
                  value={planned}
                  onChange={(e) => setPlanned(e.target.value)}
                />
              </label>
              {field("place")}
              {field("tags")}
            </>
          )}
          {is("block") && (
            <>
              {select("task", opts("task"), true)}
              {field("start", "datetime-local", true)}
              {field("end", "datetime-local", true)}
              <small>{zone}</small>
            </>
          )}
          {is("view") && (
            <>
              {select("project", opts("project"))}
              {select(
                "status",
                states.map((s) => [s, t(s)]),
              )}
              {select(
                "priority",
                priorities.map((s) => [s, t(s)]),
              )}
              {field("tags")}
            </>
          )}
          {is("pref") && field("zone", "text", true)}
          {error && <p role="alert">{t(error)}</p>}
          <div className="actions">
            {row.revision > 0 && !is("pref") && !is("project") && (
              <button
                className="danger"
                type="button"
                disabled={busy}
                onClick={() => submit(row, true)}
              >
                {t("archive")}
              </button>
            )}
            <button type="button" disabled={busy} onClick={close}>
              {t("cancel")}
            </button>
            <button disabled={busy} className="primary">
              {t("save")}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
