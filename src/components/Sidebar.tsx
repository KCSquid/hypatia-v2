import { useEffect, useRef } from "react";
import { Icon } from "../editor/Icon";
import { shortcutText } from "../keymap";
import { ActionMenu } from "../editor/LineMenu";
import { coursesOf, createPage, deletePage, filePages, openPage, removeCourse, useNotebook, type PageMeta } from "../store/notebook";
import { setMode, stepTextSize, TEXT_SIZES, toggleAngle, toggleAnswers, toggleCourse, toggleSteps, useSettings } from "../store/settings";
import { closeDrawer, useSidebarOpen } from "../store/sidebar";
import { openCourse, openPalette, openThemes, toggleShortcuts } from "../store/ui";
import { findTheme } from "../theme/themes";

function relativeTime(ts: number): string {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const date = new Date(ts);
  const thisYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: thisYear ? undefined : "numeric" });
}

interface ListProps {
  pages: PageMeta[];
  current: string | undefined;
  /** A page or box is opening, for which a sidebar over the page must go. */
  onOpen(): void;
}

function PageItem({ page: p, current, onOpen }: { page: PageMeta } & Omit<ListProps, "pages">) {
  const name = p.title || "Untitled";
  const ref = useRef<HTMLDivElement>(null);
  const active = p.id === current;
  // The page you go to can be in a course that is out of sight.
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest" });
  }, [active, p.course, p.pinned]);
  return (
    <div ref={ref} className={`page-item${active ? " active" : ""}`}>
      <button
        type="button"
        className="page-link"
        aria-current={active ? "page" : undefined}
        title={p.subtitle}
        onClick={() => {
          onOpen();
          void openPage(p.id);
        }}
      >
        <span className="page-name">{name}</span>
        <span className="page-time">{(p.pinned && p.course) || relativeTime(p.updatedAt)}</span>
      </button>
      <ActionMenu
        label={`Actions for ${name}`}
        items={[
          { label: p.pinned ? "Unpin" : "Pin to the top", icon: "pin", run: () => void filePages([p.id], { pinned: p.pinned ? undefined : true }) },
          {
            label: p.course ? "Move to another course" : "Add to a course",
            icon: "course",
            run: () => {
              onOpen();
              openCourse({ file: p.id });
            },
          },
          "sep",
          { label: "Delete page", icon: "clear", run: () => void deletePage(p.id), danger: true },
        ]}
      />
    </div>
  );
}

function Section({ title, pages, ...rest }: { title: string } & ListProps) {
  if (!pages.length) return null;
  return (
    <section>
      <h2 className="sidebar-label">{title}</h2>
      {pages.map((p) => (
        <PageItem key={p.id} page={p} {...rest} />
      ))}
    </section>
  );
}

/** Folds shut, but the page you are on stays in sight. */
function Course({ name, pages, ...rest }: { name: string } & ListProps) {
  const folded = useSettings((s) => s.foldedCourses.includes(name));
  return (
    <section>
      <div className="course">
        <h2>
          <button type="button" className="course-name" aria-expanded={!folded} onClick={() => toggleCourse(name)}>
            <Icon name="chevron" size={15} />
            <span>{name}</span>
          </button>
        </h2>
        <button
          type="button"
          className="icon-btn"
          aria-label={`New page in ${name}`}
          title={`New page in ${name}`}
          onClick={() => {
            rest.onOpen();
            void createPage(name);
          }}
        >
          <Icon name="zoomIn" size={16} />
        </button>
        <ActionMenu
          label={`Actions for the course ${name}`}
          items={[
            {
              label: "Rename course",
              icon: "pen",
              run: () => {
                rest.onOpen();
                openCourse({ rename: name });
              },
            },
            { label: "Remove course, keep its pages", icon: "close", run: () => void removeCourse(name) },
          ]}
        />
      </div>
      {pages
        .filter((p) => !folded || p.id === rest.current)
        .map((p) => (
          <PageItem key={p.id} page={p} {...rest} />
        ))}
    </section>
  );
}

/** One of two, side by side. */
function Toggle({ label, options, second, onToggle }: { label: string; options: [string, string]; second: boolean; onToggle(): void }) {
  return (
    <div className="setting">
      <span>{label}</span>
      <div className="toggle" role="group" aria-label={label}>
        {options.map((o, i) => (
          <button key={o} type="button" aria-pressed={second === (i === 1)} onClick={() => second !== (i === 1) && onToggle()}>
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Sidebar() {
  const pages = useNotebook((s) => s.pages);
  const currentId = useNotebook((s) => s.page?.id);
  const mode = useSettings((s) => s.mode);
  const theme = useSettings((s) => findTheme(s[s.mode].theme, s.mode));
  const angle = useSettings((s) => s.angle);
  const answers = useSettings((s) => s.answers);
  const steps = useSettings((s) => s.checkSteps);
  const textSize = useSettings((s) => s.textSize);
  const pinned = pages.filter((p) => p.pinned);
  const rest = pages.filter((p) => !p.pinned);
  const courses = coursesOf(pages);
  const open = useSidebarOpen();
  /** What opens something else needs the sidebar out of the way. */
  const go = (run: () => unknown) => () => {
    closeDrawer();
    void run();
  };

  return (
    <aside className="sidebar" aria-label="Pages" inert={!open} onKeyDown={(e) => e.key === "Escape" && closeDrawer()}>
      <div className="brand">
        Hypatia
        <button type="button" className="icon-btn sidebar-close" aria-label="Close the sidebar" onClick={closeDrawer}>
          <Icon name="close" />
        </button>
      </div>
      <button type="button" className="nav-item nav-new" onClick={go(() => createPage())}>
        <span className="nav-badge">
          <Icon name="zoomIn" size={16} />
        </span>
        New page
      </button>
      <button type="button" className="nav-item" onClick={go(openPalette)}>
        <Icon name="search" />
        Search
        <kbd>{shortcutText("app.palette")}</kbd>
      </button>

      <nav className="page-list" aria-label="Pages">
        <Section title="Pinned" pages={pinned} current={currentId} onOpen={closeDrawer} />
        {courses.map((c) => (
          <Course key={c} name={c} pages={rest.filter((p) => p.course === c)} current={currentId} onOpen={closeDrawer} />
        ))}
        <Section title={courses.length ? "No course" : "Pages"} pages={rest.filter((p) => !p.course)} current={currentId} onOpen={closeDrawer} />
      </nav>

      <div className="sidebar-foot">
        <Toggle label="Angles" options={["Degrees", "Radians"]} second={angle === "rad"} onToggle={toggleAngle} />
        <Toggle label="Answers" options={["Fraction", "Decimal"]} second={answers === "decimal"} onToggle={toggleAnswers} />
        <Toggle label="Steps" options={["Check", "Off"]} second={!steps} onToggle={toggleSteps} />
        <Toggle label="Mode" options={["Light", "Dark"]} second={mode === "dark"} onToggle={() => setMode(mode === "dark" ? "light" : "dark")} />
        <button type="button" className="setting" onClick={go(openThemes)}>
          <span>Theme</span>
          <span className="setting-value">
            <i className="setting-dot" />
            {theme.name}
            <Icon name="chevron" size={15} />
          </span>
        </button>
        <div className="setting">
          <span>Text size</span>
          <div className="text-size" role="group" aria-label="Text size">
            <button type="button" aria-label="Smaller text" title={`Smaller text (${shortcutText("app.textSmaller")})`} disabled={textSize === TEXT_SIZES[0]} onClick={() => stepTextSize(-1)}>
              A
            </button>
            <output>{textSize}%</output>
            <button type="button" aria-label="Bigger text" title={`Bigger text (${shortcutText("app.textBigger")})`} disabled={textSize === TEXT_SIZES.at(-1)} onClick={() => stepTextSize(1)}>
              A
            </button>
          </div>
        </div>
        <button type="button" className="setting" onClick={go(toggleShortcuts)}>
          <span>Shortcuts</span>
          <kbd>{shortcutText("app.shortcuts")}</kbd>
        </button>
      </div>
    </aside>
  );
}
