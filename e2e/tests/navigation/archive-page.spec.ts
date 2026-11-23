import { expect, test } from '../../fixtures/test.fixture';

test.describe('Archive page', () => {
  test('lists archived tasks in one flat list, searches and restores them', async ({
    page,
    workViewPage,
    taskPage,
    testPrefix,
  }) => {
    await workViewPage.waitForTaskList();
    const rigging = `${testPrefix}-Rig the character`;
    const exportTask = `${testPrefix}-Export glTF`;
    await workViewPage.addTask(rigging);
    await workViewPage.addTask(exportTask);
    // Rows animate and reorder as they finish: retry the first undone row's
    // toggle until none is left, as the archive-subtasks spec does.
    const undone = page.locator('task:not(.isDone):visible');
    await expect
      .poll(
        async () => {
          const remaining = await undone.count();
          if (remaining) {
            await undone
              .first()
              .locator('done-toggle')
              .first()
              .click({ force: true })
              .catch(() => {});
          }
          return remaining;
        },
        { timeout: 30000, intervals: [300] },
      )
      .toBe(0);
    await expect(page.locator('task.isDone')).toHaveCount(2);
    // Finish Day archives the completed tasks.
    await page.locator('.e2e-finish-day').click();
    await expect(page.locator('daily-summary')).toBeVisible();
    await page.locator('daily-summary .daily-summary-actions button').click();
    await expect(page.locator('task-list').first()).toBeVisible();
    await expect(taskPage.getTaskByText(rigging)).toHaveCount(0);

    // The side nav's Archive opens the flat list, titled like a section.
    await page
      .locator('magic-side-nav')
      .getByRole('menuitem', { name: 'Archive' })
      .click();
    await expect(page).toHaveURL(/\/#\/archive$/);
    const archive = page.locator('archive-page');
    const row = (title: string): ReturnType<typeof archive.locator> =>
      archive.locator('.task-row').filter({ hasText: title });
    await expect(row(rigging)).toBeVisible();
    await expect(row(exportTask)).toBeVisible();
    await expect(row(rigging)).toContainText('Inbox');
    await expect(row(rigging)).toContainText('Done');

    await archive.getByLabel('Search archived tasks').fill('glTF');
    await expect(row(exportTask)).toBeVisible();
    await expect(row(rigging)).toHaveCount(0);
    await archive.getByLabel('Search archived tasks').fill('');

    // Restore moves the task back into Today and off the list.
    await row(rigging).getByRole('button', { name: 'Restore task from archive' }).click();
    await page.locator('dialog-confirm').getByRole('button', { name: 'Do it!' }).click();
    await expect(row(rigging)).toHaveCount(0);
    await expect(row(exportTask)).toBeVisible();
    await page.goto('/#/tag/TODAY/tasks');
    await expect(taskPage.getTaskByText(rigging)).toBeVisible();
  });
});
