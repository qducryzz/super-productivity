# Project OKR: list / key-result view toggle

- **Status:** Approved for implementation (Plan A, then Plan B). Workspace only, not released.
- **Owner / tracker:** The requester trials it. No issue or PR yet.
- **Last verified:** 2026-11-22 against the workspace code.
- **Background:** [OKR note v1](2026-11-16-project-okr-note-v1.md) · [OKR frontend](2026-11-16-project-okr-frontend.md)
- **Done when:** the acceptance table below passes, the stable behavior is described in [Project View](../wiki/4.06-Project-View.md), and this plan is deleted.

## Need

The project already holds a goal, key results (KRs) and task links (`task.okrRef`), but the only place to see tasks under their KR is the **Goals and results** dialog. The trial user wants to switch the project's own task list between its normal flat order and a Goal → KR → task view while working, without opening a dialog.

Options considered (preview published as a private artifact during design): **A** a "Key result" option in Group by, **B** a title-bar switch with a richer outline, **C** a side panel that filters the list. A and B were chosen in that order. C was set aside: it keeps the hierarchy beside the list rather than in it, and a permanently open progress panel conflicts with the "no dashboards" principle.

## Prior art

Sources are the vendor docs already cited in the sibling plans (checked 2026-11). No hands-on testing.

| Product                                                                                                                         | How work is shown under a goal                                                          | Take / deliberately don't                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [Linear](https://linear.app/docs/initiative-and-project-updates)                                                                | Project issues can be grouped by a field in the list's display options                  | **Take:** grouping is a display option of the list you already use.                                                       |
| [Asana Goals](https://help.asana.com/s/article/progress-status-and-connecting-work-to-goals?language=en_US)                     | Goals list connected work separately from the goal's own metric                         | **Take:** a KR's result is its own metric, never computed from task completion. **Don't:** goal trees, weighted roll-ups. |
| [GitHub Projects](https://docs.github.com/en/issues/planning-and-tracking-with-projects/learning-about-projects/about-projects) | Table and board views group items by a field; dragging between groups changes the field | **Take:** drag across groups edits the grouping field. **Don't:** custom fields, new view types.                          |

## Design

**One state, two entry points.** "Show by key result" is the existing customizer state `group = keyResult`, kept per project in local storage like every other grouping. It is never synced. The Group by menu (A) and a title-bar button (B) both set it. Choosing another grouping turns it off. No new persisted fields, op types or schema bump.

**Where it applies.** It is offered in a project with at least one review note that parses; each such note is one goal, shown with its own key results (see the multi-goal follow-up in `2026-11-22-project-okr-editing.md`). If the note disappears or stops parsing while selected, the list renders ungrouped and the menu still shows the stored choice so it can be cleared.

**Grouping.** A pure function groups the project's undone top-level tasks (after the customizer filter and sort) into one group per KR in definition order. Groups are shown even when empty, so they are drop targets. A task whose `okrRef` names this note and an existing KR goes to that group. Everything else goes to a final **No key result** group, which is always shown so a task can be dragged there to unlink it. Subtasks render under their parent as usual.

**Relinking.** Dropping a task into another KR group sets `okrRef` to that KR, and dropping it into **No key result** sets `okrRef: null`. That is one ordinary TASK update. It follows the same path as tag drag-to-retag, through its own `groupKeyResultId` drop data. Group (multi-select) drags stay rejected in every grouped view. It works on every platform: it writes only the task's own field, never the review note (changed 2026-11-22 at the trial user's request; note edits still need the designated desktop).

**Plan A rendering.** Existing `collapsible` group headers: the KR title, then a compact result (`3.1 % · ≤ 1 %`, `Met`, `Not met` or `Unverified`). The goal appears as one muted line above the groups.

**Plan B rendering and switch.**

- A title-bar button sits first in the project's page actions. Its `aria-pressed` reflects the state. It is hidden at XS width, where the menu remains.
- The goal line becomes a header with the goal, "_n_ of _m_ met" (a count, not a score) and an **Edit** button. It opened the dialog; it now opens the goal in the detail panel ([editing plan](2026-11-22-project-okr-editing.md)).
- Each numeric KR header adds baseline → current → target with a thin track, plus the last verification date. The track is derived only from the KR's own values.
- On the designated desktop, each KR group ends with an **Add task** field. It uses the dialog's existing `addTask` path, which is one TASK create carrying `okrRef`, including short-syntax project checks.

Definitions, manual results, evidence and history stay in the dialog. Project sections are hidden while grouped, as with every grouping today.

**Search reveal.** `work-view._expandCollapsedUndoneContainerFor` already opens a collapsed group by key. KR groups use the KR id (or the no-KR sentinel) as key, so it needs no new branch, only a test.

## Acceptance

| #   | Scenario                                        | Expected                                                                                                                                             |
| --- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| V1  | Project without a review note                   | No "Key result" option and no title-bar button. Nothing else changes.                                                                                |
| V2  | Group by → Key result                           | One group per KR in definition order, empty ones included. Unlinked and invalid-link tasks are under **No key result**. Filter and sort still apply. |
| V3  | Title-bar button                                | Toggles the same state as the menu. Survives a restart on this device and does not sync.                                                             |
| V4  | Drag across KR groups on the designated desktop | Exactly one TASK update setting or clearing `okrRef`. The note is unchanged.                                                                         |
| V5  | Same drag on web / without maintenance support  | Same single TASK update; the note is unchanged.                                                                                                      |
| V6  | Multi-select drag in the KR view                | Rejected, as in other grouped views.                                                                                                                 |
| V7  | Add task under a KR (B)                         | One TASK create with the link. It appears in that group. A `+otherProject` title is refused as in the dialog.                                        |
| V8  | Search reveals a task in a collapsed KR group   | The group expands. No section write.                                                                                                                 |
| V9  | Note deleted or broken while selected           | Ungrouped list. The menu shows the stored choice. No errors.                                                                                         |

Tests: unit tests for the grouping and result-formatting functions, the customizer KR branch, `ProjectOkrService.moveTaskToKeyResult`, the task-list drop routing and the title-bar button. The existing web OKR E2E covers the read-only view.

## Workspace verification (2026-11-22, Windows)

- Unit specs, typecheck and lint pass; `test:affected` passed 20,236 specs (Berlin) and 6,966 (Los Angeles subset).
- [Web E2E](../../e2e/tests/notes/project-okr-key-result-view.spec.ts) covers V1, V2, V3 and V5: on the web it drags a task into an empty key result and back into an empty "No key result", and checks the links and the unchanged note.
- The isolated [desktop smoke](../../e2e/electron/project-okr-smoke.cjs) (`e2e:okr:desktop`) covers V4 and V7: it adds a task under each key result, drags one across groups, and checks the link changed while the note stayed byte-for-byte the same. Unlinking by drag is unit-tested only. Other operating systems are not verified.
