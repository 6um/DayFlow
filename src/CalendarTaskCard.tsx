import type { CSSProperties } from "react";
import type { Row } from "./model";
import { TaskCheck } from "./TaskCheck";

export function CalendarTaskCard({
  task,
  text,
  lang,
  busy,
  style,
  className = "",
  open,
  complete,
  drag,
  endDrag,
}: {
  task: Row;
  text: string;
  lang: string;
  busy: boolean;
  style?: CSSProperties;
  className?: string;
  open: (task: Row) => void;
  complete: (task: Row) => void;
  drag?: () => void;
  endDrag?: () => void;
}) {
  return (
    <div
      className={`slot calendarTaskCard ${task.data.status === "done" ? "completedTask" : ""} ${className}`}
      style={style}
      draggable={!!drag && !busy}
      onDragStart={drag}
      onDragEnd={endDrag}
    >
      <TaskCheck task={task} lang={lang} busy={busy} complete={complete} />
      <button
        type="button"
        className="calendarTaskContent"
        onClick={() => open(task)}
      >
        <strong>{task.data.title}</strong>
        <small>{text}</small>
      </button>
    </div>
  );
}
