import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { shift } from "./model";

const buffer = 14;
/** Native pixel scrolling over a bounded date strip; rebasing preserves the visible pixels. */
export function useContinuousCalendar(
  viewport: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  visibleDays: number,
  navigation: { date: string },
  onDate: (date: string) => void,
) {
  const [start, setStart] = useState(() => shift(navigation.date, -buffer));
  const [width, setWidth] = useState(95);
  const pending = useRef<{ start: string; width: number; left: number } | null>(
    null,
  );
  const live = useRef({ start, width, enabled });
  const count = visibleDays + buffer * 2;

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!enabled || !el) return;
    const nextWidth = Math.max(95, (el.clientWidth - 52) / visibleDays - 1);
    const nextStart = shift(navigation.date, -buffer);
    pending.current = {
      start: nextStart,
      width: nextWidth,
      left: buffer * (nextWidth + 1),
    };
    setStart(nextStart);
    setWidth(nextWidth);
  }, [viewport, enabled, navigation, visibleDays]);
  useLayoutEffect(() => {
    live.current = { start, width, enabled };
    const p = pending.current,
      el = viewport.current;
    if (enabled && el && p && p.start === start && p.width === width) {
      el.scrollLeft = p.left;
      pending.current = null;
    }
  });
  useEffect(() => {
    const el = viewport.current;
    if (!enabled || !el) return;
    const observer = new ResizeObserver(() => {
      const current = live.current;
      const nextWidth = Math.max(95, (el.clientWidth - 52) / visibleDays - 1);
      if (Math.abs(nextWidth - current.width) < 0.01 || pending.current) return;
      pending.current = {
        start: current.start,
        width: nextWidth,
        left: (el.scrollLeft / (current.width + 1)) * (nextWidth + 1),
      };
      setWidth(nextWidth);
    });
    observer.observe(el);
    let timer: number | undefined;
    function scroll() {
      if (pending.current || !live.current.enabled) return;
      const current = live.current,
        stride =
          el!.querySelector("article")!.getBoundingClientRect().width + 1;
      const index = Math.floor((el!.scrollLeft + 0.5) / stride);
      onDate(shift(current.start, index));
      window.clearTimeout(timer);
      // Wait for native touch/trackpad momentum to finish before moving the buffer.
      timer = window.setTimeout(() => {
        if (pending.current || !live.current.enabled) return;
        const latest = live.current,
          unit =
            el!.querySelector("article")!.getBoundingClientRect().width + 1;
        const offset = Math.floor((el!.scrollLeft + 0.5) / unit);
        if (offset >= buffer / 2 && offset <= buffer + visibleDays) return;
        const delta = offset - buffer,
          nextStart = shift(latest.start, delta);
        pending.current = {
          start: nextStart,
          width: latest.width,
          left: el!.scrollLeft - delta * unit,
        };
        setStart(nextStart);
      }, 160);
    }
    el.addEventListener("scroll", scroll, { passive: true });
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      el.removeEventListener("scroll", scroll);
    };
  }, [viewport, enabled, visibleDays, onDate]);
  return { start, count, width };
}
