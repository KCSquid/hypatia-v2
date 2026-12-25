import { Icon } from "../editor/Icon";
import { ActionMenu } from "../editor/LineMenu";
import { printPage } from "../files";
import { saveAsWord } from "../handIn";
import { toggleHeader, useNotebook } from "../store/notebook";
import { useSettings } from "../store/settings";

/** At the top of the page: everything for giving the work to someone. */
export function HandIn() {
  return (
    <ActionMenu
      label="Hand in"
      items={() => [
        {
          label: useNotebook.getState().page?.header ? "Remove name, class and date" : "Add name, class and date",
          icon: "label",
          run: () => toggleHeader(useSettings.getState().name),
        },
        "sep",
        { label: "Print or save as PDF", icon: "print", run: printPage },
        { label: "Save as a Word document", icon: "export", run: () => void saveAsWord() },
      ]}
    >
      <Icon name="export" size={17} />
      <span>Hand in</span>
    </ActionMenu>
  );
}
