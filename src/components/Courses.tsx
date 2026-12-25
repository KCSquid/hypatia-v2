import { useState } from "react";
import { Icon } from "../editor/Icon";
import { fold } from "../search";
import { coursesOf, filePages, renameCourse, useNotebook } from "../store/notebook";
import { closeCourse, openCourse, useUI, type CourseTask } from "../store/ui";
import { Picker, type PickerItem } from "./Picker";

/** At the top of the page: the course it is in. Click to change it. */
export function CourseTag() {
  const id = useNotebook((s) => s.page?.id);
  const course = useNotebook((s) => s.page?.course);
  if (!id) return null;
  return (
    <button
      type="button"
      className="course-tag"
      title={course ? `${course}: move to another course` : "Add to a course"}
      onMouseDown={(e) => e.preventDefault()} // the caret stays in your line, and is there again after
      onClick={() => openCourse({ file: id })}
    >
      <Icon name="course" size={17} />
      <span>{course ?? "Add to a course"}</span>
    </button>
  );
}

/** Where you choose or name a course, for a page or for the course itself. */
export function CourseBox() {
  const task = useUI((s) => s.course);
  return task && <CourseBoxInner task={task} />;
}

function CourseBoxInner({ task }: { task: CourseTask }) {
  const pages = useNotebook((s) => s.pages);
  const renaming = "rename" in task ? task.rename : null;
  const [query, setQuery] = useState(renaming ?? "");
  const courses = coursesOf(pages);
  const name = query.trim().replace(/\s+/g, " ");
  const same = (c: string) => fold(c) === fold(name);
  const items: PickerItem[] = [];

  if (renaming !== null) {
    const other = courses.find((c) => c !== renaming && same(c));
    if (other) items.push({ id: "merge", icon: "course", label: `Merge into “${other}”`, run: () => void renameCourse(renaming, other) });
    else if (name && name !== renaming) items.push({ id: "rename", icon: "pen", label: `Rename to “${name}”`, run: () => void renameCourse(renaming, name) });
  } else if ("file" in task) {
    const now = pages.find((p) => p.id === task.file)?.course;
    const move = (course: string | undefined) => () => void filePages([task.file], { course });
    for (const c of courses)
      if (fold(c).includes(fold(name))) items.push({ id: `course:${c}`, icon: "course", label: c, hint: c === now ? "It's here now" : undefined, run: move(c) });
    if (name && !courses.some(same)) items.push({ id: "new", icon: "zoomIn", label: `New course “${name}”`, run: move(name) });
    if (!name && now) items.push({ id: "none", icon: "close", label: "No course", run: move(undefined) });
  }

  return (
    <Picker
      label={renaming === null ? "Choose a course" : "Rename course"}
      placeholder={renaming === null ? "Find a course, or name a new one" : `New name for ${renaming}`}
      query={query}
      onQuery={setQuery}
      items={items}
      empty={renaming === null ? "Type a name to make your first course, like Math 12." : "Type a new name."}
      staysPut
      onClose={closeCourse}
    />
  );
}
