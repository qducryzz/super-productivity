# Project OKR: editing like tasks

- **Status:** Approved (Plan C, panel first). Workspace only, not released.
- **Owner / tracker:** The requester trials it. No issue or PR yet.
- **Last verified:** 2026-11-22 against the workspace code.
- **Background:** [View toggle](2026-11-22-project-okr-view-toggle.md) · [OKR frontend](2026-11-16-project-okr-frontend.md) · [OKR note v1](2026-11-16-project-okr-note-v1.md)
- **Done when:** the acceptance table passes, [Project View](../wiki/4.06-Project-View.md) describes the panel and the bar, and this plan is deleted.

## Need

Editing a goal or key result (KR) means opening the **Goals and results** modal, switching it into an edit mode and saving every KR at once. The trial user wants OKR editing to work like task editing. Options were previewed in a private artifact: **A** a KR detail panel, **B** a quick-add bar with in-list editing, **C** both. C was chosen, built panel first.

## Prior art

Super Productivity's own task editing is the model. No outside products were needed.

| Task pattern                                                             | OKR counterpart                                           |
| ------------------------------------------------------------------------ | --------------------------------------------------------- |
| Detail panel in the right panel (bottom sheet on phones), rows per field | KR and goal panel in the same slot, built from those rows |
| `task-title` in the panel header and the list                            | The same component for KR and goal titles                 |
| Add-task bar: one line, short syntax                                     | Add-KR bar below the key-result groups (step 2)           |

**Deliberately don't:** custom fields, KR history timelines, a separate OKR page.

## Design

**Step 1: panel.**

- A layout flag `isShowOkrPanel` and a root `ProjectOkrPanelService` that holds the target: the goal, a KR, or a new draft. The flag joins the other right-panel contents, so selecting a task, closing the panel or opening Notes hides it. Phones get the bottom sheet as task details do.
- Clicking a KR header opens it (`collapsible`'s opt-in `isToggleOnIconOnly`: the chevron folds); clicking the goal opens the goal. Task rows open their details on click on desktop too, as on touch; clicking a task's title text still renames.
- KR panel: `task-title` header; rows for type, target (baseline, direction, target, unit), how it is measured or the acceptance criteria, and the current result. Each row edits in place and saves on its own. Evidence and linked tasks are expandable sections. A ⋮ menu offers **Reset to unverified** and **Remove key result**, both with the dialog's confirmations.
- Goal panel: title, the count of met KRs, review notes, and a row that opens the dialog for automatic maintenance.
- A new KR is a local draft in the panel until the fields the note format requires are filled (title, type, and either unit, baseline, target and measurement, or criteria). It then saves once.

**Panel layout (chosen 2026-11-22, layout A of three previewed):** the header leads with the current result against its target, a baseline-to-target track read only from the result's own numbers, the verification date and a maintenance chip. The definition is one two-column list with hairlines; evidence and linked tasks are open sections. The goal panel lists each key result on one line, then review notes. No boxed rows.

**Step 2: speed.**

- An add-KR bar below the groups. `Title from 5% to 1%` is numeric: baseline 5, target 1, direction from the numbers, unless `<=` or `>=` is written. Any other text is an acceptance KR. Chips show what was understood. Enter opens the draft in the panel with the first missing field focused.
- KR and goal titles rename in the panel header (`task-title`); the list header is plain text so a click opens the panel. The result summary opens the panel at the result row.

**Writes stay as in the dialog.**

- Each confirmed field is one conditional save of the review note (`ProjectOkrService.saveReview`) against the note as it was when the field's editing started. A conflict keeps the field open with the typed value and says the note changed.
- Definition changes (title, type, target, measurement, criteria, add and remove KR, goal title) pause automatic maintenance first. Recording or resetting a result pauses it too. Review notes do not.
- Note edits need the designated desktop. Elsewhere the panel is read-only.
- No new persisted fields, op types or schema change. The panel target and the layout flag are memory-only.

**Dialog trimmed (follow-up done 2026-11-22):** the dialog's edit modes for definitions, notes, result corrections and removal are gone. "Set goals and results" asks for the goal only, then shows the key-result view with the goal in the panel. The dialog keeps the overview, task links, link history and automatic maintenance, with **Open in side panel** buttons.

**Header actions (follow-up done 2026-11-23):** right-clicking a key-result header opens the panel's ⋮ menu at the pointer, as a task's context menu does (record result, reset, remove; the header has no ⋮ button) through one shared actions service, so both menus confirm the same way; removing the key result the panel shows moves the panel to the goal. Dragging a header title reorders the key results: one conditional save of the definition list that pauses maintenance, with each result kept by its id. **No key result** stays last. Both are desktop-only, like every note edit. The sidebar's **Archive** entry opens a flat list of every archived task across projects (`/archive`), newest first, with search, a project filter, details and restore. The add-task row under a key result now takes a click anywhere (the plus included) and shows a submit arrow once there is a title; before, only the text field reacted, so the row looked like a dead button.

**Several goals and one add-task path (follow-up done 2026-11-23):** a project can hold several goals. Each goal is one review note, so the note format, the maintenance binding (already per note) and task links (`okrRef` names the note and the key result) stay as they were; a project just stops being limited to one review note. The key-result view shows the goals oldest first, each with its header, its key-result groups and its own add-key-result bar, separated by a divider; **No key result** comes last, then an **Add goal** row (desktop only). Group keys and drop targets name the note and the key result (`noteId:krId`), since key-result ids can repeat across notes. Panel targets, header actions and reordering carry the goal's note id; a key result reorders only within its goal. The goal panel's ⋮ menu removes a goal by deleting its note after a confirmation; its tasks keep their stale link and show under **No key result**. The dialog shows one goal at a time with a switcher and an **Add goal** button, instead of refusing when there are several notes. **Add task to this key result**, in the list and in the panel, now opens the regular add-task bar (the title bar's **+**), so short syntax, notes, dates and the rest behave the same; while it is open for a key result, each new task starts in the project linked to that key result. It writes only the task, so it works on every platform; a task the bar's project shortcut sends elsewhere is kept without the link.

## Acceptance

| #   | Scenario                                | Expected                                                                                             |
| --- | --------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| E1  | Open a KR from the key-result view      | The panel shows its rows and sections, and a task selection or Close hides it.                       |
| E2  | Edit one row and save                   | One note save. Only that definition changes. Maintenance is paused and the panel says so.            |
| E3  | Record a result with evidence; reset it | One note save each, as with the dialog's Correct result.                                             |
| E4  | The note changes while a row is open    | The save is refused, the typed value stays and the panel says the note changed.                      |
| E5  | Add a KR from the panel or the bar      | Nothing is saved until the required fields are filled. Then one save, and the KR shows in the list.  |
| E6  | Remove a KR                             | The dialog's confirmations, including the optional task review.                                      |
| E7  | Web or without the desktop bridge       | Read-only rows, no edit controls.                                                                    |
| E8  | Quick syntax                            | `from 4% to 1%` gives baseline 4, target 1, ≤, unit %. Plain text gives an acceptance draft.         |
| E9  | Drag a key result's title               | One note save in the new order; results stay with their key results; nothing opens.                  |
| E10 | Remove from a header's right-click menu | The same confirmations as the panel, without opening the panel.                                      |
| E11 | Add a second goal                       | A new review note; the view shows both goals, each with its own key results and add bar.             |
| E12 | Add a task from a key result            | The regular add-task bar opens; the new task is linked to that goal's key result, on every platform. |
| E13 | Remove a goal                           | After a confirmation its note is deleted; its tasks stay, under **No key result**.                   |

## Workspace verification (2026-11-22, Windows)

- Unit specs cover the draft helpers, the per-field editor (save rules, no-op, refusal), the panel (rows, definition and result saves, conflict, draft, goal, read-only), the add bar, the quick syntax, the in-list rename and the layout flag.
- [Web E2E](../../e2e/tests/notes/project-okr-key-result-view.spec.ts): the panel opens from a header and the goal, read-only on the web (E7).
- [Desktop smoke](../../e2e/electron/project-okr-smoke.cjs): adds a key result from the bar, checks nothing saves before the draft is complete, renames it from the panel title, edits its target, records a result with evidence (maintenance shows as paused), and removes it (E1–E6, E8).
- 2026-11-23: unit specs cover the shared actions service, the reorder save and the header menu; the desktop smoke drags a key result above another (E9) and removes it from its header's right-click menu (E10); the web E2E checks that headers offer no menu or drag handle off the desktop.
- 2026-11-23 (several goals): unit specs cover grouping per goal and the `noteId:krId` keys, the customizer's goal blocks, moving a task to another goal's key result, adding and removing a goal, the add-task target and the panel's goal by note id. The desktop smoke adds tasks through the regular add-task bar, adds a second goal with a key result and a linked task (E11, E12) and removes it (E13). The web E2E adds a task from a key result on the web and shows a second goal with the same key-result ids kept apart.
- The desktop smoke drives the panel for everything the dialog edited before: creating a review from the goal-only form, adding results from the bar, recording and resetting results, the conflict race with a tool write (now covered end to end, E4), and removal with the task review, including a family that changes before the second confirmation.
