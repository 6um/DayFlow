import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { translator } from "./lang";
import { MobileIcon } from "./MobileIcon";
import {
  calendarRanges,
  taskGroups,
  taskLayouts,
  taskSorts,
  type ViewPreferences,
} from "./viewOptions";

export function MobileSheet({
  title,
  children,
  close,
  closeLabel,
  expanded = false,
  focus,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  closeLabel: string;
  expanded?: boolean;
  focus?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const viewport = window.visualViewport;
    function fitViewport() {
      if (!viewport) return;
      const bottom = Math.max(
        0,
        innerHeight - viewport.height - viewport.offsetTop,
      );
      dialog.style.setProperty("--sheet-bottom", `${bottom}px`);
      dialog.style.setProperty("--sheet-height", `${viewport.height}px`);
    }
    fitViewport();
    viewport?.addEventListener("resize", fitViewport);
    viewport?.addEventListener("scroll", fitViewport);
    dialog.showModal();
    return () => {
      dialog.close();
      viewport?.removeEventListener("resize", fitViewport);
      viewport?.removeEventListener("scroll", fitViewport);
    };
  }, []);
  useLayoutEffect(() => {
    if (focus) ref.current?.querySelector<HTMLElement>(focus)?.focus();
  }, [focus]);

  return (
    <dialog
      ref={ref}
      className={"mobileSheet" + (expanded ? " expandedSheet" : "")}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="sheetFrame">
        <div className="sheetHeading">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="sheetClose"
            aria-label={closeLabel}
            onClick={() => close()}
          >
            <span className="sheetCloseDisc">
              <MobileIcon name="close" size={18} />
            </span>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export type FilterField = { key: string; options: [string, string][] };

export type MobileDisplayValues = {
  view: ViewPreferences;
  filters: Record<string, string>;
  search: string;
  forecast: boolean;
  archived: boolean;
};

export function MobileDisplay({
  lang,
  initial,
  overview,
  fixedDate,
  focusSearch,
  fields,
  apply,
  close,
  saveView,
}: {
  lang: string;
  initial: MobileDisplayValues;
  overview: boolean;
  fixedDate: boolean;
  focusSearch: boolean;
  fields: FilterField[];
  apply: (values: MobileDisplayValues) => void;
  close: () => void;
  saveView: (filters: Record<string, string>) => void;
}) {
  const t = translator(lang);
  const [values, setValues] = useState(initial);
  const { view, filters } = values;
  function changeView(next: Partial<ViewPreferences>) {
    setValues((current) => ({
      ...current,
      view: { ...current.view, ...next },
    }));
  }
  function changeFilter(key: string, value: string) {
    setValues((current) => ({
      ...current,
      filters: { ...current.filters, [key]: value },
    }));
  }
  const groupable = view.layout === "list" || view.layout === "board";
  const calendarOptions = view.layout === "calendar" && !fixedDate;

  return (
    <MobileSheet
      title={t("displayOptions")}
      close={close}
      closeLabel={t("cancel")}
      expanded={!overview}
      focus={focusSearch ? ".mobileSearchInput" : undefined}
    >
      <form
        className="mobileDisplayForm"
        onSubmit={(event) => {
          event.preventDefault();
          apply(values);
        }}
      >
        <div className="sheetBody">
          {!overview && (
            <>
              <fieldset>
                <legend>{t("layout")}</legend>
                <div className="mobileLayouts">
                  {taskLayouts.map((layout) => (
                    <button
                      key={layout}
                      type="button"
                      aria-pressed={view.layout === layout}
                      onClick={() => changeView({ layout })}
                    >
                      <MobileIcon name={layout} />
                      {t(layout)}
                    </button>
                  ))}
                </div>
                {calendarOptions && (
                  <>
                    <label className="mobileSetting">
                      {t("calendarRange")}
                      <select
                        aria-label={t("calendarRange")}
                        value={view.range}
                        onChange={(event) =>
                          changeView({ range: event.target.value })
                        }
                      >
                        {calendarRanges.map((range) => (
                          <option key={range} value={range}>
                            {t(range === "week" ? "weekLayout" : range)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="mobileSetting mobileToggle">
                      {t("forecast")}
                      <input
                        type="checkbox"
                        checked={values.forecast}
                        onChange={(event) =>
                          setValues({
                            ...values,
                            forecast: event.target.checked,
                          })
                        }
                      />
                    </label>
                  </>
                )}
              </fieldset>
              <fieldset>
                <legend>{t(groupable ? "sortAndGroup" : "sort")}</legend>
                <label className="mobileSetting">
                  {t("sort")}
                  <select
                    aria-label={t("sort")}
                    value={view.sort}
                    onChange={(event) =>
                      changeView({ sort: event.target.value })
                    }
                  >
                    {taskSorts.map((sort) => (
                      <option key={sort} value={sort}>
                        {t(sort === "section" ? "timePrioritySort" : sort)}
                      </option>
                    ))}
                  </select>
                </label>
                {groupable && (
                  <label className="mobileSetting">
                    {t("group")}
                    <select
                      aria-label={t("group")}
                      value={view.group}
                      onChange={(event) =>
                        changeView({ group: event.target.value })
                      }
                    >
                      {taskGroups.map((group) => (
                        <option key={group} value={group}>
                          {t(group)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </fieldset>
            </>
          )}
          <fieldset>
            <legend>{t("filterTasks")}</legend>
            {overview ? (
              <label className="mobileSetting mobileToggle">
                {t("archivedProjects")}
                <input
                  type="checkbox"
                  checked={values.archived}
                  onChange={(event) =>
                    setValues({ ...values, archived: event.target.checked })
                  }
                />
              </label>
            ) : (
              <>
                {fields.map(({ key, options }) => (
                  <label className="mobileSetting" key={key}>
                    {t(key)}
                    <select
                      aria-label={t(key)}
                      value={filters[key] || ""}
                      onChange={(event) =>
                        changeFilter(key, event.target.value)
                      }
                    >
                      <option value="">{t("all")}</option>
                      {options.map(([value, name]) => (
                        <option key={value} value={value}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <label className="mobileSetting">
                  {t("tag")}
                  <input
                    value={filters.tags || ""}
                    onChange={(event) =>
                      changeFilter("tags", event.target.value)
                    }
                  />
                </label>
                <label className="mobileSetting">
                  {t("search")}
                  <input
                    className="mobileSearchInput"
                    type="search"
                    value={values.search}
                    onChange={(event) =>
                      setValues({ ...values, search: event.target.value })
                    }
                  />
                </label>
                <div className="sheetFilterActions">
                  <button
                    type="button"
                    onClick={() =>
                      setValues({ ...values, filters: {}, search: "" })
                    }
                  >
                    {t("clearFilters")}
                  </button>
                  <button type="button" onClick={() => saveView(filters)}>
                    {t("view")}
                  </button>
                </div>
              </>
            )}
          </fieldset>
        </div>
        <div className="sheetActions">
          <button className="primary" type="submit">
            {t("applyDisplay")}
          </button>
        </div>
      </form>
    </MobileSheet>
  );
}
