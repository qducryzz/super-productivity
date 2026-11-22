const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdir, mkdtemp, readdir, readFile, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { _electron: electron, expect } = require('@playwright/test');

const appUrl = process.env.E2E_BASE_URL ?? 'http://localhost:4242';
const tmp = path.resolve('.tmp');

async function run() {
  const workspace = await mkdtemp(path.join(tmp, 'project-okr-electron-'));
  const bindings = path.join(workspace, 'bindings');
  const config = path.join(workspace, 'config');
  await mkdir(config);
  let app;
  try {
    app = await electron.launch({
      args: [
        '.',
        '--no-sandbox',
        '--disable-gpu',
        `--user-data-dir=${path.join(workspace, 'profile')}`,
        `--custom-url=${appUrl}`,
      ],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        SP_FORCE_LOCAL_REST_API: '0',
        SP_OKR_TEST_BINDINGS_DIR: bindings,
        APPDATA: config,
        XDG_CONFIG_HOME: config,
        XDG_CACHE_HOME: config,
        XDG_DATA_HOME: config,
      },
      timeout: 60000,
    });
    const page = await app.firstWindow();
    await page.addInitScript(() => {
      if (location.protocol === 'http:' || location.protocol === 'https:') {
        localStorage.setItem('SUP_ONBOARDING_PRESET_DONE', 'true');
        localStorage.setItem('SUP_ONBOARDING_HINTS_DONE', 'true');
        localStorage.setItem('SUP_EXAMPLE_TASKS_CREATED', 'true');
        localStorage.setItem('SUP_IS_SHOW_TOUR', 'true');
      }
    });
    await page.goto(`${appUrl}/#/project/INBOX_PROJECT/tasks`);
    await page.locator('.project-settings-btn').click({ timeout: 60000 });
    await page.getByRole('menuitem', { name: 'Goals and results' }).click();
    const dialog = page.locator('project-okr-dialog');
    await dialog.getByRole('button', { name: 'Set goals and results' }).click();
    await dialog.getByLabel('Goal', { exact: true }).fill('A safer offline workflow');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(
      dialog.getByText('Add a key result before allowing automatic maintenance.'),
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Allow automatic maintenance' }),
    ).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Edit goal and definitions' }).click();
    await dialog.getByRole('button', { name: 'Add key result' }).click();
    await dialog.getByLabel('Key result name').fill('Improve success rate');
    await dialog.getByLabel('Unit', { exact: true }).fill('%');
    await dialog.getByLabel('Baseline', { exact: true }).fill('25');
    await dialog.getByLabel('Target', { exact: true }).fill('80');
    await dialog.getByLabel('How this is measured').fill('Offline reliability run');
    await dialog.getByRole('button', { name: 'Add key result' }).click();
    await dialog.getByLabel('Key result name').nth(1).fill('Backup restored');
    await dialog.getByLabel('Result type').nth(1).selectOption('acceptance');
    await dialog
      .getByLabel('Acceptance criteria')
      .fill('Restore matches the expected data');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog.getByText('Improve success rate')).toBeVisible();
    assert.deepEqual(await readdir(bindings).catch(() => []), []);
    await dialog.getByRole('button', { name: 'Allow automatic maintenance' }).click();
    await page
      .locator('dialog-confirm')
      .getByRole('button', { name: 'Allow automatic maintenance' })
      .click();
    await expect(
      dialog.getByRole('button', { name: 'Pause automatic maintenance' }),
    ).toBeVisible();
    const [file] = await readdir(bindings);
    const approved = JSON.parse(await readFile(path.join(bindings, file), 'utf8'));
    assert.equal(approved.projectId, 'INBOX_PROJECT');
    assert.match(approved.approved.definitionText, /A safer offline workflow/);

    // Simulate a tool process that checkpointed a candidate but never managed
    // to confirm the outcome. The authoritative note still has the old text.
    const { digest, parseReview, replaceProgress } =
      await import('../../tools/project-okr/format.mjs');
    const note = await page.evaluate(async (id) => {
      const response = await window.__e2eTestHelpers.requestNote({
        path: `/notes/${id}`,
        query: {},
        requestId: 'desktop-smoke',
        method: 'GET',
      });
      return response.body.data;
    }, approved.noteId);
    const parsed = parseReview(note.content);
    const proposed = {
      krId: parsed.keyResults[0].krId,
      observation: { value: 60 },
      explanation: 'Proposed offline result.',
      verifiedAt: new Date().toISOString(),
      evidence: [{ label: 'Verification', ref: 'run:unconfirmed' }],
    };
    const replacement = replaceProgress(note.content, parsed, [proposed]);
    const pending = {
      ...approved,
      snapshot: null,
      pending: {
        snapshotId: randomUUID(),
        requestHash: digest(JSON.stringify([proposed])),
        candidate: replacement.candidate,
        updatedKrIds: replacement.updatedKrIds,
      },
    };
    const bindingFile = path.join(bindings, file);
    await writeFile(bindingFile, JSON.stringify(pending));
    const unchecked = await page.evaluate(
      (current) =>
        window.ea.projectOkrMaintenance({
          action: 'approve',
          noteId: current.id,
          projectId: current.projectId,
          expectedContent: current.content,
        }),
      note,
    );
    assert.deepEqual(unchecked, { status: 'blocked', reason: 'outcome_unknown' });
    await dialog.getByRole('button', { name: 'Close' }).click();
    await page.locator('.project-settings-btn').click();
    await page.getByRole('menuitem', { name: 'Goals and results' }).click();
    await dialog.getByRole('button', { name: 'Review the pending write' }).click();
    const pendingDialog = page.locator('dialog-confirm');
    await expect(
      pendingDialog.getByText('An earlier update could not be confirmed.', {
        exact: false,
      }),
    ).toBeVisible();
    await expect(
      pendingDialog.getByText('A safer offline workflow', { exact: false }),
    ).toBeVisible();
    pending.pending.snapshotId = randomUUID();
    await writeFile(bindingFile, JSON.stringify(pending));
    await pendingDialog
      .getByRole('button', { name: 'Accept these saved results' })
      .click();
    await expect(
      dialog.getByRole('status').filter({ hasText: 'previous write is unresolved' }),
    ).toBeVisible();
    assert.equal(
      JSON.parse(await readFile(bindingFile, 'utf8')).pending.snapshotId,
      pending.pending.snapshotId,
    );
    await dialog.getByRole('button', { name: 'Review the pending write' }).click();
    await pendingDialog
      .getByRole('button', { name: 'Accept these saved results' })
      .click();
    await expect(
      dialog.getByRole('button', { name: 'Pause automatic maintenance' }),
    ).toBeVisible();
    assert.equal(JSON.parse(await readFile(bindingFile, 'utf8')).pending, null);

    const initialNumeric = dialog
      .locator('section')
      .filter({ hasText: 'Improve success rate' });
    await initialNumeric.getByText('Evidence and tasks').click();
    await initialNumeric.getByRole('button', { name: 'Correct result' }).click();
    await dialog.getByRole('button', { name: 'Reset to unverified' }).click();
    await page
      .locator('dialog-confirm')
      .getByRole('button', { name: 'Reset to unverified' })
      .click();
    await expect
      .poll(async () => JSON.parse(await readFile(bindingFile, 'utf8')).pause)
      .toBe('manual_pause');
    await expect(
      dialog.getByRole('button', { name: 'Review and resume maintenance' }),
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Review and resume maintenance' }).click();
    await page
      .locator('dialog-confirm')
      .getByRole('button', { name: 'Allow automatic maintenance' })
      .click();
    await expect(
      dialog.getByRole('button', { name: 'Pause automatic maintenance' }),
    ).toBeVisible();

    // An explicit reset from an unverified baseline must still compare that
    // baseline when a successful tool write arrives while confirmation is open.
    const acceptanceSection = dialog
      .locator('section')
      .filter({ hasText: 'Backup restored' });
    await acceptanceSection.getByText('Evidence and tasks').click();
    await acceptanceSection.getByRole('button', { name: 'Correct result' }).click();
    await dialog.getByRole('button', { name: 'Reset to unverified' }).click();
    const verifiedByTool = replaceProgress(note.content, parsed, [
      {
        ...proposed,
        krId: parsed.keyResults[1].krId,
        observation: { status: 'met' },
      },
    ]).candidate;
    const updatedByTool = await page.evaluate(
      ({ current, content }) =>
        window.__e2eTestHelpers.requestNote({
          path: `/notes/${current.id}`,
          query: {},
          requestId: 'desktop-reset-race',
          method: 'PATCH',
          body: {
            content,
            expected: { content: current.content, projectId: current.projectId },
          },
        }),
      { current: note, content: verifiedByTool },
    );
    assert.equal(updatedByTool.status, 200);
    await page
      .locator('dialog-confirm')
      .getByRole('button', { name: 'Reset to unverified' })
      .click();
    await expect(
      dialog.getByRole('status').filter({ hasText: 'The saved note changed' }),
    ).toBeVisible();
    await expect(dialog.getByLabel('Current result')).toBeVisible();
    assert.equal(JSON.parse(await readFile(bindingFile, 'utf8')).pause, 'manual_pause');
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    const numeric = dialog.locator('section').filter({ hasText: 'Improve success rate' });
    await numeric.getByText('Evidence and tasks').click();
    await numeric.getByRole('button', { name: 'Correct result' }).click();
    await dialog.getByLabel('Current result').fill('76');
    await dialog.getByLabel('Evidence name').fill('Run result');
    await dialog.getByLabel('Evidence reference').fill('run:76');
    await dialog.getByLabel('Explanation').fill('Verified the actual result.');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(numeric.getByText('76 %', { exact: true })).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Review and resume maintenance' }),
    ).toBeVisible();
    assert.equal(
      JSON.parse(await readFile(path.join(bindings, file), 'utf8')).pause,
      'manual_pause',
    );
    await numeric.getByText('Evidence and tasks').click();
    await expect(numeric.getByText('run:76', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Review and resume maintenance' }).click();
    await page
      .locator('dialog-confirm')
      .getByRole('button', { name: 'Allow automatic maintenance' })
      .click();
    await expect(
      dialog.getByRole('button', { name: 'Pause automatic maintenance' }),
    ).toBeVisible();

    // The project's own task list grouped by key result: adding under a key
    // result and dragging across groups write only the tasks' links.
    await dialog.getByRole('button', { name: 'Close' }).click();
    const readNote = () =>
      page.evaluate(async (id) => {
        const response = await window.__e2eTestHelpers.requestNote({
          path: `/notes/${id}`,
          query: {},
          requestId: 'desktop-key-result-view',
          method: 'GET',
        });
        return response.body.data.content;
      }, approved.noteId);
    const linkOf = (title) =>
      page.evaluate((taskTitle) => {
        let ref;
        window.__e2eTestHelpers.store
          .subscribe(({ tasks }) => {
            ref = Object.values(tasks.entities).find(
              (item) => item.title === taskTitle,
            )?.okrRef;
          })
          .unsubscribe();
        return ref ?? null;
      }, title);
    // A key result's title is projected into the header (it renames in place).
    const krGroup = (title) =>
      page.locator('collapsible.task-section').filter({
        has: page.locator('.collapsible-header', { hasText: title }),
      });
    const taskIn = (group, title) => group.locator('task').filter({ hasText: title });
    const viewToggle = page.locator('.okr-view-btn');
    const reviewBeforeView = await readNote();
    await viewToggle.click();
    await expect(viewToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('project-okr-view-header')).toContainText(
      'A safer offline workflow',
    );
    const successGroup = krGroup('Improve success rate');
    const restoreGroup = krGroup('Backup restored');
    await expect(successGroup).toContainText('76 %');
    const addTo = async (group, title) => {
      const field = group.getByLabel('Add task to this key result');
      await field.fill(title);
      await field.press('Enter');
      await expect(field).toHaveValue('');
      await expect(taskIn(group, title)).toBeVisible();
    };
    await addTo(successGroup, 'Profile offline sync');
    await addTo(restoreGroup, 'Verify the restore drill');
    const successRef = await linkOf('Profile offline sync');
    const restoreRef = await linkOf('Verify the restore drill');
    assert.equal(successRef.noteId, approved.noteId);
    assert.equal(restoreRef.noteId, approved.noteId);
    assert.notEqual(restoreRef.krId, successRef.krId);

    // A CDK drag needs real pointer moves; Playwright's dragTo is too fast.
    // New rows animate in, so measure only once a box stops moving.
    const settledBox = async (locator) => {
      let previous;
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
      return previous;
    };
    const grip = await settledBox(
      taskIn(restoreGroup, 'Verify the restore drill').locator('done-toggle').first(),
    );
    const target = await settledBox(successGroup.locator('task-list').first());
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 + 8, {
      steps: 3,
    });
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, {
      steps: 15,
    });
    await page.mouse.up();
    // CDK moves the row in the DOM before the async drop handler writes, so
    // wait for the store rather than trusting the rows.
    await expect.poll(() => linkOf('Verify the restore drill')).toEqual(successRef);
    await expect(taskIn(successGroup, 'Verify the restore drill')).toBeVisible();
    await expect(taskIn(restoreGroup, 'Verify the restore drill')).toHaveCount(0);
    assert.equal(await readNote(), reviewBeforeView);
    if (process.env.SP_OKR_E2E_CAPTURE === '1') {
      const screenshots = path.join(tmp, 'okr-acceptance');
      await mkdir(screenshots, { recursive: true });
      await page.screenshot({
        animations: 'disabled',
        path: path.join(screenshots, 'desktop-key-result-view.png'),
      });
    }

    // Editing like tasks, on a throwaway key result: add from the bar, finish
    // the draft in the detail panel, rename in the list, edit the target,
    // record a result, remove it. Each confirmed field is one note save.
    const panel = page.locator('project-okr-panel');
    const addBar = page.locator('project-okr-add-bar input');
    await addBar.fill('Ship docs from 2 to 5 pages');
    await expect(page.locator('project-okr-add-bar')).toContainText('Numeric');
    await addBar.press('Enter');
    await expect(panel).toContainText('Draft');
    const measurement = panel.getByLabel('How this is measured');
    await expect(measurement).toBeFocused();
    const beforeDraftSave = await readNote();
    await measurement.fill('Pages reviewed in the guide');
    assert.equal(await readNote(), beforeDraftSave, 'a draft is not saved early');
    await panel.getByRole('button', { name: 'Save', exact: true }).click();
    const docsGroup = krGroup('Ship docs');
    await expect(docsGroup).toBeVisible();
    await expect.poll(readNote).toContain('Pages reviewed in the guide');

    await docsGroup.locator('project-okr-group-title task-title').click();
    // While editing, the title is a textarea's value, not header text, so the
    // group can no longer be found by its title; only one title edits at once.
    const titleField = page.locator('project-okr-group-title textarea');
    await titleField.fill('Ship the guide');
    await titleField.press('Enter');
    await expect.poll(readNote).toContain('Ship the guide');
    const guideGroup = krGroup('Ship the guide');

    await guideGroup.locator('project-okr-result-summary .open-btn').click();
    await expect(panel.locator('task-title')).toContainText('Ship the guide');
    await panel.locator('task-detail-item').filter({ hasText: 'Target' }).click();
    await panel.getByLabel('Target', { exact: true }).fill('6');
    await panel.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(panel).toContainText('≥ 6 pages');
    await expect.poll(readNote).toContain('目标值：6');

    await panel.locator('task-detail-item').filter({ hasText: 'Current result' }).click();
    await panel.getByLabel(/Current result/).fill('3');
    await panel.getByLabel('Evidence name').fill('Guide review');
    await panel.getByLabel('Evidence reference').fill('doc:guide-1');
    await panel.getByLabel('Explanation').fill('Counted reviewed pages.');
    await panel.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(panel).toContainText('3 pages');
    await expect(panel).toContainText('Automatic maintenance is paused');

    await panel.locator('.more-btn').click();
    await page.getByRole('menuitem', { name: 'Remove key result' }).click();
    await page
      .locator('dialog-confirm')
      .getByRole('button', { name: 'Remove key result' })
      .click();
    await expect(guideGroup).toHaveCount(0);
    await expect.poll(readNote).not.toContain('Ship the guide');
    if (process.env.SP_OKR_E2E_CAPTURE === '1') {
      await successGroup.locator('project-okr-result-summary .open-btn').click();
      await page.screenshot({
        animations: 'disabled',
        path: path.join(tmp, 'okr-acceptance', 'desktop-key-result-panel.png'),
      });
    }
    // In this narrow window an open right panel leaves the title bar no room
    // for its buttons; close it as the panel's close or a task selection would.
    await page.evaluate(() =>
      window.__e2eTestHelpers.store.dispatch({
        type: '[Layout] Hide Non-Task Side Panel',
      }),
    );
    await expect(panel).toHaveCount(0);

    await viewToggle.click();
    await expect(viewToggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('project-okr-view-header')).toHaveCount(0);

    await page.locator('.project-settings-btn').click();
    await page.getByRole('menuitem', { name: 'Goals and results' }).click();
    await numeric.getByText('Evidence and tasks').click();
    await numeric.getByRole('button', { name: 'Link task' }).click();
    await numeric.getByLabel('New task title').fill('Run a new offline check');
    await numeric.getByRole('button', { name: 'Create linked task' }).click();
    await expect(
      numeric.getByRole('button', { name: 'Run a new offline check' }),
    ).toBeVisible();
    await numeric.getByRole('checkbox', { name: 'Run a new offline check' }).check();
    await expect(numeric.getByText('76 %', { exact: true })).toBeVisible();
    if (process.env.SP_OKR_E2E_CAPTURE === '1') {
      const screenshots = path.join(tmp, 'okr-acceptance');
      await mkdir(screenshots, { recursive: true });
      await dialog
        .locator('mat-dialog-content')
        .evaluate((content) => content.scrollTo(0, 0));
      await page.screenshot({
        animations: 'disabled',
        path: path.join(screenshots, 'frontend-review-details.png'),
      });
      await numeric.getByText('Evidence and tasks').click();
      await page.screenshot({
        animations: 'disabled',
        path: path.join(screenshots, 'frontend-review.png'),
      });
      await numeric.getByText('Evidence and tasks').click();
    }
    await numeric.getByRole('button', { name: 'Remove key result' }).click();
    // The delete prompt replaces the task rows (and their checkboxes) a frame later.
    await expect(
      dialog.getByText('Remove this key result and its recorded evidence?'),
    ).toBeVisible();
    await expect(dialog.getByRole('checkbox')).not.toBeChecked();
    await dialog.getByRole('button', { name: 'Remove key result' }).click();
    await expect(dialog.getByText('Inactive task links')).toBeVisible();
    await expect(dialog.getByText('Run a new offline check')).toBeVisible();

    const acceptance = dialog.locator('section').filter({ hasText: 'Backup restored' });
    await acceptance.getByText('Evidence and tasks').click();
    await acceptance.getByRole('button', { name: 'Link task' }).click();
    await acceptance.getByLabel('New task title').fill('An expendable task');
    await acceptance.getByRole('button', { name: 'Create linked task' }).click();
    await acceptance.getByRole('button', { name: 'Remove key result' }).click();
    await expect(
      dialog.getByText('Remove this key result and its recorded evidence?'),
    ).toBeVisible();
    await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button', { name: 'Remove key result' }).click();
    const deleteTasks = page.locator('dialog-confirm');
    await expect(deleteTasks.getByText('An expendable task')).toBeVisible();
    await expect(deleteTasks.getByText('Run a new offline check')).toHaveCount(0);
    await deleteTasks.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(
      dialog.getByText('Add a key result before allowing automatic maintenance.'),
    ).toBeVisible();
    await expect(dialog.getByText('Run a new offline check')).toBeVisible();
    await expect(page.locator('task').getByText('An expendable task')).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Edit goal and definitions' }).click();
    await dialog.getByRole('button', { name: 'Add key result' }).click();
    await dialog.getByLabel('Key result name').fill('Protect existing work');
    await dialog.getByLabel('Result type').selectOption('acceptance');
    await dialog.getByLabel('Acceptance criteria').fill('Check family before deletion');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    const protectedKr = dialog
      .locator('section')
      .filter({ hasText: 'Protect existing work' });
    await protectedKr.getByText('Evidence and tasks').click();
    await protectedKr.getByRole('button', { name: 'Link task' }).click();
    await protectedKr.getByLabel('New task title').fill('Family under review');
    await protectedKr.getByRole('button', { name: 'Create linked task' }).click();
    await protectedKr.getByRole('button', { name: 'Remove key result' }).click();
    await expect(
      dialog.getByText('Remove this key result and its recorded evidence?'),
    ).toBeVisible();
    await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button', { name: 'Remove key result' }).click();
    await expect(deleteTasks.getByText('Family under review')).toBeVisible();
    const childId = randomUUID();
    await page.evaluate((id) => {
      const { store } = window.__e2eTestHelpers;
      let parent;
      store
        .subscribe(({ tasks }) => {
          parent = Object.values(tasks.entities).find(
            (item) => item.title === 'Family under review',
          );
        })
        .unsubscribe();
      const { okrRef, ...baseline } = parent;
      store.dispatch({
        type: '[Task] Add SubTask',
        parentId: parent.id,
        task: { ...baseline, id, parentId: parent.id, title: 'Unlisted child' },
        meta: { isPersistent: true, entityType: 'TASK', entityId: id, opType: 'CRT' },
      });
      store.dispatch({
        type: '[Task Shared] updateTask',
        task: { id: parent.id, changes: { subTaskIds: [] } },
        meta: {
          isPersistent: true,
          entityType: 'TASK',
          entityId: parent.id,
          opType: 'UPD',
        },
      });
    }, childId);
    await deleteTasks.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(
      dialog.getByRole('status').filter({ hasText: 'could not all be deleted' }),
    ).toBeVisible();
    const family = await page.evaluate((id) => {
      const { store } = window.__e2eTestHelpers;
      let taskData;
      store
        .subscribe(({ tasks }) => {
          const child = tasks.entities[id];
          taskData = {
            child: child?.title,
            parent: tasks.entities[child?.parentId]?.title,
          };
        })
        .unsubscribe();
      return taskData;
    }, childId);
    assert.deepEqual(family, { child: 'Unlisted child', parent: 'Family under review' });
    await dialog.getByRole('button', { name: 'Close' }).click();
    console.log('Desktop OKR smoke passed');
  } finally {
    await app?.close();
    assert.equal(path.dirname(workspace), tmp);
    await rm(workspace, { recursive: true, force: true });
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
