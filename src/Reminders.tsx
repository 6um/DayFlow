import { useEffect, useState } from "react";
import { instant, type Row } from "./model";
import { translator } from "./lang";
export function Reminders({
  rows,
  zone,
  lang,
  open,
}: {
  rows: Row[];
  zone: string;
  lang: string;
  open: (r: Row) => void;
}) {
  const [now, clock] = useState(Date.now()),
    [dismissed, setDismissed] = useState<string[]>(() => {
      try {
        return JSON.parse(sessionStorage.getItem("dayflow-dismissed") || "[]");
      } catch {
        return [];
      }
    });
  useEffect(() => {
    const update = () => clock(Date.now());
    const timer = setInterval(update, 15000);
    window.addEventListener("focus", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, []);
  const t = translator(lang),
    tasks = rows.filter(
      (r) =>
        r.data.kind === "task" && r.data.status !== "done" && r.data.reminder,
    );
  const alerts = tasks.flatMap((r) => {
    const minutes = Number(r.data.reminder);
    const times = rows
      .filter((b) => b.data.kind === "block" && b.data.task === r.id)
      .map((b) => Date.parse(b.data.start!));
    if (!times.length) {
      const date = r.data.planDate || r.data.due;
      if (date)
        times.push(
          Date.parse(
            date.length === 10 ? instant(date + "T09:00", zone) : date,
          ),
        );
    }
    return times
      .filter(
        (time) =>
          Number.isFinite(time) &&
          now >= time - minutes * 60000 &&
          now < time + 3600000,
      )
      .map((time) => ({ row: r, key: r.id + "-" + time + "-" + minutes }))
      .filter((a) => !dismissed.includes(a.key));
  });
  if (!alerts.length) return null;
  return (
    <section className="reminders" aria-live="polite">
      <strong>{t("reminder")}</strong>
      {alerts.map((a) => (
        <div key={a.key}>
          <button onClick={() => open(a.row)}>{a.row.data.title}</button>
          <button
            onClick={() => {
              const next = [...dismissed, a.key].slice(-200);
              setDismissed(next);
              sessionStorage.setItem("dayflow-dismissed", JSON.stringify(next));
            }}
          >
            {t("dismiss")}
          </button>
        </div>
      ))}
    </section>
  );
}
