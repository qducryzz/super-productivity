import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../fixtures/test.fixture';
import { NOTE_TEST_PROJECT, noteFrom, requestNote } from '../../utils/note-rest';

type StoreAccess = {
  dispatch: (action: unknown) => void;
  subscribe: (
    next: (state: {
      tasks: { entities: Record<string, { id: string; title: string }> };
    }) => void,
  ) => { unsubscribe: () => void };
};
type Helpers = { __e2eTestHelpers: { store: StoreAccess } };

// The web build cannot write links (that needs the designated desktop), so the
// link is set up through the store, as the SuperSync OKR spec does.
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
  await expect(toggle).toHaveCount(0);

  await workViewPage.addTask('Fix flaky login test');
  await workViewPage.addTask('Update onboarding copy');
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
  const group = (title: string): Locator =>
    page.locator('collapsible.task-section').filter({
      has: page.locator('.collapsible-title', { hasText: title }),
    });
  await expect(group('降低核心流程错误率')).toContainText('Fix flaky login test');
  await expect(group('降低核心流程错误率')).toContainText('Unverified');
  // An empty key result still shows, as a drop target.
  await expect(group('备份恢复通过验收')).toBeVisible();
  await expect(group('No key result')).toContainText('Update onboarding copy');
  await expect(group('No key result')).not.toContainText('Fix flaky login test');
  // Creating linked tasks needs the designated desktop.
  await expect(page.locator('project-okr-add-task form')).toHaveCount(0);
  if (process.env.SP_OKR_E2E_CAPTURE === '1') {
    await page.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath('key-result-view.png'),
    });
  }

  // The choice is this device's view state and survives a reload.
  await page.reload();
  await workViewPage.waitForTaskList();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(group('降低核心流程错误率')).toContainText('Fix flaky login test');

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('project-okr-view-header')).toHaveCount(0);
  await expect(taskPage.getTaskByText('Fix flaky login test')).toBeVisible();
  await expect(taskPage.getTaskByText('Update onboarding copy')).toBeVisible();
});
