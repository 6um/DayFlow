import { CalendarTaskCard } from "./CalendarTaskCard";
import { calendarColor } from "./projectColor";
import { localTime, type Row } from "./model";
type Props = {
  date: string;
  color: (row: Row) => string | undefined;
  zone: string;
  blocks: Row[];
  task: (b: Row) => Row;
  lang: string;
  busy: boolean;
  complete: (task: Row) => void;
  open: (b: Row) => void;
  add: (clock: string) => void;
  drop: (minute: number) => void;
  drag: (b: Row | null) => void;
  commit: (b: Row) => void;
  report: (e: unknown) => void;
  resizeLabel: string;
  /** Current wall-clock minute when this column is today. */
  now?: number;
};
export const hourHeight = 64;
const clock = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, "0") +
  ":" +
  String(n % 60).padStart(2, "0");
function wallMinute(iso: string, date: string, zone: string) {
  const value = localTime(iso, zone);
  return value.slice(0, 10) < date
    ? 0
    : value.slice(0, 10) > date
      ? 1440
      : Number(value.slice(11, 13)) * 60 + Number(value.slice(14, 16));
}
export function Timeline({
  date,
  color,
  zone,
  blocks,
  task,
  lang,
  busy,
  complete,
  open,
  add,
  drop,
  drag,
  commit,
  report,
  resizeLabel,
  now,
}: Props) {
  const events = blocks
    .map((row) => {
      const start = wallMinute(row.data.start!, date, zone);
      return {
        row,
        start,
        end: Math.max(start + 1, wallMinute(row.data.end!, date, zone)),
        lane: 0,
        lanes: 1,
      };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);
  let cluster: typeof events = [],
    ends: number[] = [];
  function finish() {
    for (const event of cluster) event.lanes = ends.length;
    cluster = [];
    ends = [];
  }
  for (const event of events) {
    if (ends.every((end) => end <= event.start)) finish();
    const lane = ends.findIndex((end) => end <= event.start);
    event.lane = lane === -1 ? ends.length : lane;
    ends[event.lane] = event.end;
    cluster.push(event);
  }
  finish();
  return (
    <div
      className="timeGrid"
      style={{ height: hourHeight * 24 }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        drop(
          Math.min(
            1425,
            Math.max(
              0,
              Math.floor(
                ((e.clientY - e.currentTarget.getBoundingClientRect().top) /
                  hourHeight) *
                  4,
              ) * 15,
            ),
          ),
        );
      }}
    >
      {Array.from({ length: 24 }, (_, h) => (
        <button
          key={h}
          className="timeCell"
          style={{ top: h * hourHeight, height: hourHeight }}
          aria-label={clock(h * 60)}
          onClick={() => add(clock(h * 60))}
        />
      ))}
      {now !== undefined && (
        <div
          className="nowLine"
          aria-hidden="true"
          style={{ top: (now * hourHeight) / 60 }}
        />
      )}
      {events.map(({ row, start, end, lane, lanes }) => (
        <div
          key={row.id}
          className={
            "timedEvent" +
            (end - start < 30 ? " compact" : "") +
            (lanes > 1 ? " shared" : "")
          }
          style={{
            top: (start * hourHeight) / 60,
            height: Math.max(18, ((end - start) * hourHeight) / 60),
            left: (lane / lanes) * 100 + "%",
            width: 100 / lanes + "%",
          }}
        >
          <CalendarTaskCard
            task={task(row)}
            lang={lang}
            busy={busy}
            text={`${localTime(row.data.start!, zone).slice(11)} – ${localTime(row.data.end!, zone).slice(11)}`}
            style={calendarColor(color(row))}
            open={() => open(row)}
            complete={complete}
            drag={() => drag(row)}
            endDrag={() => drag(null)}
          />
          <button
            className="resize"
            aria-label={resizeLabel}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              e.currentTarget.dataset.y = String(e.clientY);
            }}
            onPointerUp={(e) => {
              try {
                const delta =
                  Math.round(
                    ((e.clientY - Number(e.currentTarget.dataset.y)) /
                      hourHeight) *
                      4,
                  ) * 15;
                if (!delta) {
                  open(row);
                  return;
                }
                const end = new Date(
                  Math.max(
                    Date.parse(row.data.start!) + 15 * 60000,
                    Date.parse(row.data.end!) + delta * 60000,
                  ),
                ).toISOString();
                commit({ ...row, data: { ...row.data, end } });
              } catch (ex) {
                report(ex);
              }
            }}
          >
            ━
          </button>
        </div>
      ))}
    </div>
  );
}
