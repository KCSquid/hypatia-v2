import { Icon } from "../editor/Icon";
import { ActionMenu } from "../editor/LineMenu";
import { shortcutText } from "../keymap";
import { coverAgain, leftOf, practiceCopy, showAll, showNext, startPractice, stopPractice, usePractice } from "../practice";

export function PracticeMenu() {
  return (
    <ActionMenu
      label="Practice"
      items={() => [
        { label: "Cover the work", icon: "hide", run: startPractice },
        { label: "Copy only the questions", icon: "copy", run: () => void practiceCopy() },
      ]}
    >
      <Icon name="again" size={17} />
      <span>Practice</span>
    </ActionMenu>
  );
}

/** In the place of the bar that adds blocks, while work is covered. */
export function PracticeBar() {
  const left = usePractice(leftOf);
  return (
    <div className="add-bar glass" role="toolbar" aria-label="Practice" onMouseDown={(e) => e.preventDefault()}>
      <button type="button" disabled={!left} title={`Show the next step (${shortcutText("practice.next")})`} onClick={() => showNext()}>
        <Icon name="down" size={18} />
        <span>Next step</span>
      </button>
      <button type="button" onClick={left ? showAll : coverAgain}>
        <Icon name={left ? "list" : "hide"} size={18} />
        <span>{left ? "Show all" : "Cover again"}</span>
      </button>
      <button type="button" title={`Back to writing (${shortcutText("practice.done")})`} onClick={stopPractice}>
        <Icon name="check" size={18} />
        <span>Done</span>
      </button>
      <span className="sr-only" aria-live="polite">
        {left ? `${left} steps covered` : "Everything is shown"}
      </span>
    </div>
  );
}
