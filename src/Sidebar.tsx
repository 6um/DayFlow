import { useState, type ReactNode } from "react";
import { translator } from "./lang";

const clamp = (width: number) => Math.max(200, Math.min(360, width));

export function Sidebar({
  children,
  narrow,
  mobileOpen,
  setMobileOpen,
  lang,
}: {
  children: ReactNode;
  narrow: boolean;
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  lang: string;
}) {
  const t = translator(lang);
  const [expanded, setExpanded] = useState(
    () => localStorage.getItem("dayflow-sidebar-open") !== "false",
  );
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem("dayflow-sidebar-width"));
    return Number.isFinite(saved) && saved > 0 ? clamp(saved) : 238;
  });
  const [resizing, setResizing] = useState(false);
  const open = narrow ? mobileOpen : expanded;
  function toggle() {
    if (narrow) setMobileOpen(!mobileOpen);
    else {
      setExpanded(!expanded);
      localStorage.setItem("dayflow-sidebar-open", String(!expanded));
    }
  }
  function resize(value: number) {
    setWidth(clamp(value));
    localStorage.setItem("dayflow-sidebar-width", String(clamp(value)));
  }
  return (
    <>
      {!open && (
        <button
          className={
            "sidebarToggle sidebarReopen" + (narrow ? " brandMenu" : "")
          }
          aria-label={t("openSidebar")}
          aria-expanded={false}
          aria-controls="workspace-sidebar"
          onClick={toggle}
        >
          {narrow ? (
            <img src="/favicon.svg" alt="" width="40" height="40" />
          ) : (
            <SidebarIcon />
          )}
        </button>
      )}
      {narrow && open && (
        <button
          className="sidebarBackdrop"
          aria-label={t("closeSidebar")}
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside
        id="workspace-sidebar"
        hidden={!open}
        className={narrow && open ? "expanded" : ""}
        style={{ width: narrow ? undefined : width }}
        onKeyDown={(e) => {
          if (narrow && e.key === "Escape") setMobileOpen(false);
        }}
      >
        <div className="brand">
          <b>≋</b>
          <span>DayFlow</span>
          <button
            className="sidebarToggle"
            aria-label={t("closeSidebar")}
            aria-expanded={true}
            aria-controls="workspace-sidebar"
            onClick={toggle}
          >
            <SidebarIcon />
          </button>
        </div>
        {children}
      </aside>
      {!narrow && open && (
        <div
          className={"sidebarResizer" + (resizing ? " resizing" : "")}
          style={{ left: width - 3 }}
          role="separator"
          aria-label={t("resizeSidebar")}
          aria-orientation="vertical"
          aria-valuemin={200}
          aria-valuemax={360}
          aria-valuenow={width}
          tabIndex={0}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            setResizing(true);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              resize(e.clientX);
          }}
          onPointerUp={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              e.currentTarget.releasePointerCapture(e.pointerId);
            setResizing(false);
          }}
          onLostPointerCapture={() => setResizing(false)}
          onKeyDown={(e) => {
            if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
              e.preventDefault();
              resize(
                e.key === "Home"
                  ? 200
                  : e.key === "End"
                    ? 360
                    : width + (e.key === "ArrowLeft" ? -10 : 10),
              );
            }
          }}
        />
      )}
    </>
  );
}

function SidebarIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M9 4v16" />
    </svg>
  );
}
