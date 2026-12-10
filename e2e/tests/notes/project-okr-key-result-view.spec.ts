import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../fixtures/test.fixture';
import { NOTE_TEST_PROJECT, noteFrom, requestNote } from '../../utils/note-rest';

type OkrRef = { noteId: string; krId: string } | null;
type StoreAccess = {
  dispatch: (action: unknown) => void;
  subscribe: (
    next: (state: {
      tasks: {
        entities: Record<string, { id: string; title: string; okrRef?: OkrRef }>;
      };
    }) => void,
  ) => { unsubscribe: () => void };
};
type Helpers = { __e2eTestHelpers: { store: StoreAccess } };

const okrRefOf = (page: Page, title: string): Promise<OkrRef> =>
  page.evaluate((taskTitle) => {
    const { store } = (window as unknown as Helpers).__e2eTestHelpers;
    let ref: OkrRef = null;
    store
      .subscribe(({ tasks }) => {
        ref =
          Object.values(tasks.entities).find((t) => t.title.endsWith(taskTitle))
            ?.okrRef ?? null;
      })
      .unsubscribe();
    return ref;
  }, title);

type Box = { x: number; y: number; width: number; height: number };

const centerOf = (box: Box): { x: number; y: number } => {
  const halfWidth = box.width / 2;
  const halfHeight = box.height / 2;
  return { x: box.x + halfWidth, y: box.y + halfHeight };
};

/** A box once it stops moving: new rows animate in, and CDK needs real moves. */
const settledBox = async (locator: Locator): Promise<Box> => {
  let previous: Awaited<ReturnType<Locator['boundingBox']>> = null;
  await expect
    .poll(
      async () => {
        const box = await locator.boundingBox();
        const isSame =
          !!previous && !!box && JSON.stringify(box) === JSON.stringify(previous);
        previous = box;
        return isSame;
      },
      { intervals: [150] },
    )
    .toBe(true);
  return previous!;
};

const dragTask = async (
  page: Page,
  row: Locator,
  target: Locator,
  onLifted?: () => Promise<void>,
): Promise<void> => {
  const from = centerOf(await settledBox(row.locator('done-toggle').first()));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + 8, { steps: 3 });
  await onLifted?.();
  // CDK makes room in each list the pointer crosses, which moves the lists
  // below it, so aim again once the target stops moving.
  const firstAim = centerOf(await settledBox(target));
  await page.mouse.move(firstAim.x, firstAim.y, { steps: 15 });
  const finalAim = centerOf(await settledBox(target));
  await page.mouse.move(finalAim.x, finalAim.y, { steps: 5 });
  await page.mouse.up();
};

// Faster than dragging for the starting state; the drags below go through the UI.
const linkTask = (page: Page, title: string, okrRef: object): Promise<void> =>
  page.evaluate(
    ({ taskTitle, ref }) => {
      const { store } = (window as unknown as Helpers).__e2eTestHelpers;
      let id = '';
      store
        .subscribe(({ tasks }) => {
          id =
            Object.values(tasks.entities).find((t) => t.title.endsWith(taskTitle))?.id ??
            '';
        })
        .unsubscribe();
      store.dispatch({
        type: '[Task Shared] updateTask',
        task: { id, changes: { okrRef: ref } },
        meta: { isPersistent: true, entityType: 'TASK', entityId: id, opType: 'UPD' },
      });
    },
    { taskTitle: title, ref: okrRef },
  );

test('switches a project between its task list and its key results', async ({
  page,
  workViewPage,
  taskPage,
}, testInfo) => {
  const template = await readFile(resolve('tools/project-okr/template.md'), 'utf8');
  await page.goto(`/#/project/${NOTE_TEST_PROJECT}/tasks`);
  await workViewPage.waitForTaskList();

  const toggle = page.locator('.okr-view-btn');
  await expect(page.locator('.task-filter-btn')).toBeVisible();

  await workViewPage.addTask('Fix flaky login test');
  await workViewPage.addTask('Update onboarding copy');
  // Any project offers the key-result view; without a goal it lists the
  // tasks under "No key result".
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('project-okr-view-header')).toHaveCount(0);
  await expect(
    page.locator('collapsible.task-section', { hasText: 'No key result' }),
  ).toContainText('Update onboarding copy');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  const note = noteFrom(
    await requestNote(page, 'POST', undefined, {
      content: template,
      projectId: NOTE_TEST_PROJECT,
    }),
  );
  await linkTask(page, 'Fix flaky login test', { noteId: note.id, krId: 'KR-1' });

  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');

  await expect(page.locator('project-okr-view-header')).toContainText(
    '提高核心流程的可靠性',
  );
  // A key result's title is projected into the header (it renames in place).
  const group = (title: string): Locator =>
    page.locator('collapsible.task-section').filter({
      has: page.locator('.collapsible-header', { hasText: title }),
    });
  await expect(group('降低核心流程错误率')).toContainText('Fix flaky login test');
  // Unverified is the starting state, so the heading leaves it out.
  await expect(
    group('降低核心流程错误率').locator('.collapsible-header'),
  ).not.toContainText('Unverified');
  // An empty key result still shows, as a drop target.
  await expect(group('备份恢复通过验收')).toBeVisible();
  await expect(group('No key result')).toContainText('Update onboarding copy');
  await expect(group('No key result')).not.toContainText('Fix flaky login test');
  const taskIn = (title: string, taskTitle: string): Locator =>
    group(title).locator('task').filter({ hasText: taskTitle });
  // A key result's "Add task" opens the regular add-task bar; the new task is
  // linked to that key result. It writes only the task, so the web can too.
  const globalBar = page.locator('add-task-bar.global .main-input');
  // The + in the key result's heading (an empty one also has a row below).
  await group('备份恢复通过验收')
    .locator('.collapsible-header')
    .getByRole('button', { name: 'Add task to this key result' })
    .click();
  await expect(globalBar).toBeFocused();
  await globalBar.fill('Rehearse the restore');
  await globalBar.press('Enter');
  await expect(taskIn('备份恢复通过验收', 'Rehearse the restore')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(globalBar).toHaveCount(0);
  expect(await okrRefOf(page, 'Rehearse the restore')).toEqual({
    noteId: note.id,
    krId: 'KR-2',
  });
  // Adding a goal or key result edits notes, which needs the designated desktop.
  await expect(page.locator('project-okr-add-goal form')).toHaveCount(0);
  await expect(page.locator('project-okr-add-bar form')).toHaveCount(0);
  if (process.env.SP_OKR_E2E_CAPTURE === '1') {
    await page.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath('key-result-view.png'),
    });
  }

  // Dragging relinks on the web too: it writes the task, never the note.
  const reviewBefore = noteFrom(await requestNote(page, 'GET', note.id)).content;
  await dragTask(
    page,
    taskIn('No key result', 'Update onboarding copy'),
    group('备份恢复通过验收').locator('task-list').first(),
  );
  await expect
    .poll(() => okrRefOf(page, 'Update onboarding copy'))
    .toEqual({ noteId: note.id, krId: 'KR-2' });
  await expect(taskIn('备份恢复通过验收', 'Update onboarding copy')).toBeVisible();
  // ...and with its last task gone, "No key result" is no group any more:
  // a drop zone takes its place, and dropping there unlinks.
  await expect(group('No key result')).toHaveCount(0);
  // The zone says what it is for only while a task is dragged.
  const unlinkHint = page.locator('.okr-unlink-hint');
  await expect(unlinkHint).toBeHidden();
  await dragTask(
    page,
    taskIn('降低核心流程错误率', 'Fix flaky login test'),
    page.locator('.okr-unlink-zone task-list'),
    () => expect(unlinkHint).toBeVisible(),
  );
  await expect.poll(() => okrRefOf(page, 'Fix flaky login test')).toBeNull();
  await expect(taskIn('No key result', 'Fix flaky login test')).toBeVisible();
  expect(noteFrom(await requestNote(page, 'GET', note.id)).content).toBe(reviewBefore);

  // Key results are note definitions: on the web their headers offer no
  // menu and no drag handle to reorder them.
  await expect(page.locator('project-okr-result-summary .menu-anchor')).toHaveCount(0);
  await expect(page.locator('collapsible.task-section .is-drag-handle')).toHaveCount(0);

  // The detail panel opens from a header; on the web it is read-only.
  const panel = page.locator('project-okr-panel');
  await group('降低核心流程错误率')
    .locator('project-okr-result-summary .open-btn')
    .click();
  await expect(panel).toContainText('降低核心流程错误率');
  await expect(panel).toContainText('Unverified');
  await expect(panel.locator('.more-btn')).toHaveCount(0);
  await expect(panel.locator('form')).toHaveCount(0);
  await expect(page.locator('project-okr-add-bar form')).toHaveCount(0);
  await page.locator('project-okr-view-header button[mat-button]').click();
  await expect(panel).toContainText('提高核心流程的可靠性');

  // A second goal (its own review note) shows below the first with its own
  // key results; the same key-result ids stay apart.
  const second = noteFrom(
    await requestNote(page, 'POST', undefined, {
      content: template
        .replace('提高核心流程的可靠性', '扩大社区')
        .replace('降低核心流程错误率', '论坛上线')
        .replace('备份恢复通过验收', '新成员入门'),
      projectId: NOTE_TEST_PROJECT,
    }),
  );
  await expect(page.locator('project-okr-view-header')).toHaveCount(2);
  await expect(page.locator('project-okr-view-header').nth(1)).toContainText('扩大社区');
  await linkTask(page, 'Update onboarding copy', { noteId: second.id, krId: 'KR-2' });
  await expect(taskIn('新成员入门', 'Update onboarding copy')).toBeVisible();
  await expect(taskIn('备份恢复通过验收', 'Update onboarding copy')).toHaveCount(0);
  await linkTask(page, 'Update onboarding copy', { noteId: note.id, krId: 'KR-2' });

  // The choice is this device's view state and survives a reload, as do the links.
  await page.reload();
  await workViewPage.waitForTaskList();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(taskIn('备份恢复通过验收', 'Update onboarding copy')).toBeVisible();
  await expect(taskIn('No key result', 'Fix flaky login test')).toBeVisible();

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('project-okr-view-header')).toHaveCount(0);
  await expect(taskPage.getTaskByText('Fix flaky login test')).toBeVisible();
  await expect(taskPage.getTaskByText('Update onboarding copy')).toBeVisible();
});
