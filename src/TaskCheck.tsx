import type { Row } from "./model";
import { rankOf } from "./workflow";
import { translator } from "./lang";

export function TaskCheck({
  task,
  lang,
  busy,
  complete,
}: {
  task: Row;
  lang: string;
  busy: boolean;
  complete: (task: Row) => void;
}) {
  const done = task.data.status === "done";
  return (
    <button
      type="button"
      className={`check ${rankOf(task.data)} ${done ? "checked" : ""}`}
      aria-label={translator(lang)(done ? "reopenTask" : "completeTask")}
      aria-pressed={done}
      disabled={busy}
      onClick={(e) => {
        e.stopPropagation();
        complete(task);
      }}
    >
      {done ? "✓" : ""}
    </button>
  );
}
