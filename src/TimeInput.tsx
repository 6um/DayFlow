import { useEffect, useId, useRef, useState } from "react";
import { translator } from "./lang";

export function TimeInput({
  value,
  onChange,
  lang,
}: {
  value: string;
  onChange: (value: string) => void;
  lang: string;
}) {
  const t = translator(lang);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [hour = "00", minute = "00"] = value.split(":");
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    root.current
      ?.querySelectorAll<HTMLButtonElement>("[aria-pressed=true]")
      .forEach((button) => button.scrollIntoView({ block: "nearest" }));
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  function finish() {
    setOpen(false);
    trigger.current?.focus();
  }
  return (
    <div
      className="timeInput"
      ref={root}
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          e.stopPropagation();
          finish();
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <div className="timeField">
        <input
          aria-label={t("startTime")}
          type="text"
          inputMode="numeric"
          placeholder="HH:mm"
          pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          ref={trigger}
          type="button"
          aria-label={t("chooseTime")}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="8.5" />
            <path d="M12 7v5l3 2" />
          </svg>
        </button>
      </div>
      {open && (
        <div
          id={id}
          className="timePopover"
          role="group"
          aria-label={t("chooseTime")}
        >
          <div className="timeColumns">
            {(
              [
                ["hour", 24, hour],
                ["minute", 60, minute],
              ] as const
            ).map(([key, count, selected]) => (
              <div key={key}>
                <span>{t(key)}</span>
                <div className="timeValues" role="group" aria-label={t(key)}>
                  {Array.from({ length: count }, (_, n) =>
                    String(n).padStart(2, "0"),
                  ).map((n) => (
                    <button
                      type="button"
                      key={n}
                      aria-pressed={n === selected}
                      onClick={() => {
                        onChange(
                          key === "hour"
                            ? `${n}:${/^\d{2}$/.test(minute) ? minute : "00"}`
                            : `${/^([01]\d|2[0-3])$/.test(hour) ? hour : "00"}:${n}`,
                        );
                        if (key === "minute") finish();
                      }}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <button className="timeDone" type="button" onClick={finish}>
            {t("donePicking")}
          </button>
        </div>
      )}
    </div>
  );
}
