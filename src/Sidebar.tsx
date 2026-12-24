import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { translator } from "./lang";
import { MobileIcon } from "./MobileIcon";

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
  const drawer = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (narrow && mobileOpen) closeButton.current?.focus();
    else if (drawer.current) {
      delete drawer.current.dataset.closing;
      drawer.current.inert = false;
    }
  }, [narrow, mobileOpen]);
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
      {!narrow && !open && (
        <button
          className="sidebarToggle sidebarReopen"
          aria-label={t("openSidebar")}
          aria-expanded={false}
          aria-controls="workspace-sidebar"
          onClick={toggle}
        >
          <SidebarIcon />
        </button>
      )}
      {narrow && open && (
        <button
          className="sidebarBackdrop"
          aria-label={t("closeSidebar")}
          tabIndex={-1}
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside
        ref={drawer}
        id="workspace-sidebar"
        role={narrow ? "dialog" : undefined}
        aria-label={narrow ? t("browse") : undefined}
        aria-modal={narrow && open ? true : undefined}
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
            ref={closeButton}
            className="sidebarToggle"
            aria-label={t("closeSidebar")}
            aria-expanded={true}
            aria-controls="workspace-sidebar"
            onClick={toggle}
          >
            {narrow ? <MobileIcon name="close" size={19} /> : <SidebarIcon />}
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
