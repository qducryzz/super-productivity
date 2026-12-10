const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdir, mkdtemp, readdir, readFile, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { _electron: electron, expect } = require('@playwright/test');

const appUrl = process.env.E2E_BASE_URL ?? 'http://localhost:4242';
const tmp = path.resolve('.tmp');
const isCapture = process.env.SP_OKR_E2E_CAPTURE === '1';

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

    const dialog = page.locator('project-okr-dialog');
    const panel = page.locator('project-okr-panel');
    const confirmBox = page.locator('dialog-confirm');
    const viewToggle = page.locator('.okr-view-btn');
    const addBar = page.locator('project-okr-add-bar input');
    const screenshots = path.join(tmp, 'okr-acceptance');
    // In this narrow window an open side panel leaves the title bar no room for
    // its buttons; close it as the panel's close or a task selection would.
    const closePanel = async () => {
      await page.evaluate(() =>
        window.__e2eTestHelpers.store.dispatch({
          type: '[Layout] Hide Non-Task Side Panel',
        }),
      );
      await expect(panel).toHaveCount(0);
    };
    const openDialog = async () => {
      if (await panel.count()) await closePanel();
      await page.locator('.project-settings-btn').click({ timeout: 60000 });
      await page.getByRole('menuitem', { name: 'Goals and results' }).click();
      await expect(dialog).toBeVisible();
    };
    const closeDialog = async () => {
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(dialog).toHaveCount(0);
    };
    const krGroup = (title) =>
      page.locator('collapsible.task-section').filter({
        has: page.locator('.collapsible-header', { hasText: title }),
      });
    // Clicking a key result's header opens its detail panel.
    const openKr = async (title) => {
      await krGroup(title).locator('.collapsible-title').click();
      await expect(panel.locator('task-title')).toContainText(title);
    };
    // The definition is a list of `.prop` rows; the current result is the
    // header's `.result` block. Both edit in place on click.
    const panelRow = (label) => panel.locator('.prop').filter({ hasText: label });
    const panelResult = panel.locator('.result');
    const savePanel = () =>
      panel.getByRole('button', { name: 'Save', exact: true }).click();
    // A line in the add bar opens a draft; it saves once the missing field is filled.
    // The line shows by itself only for a goal without a key result; after
    // that the + on the goal's header asks for it.
    // Asking always (it also works while the line already shows) avoids
    // racing the line folding away once the first key result is saved.
    const showAddBar = async () => {
      await page.locator('project-okr-view-header .add-kr-btn').first().click();
      await expect(addBar).toBeFocused();
    };
    const addKr = async (line, field, value) => {
      await showAddBar();
      await addBar.fill(line);
      await addBar.press('Enter');
      const input = panel.getByLabel(field);
      await expect(input).toBeFocused();
      await input.fill(value);
      await savePanel();
      await expect(panel.locator('.draft-title')).toHaveCount(0);
    };
    const removeKr = async (title) => {
      await openKr(title);
      await panel.locator('.more-btn').click();
      await page.getByRole('menuitem', { name: 'Remove key result' }).click();
      await confirmBox.getByRole('button', { name: 'Remove key result' }).click();
      await expect(krGroup(title)).toHaveCount(0);
    };
    // The header's own menu removes a key result without opening the panel.
    const removeKrFromHeader = async (title) => {
      await krGroup(title).locator('.collapsible-title').click({ button: 'right' });
      const remove = page.getByRole('menuitem', { name: 'Remove key result' });
      await expect(remove).toBeVisible();
      if (isCapture) {
        await page.screenshot({
          animations: 'disabled',
          path: path.join(screenshots, 'desktop-key-result-menu.png'),
        });
      }
      await remove.click();
      await expect(panel).toHaveCount(0);
      await confirmBox.getByRole('button', { name: 'Remove key result' }).click();
      await expect(krGroup(title)).toHaveCount(0);
    };
    const getNote = (id) =>
      page.evaluate(async (noteId) => {
        const response = await window.__e2eTestHelpers.requestNote({
          path: `/notes/${noteId}`,
          query: {},
          requestId: 'desktop-smoke',
          method: 'GET',
        });
        return response.body.data;
      }, id);

    // Creating a review asks only for the goal, then shows the key-result
    // view with the goal in the panel. The dialog has no edit modes left.
    await openDialog();
    await dialog.getByRole('button', { name: 'Set goals and results' }).click();
    await dialog.getByLabel('Goal', { exact: true }).fill('A safer offline workflow');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(viewToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.locator('task-title')).toContainText('A safer offline workflow');
    await openDialog();
    await expect(
      dialog.getByText('Add a key result before allowing automatic maintenance.'),
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Allow automatic maintenance' }),
    ).toHaveCount(0);
    await expect(
      dialog.getByRole('button', { name: 'Edit goal and definitions' }),
    ).toHaveCount(0);
    await closeDialog();

    await addKr(
      'Improve success rate from 25% to 80%',
      'How this is measured',
      'Offline reliability run',
    );
    await addKr(
      'Backup restored',
      'Acceptance criteria',
      'Restore matches the expected data',
    );
    await expect(krGroup('Improve success rate')).toBeVisible();
    await expect(krGroup('Backup restored')).toBeVisible();
    assert.deepEqual(await readdir(bindings).catch(() => []), []);

    // Automatic maintenance stays in the dialog.
    await openDialog();
    await dialog.getByRole('button', { name: 'Allow automatic maintenance' }).click();
    await confirmBox.getByRole('button', { name: 'Allow automatic maintenance' }).click();
    await expect(
      dialog.getByRole('button', { name: 'Pause automatic maintenance' }),
    ).toBeVisible();
    const [file] = await readdir(bindings);
    const bindingFile = path.join(bindings, file);
    const readBinding = async () => JSON.parse(await readFile(bindingFile, 'utf8'));
    const approved = await readBinding();
    assert.equal(approved.projectId, 'INBOX_PROJECT');
    assert.match(approved.approved.definitionText, /A safer offline workflow/);

    // Simulate a tool process that checkpointed a candidate but never managed
    // to confirm the outcome. The authoritative note still has the old text.
    const { digest, parseReview, replaceProgress } =
      await import('../../tools/project-okr/format.mjs');
    const note = await getNote(approved.noteId);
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
    await closeDialog();
    await openDialog();
    await dialog.getByRole('button', { name: 'Review the pending write' }).click();
    await expect(
      confirmBox.getByText('An earlier update could not be confirmed.', { exact: false }),
    ).toBeVisible();
    await expect(
      confirmBox.getByText('A safer offline workflow', { exact: false }),
    ).toBeVisible();
    pending.pending.snapshotId = randomUUID();
    await writeFile(bindingFile, JSON.stringify(pending));
    await confirmBox.getByRole('button', { name: 'Accept these saved results' }).click();
    await expect(
      dialog.getByRole('status').filter({ hasText: 'previous write is unresolved' }),
    ).toBeVisible();
    assert.equal((await readBinding()).pending.snapshotId, pending.pending.snapshotId);
    await dialog.getByRole('button', { name: 'Review the pending write' }).click();
    await confirmBox.getByRole('button', { name: 'Accept these saved results' }).click();
    await expect(
      dialog.getByRole('button', { name: 'Pause automatic maintenance' }),
    ).toBeVisible();
    assert.equal((await readBinding()).pending, null);
    await closeDialog();

    const resumeMaintenance = async () => {
      await openDialog();
      await dialog.getByRole('button', { name: 'Review and resume maintenance' }).click();
      await confirmBox
        .getByRole('button', { name: 'Allow automatic maintenance' })
        .click();
      await expect(
        dialog.getByRole('button', { name: 'Pause automatic maintenance' }),
      ).toBeVisible();
      await closeDialog();
    };

    // Recording and resetting a result from the panel pause maintenance, as
    // the dialog's corrections did. Accepting the unconfirmed write kept the
    // saved note, so the result starts unverified and reset is offered only
    // once there is a result.
    await openKr('Improve success rate');
    await expect(panelResult).toContainText('Unverified');
    await panelResult.click();
    await panel.getByLabel(/Current result/).fill('60');
    await panel.getByLabel('Evidence name').fill('Verification');
    await panel.getByLabel('Evidence reference').fill('run:60');
    await panel.getByLabel('Explanation').fill('First measured run.');
    await savePanel();
    await expect(panelResult).toContainText('60 %');
    await expect.poll(async () => (await readBinding()).pause).toBe('manual_pause');
    await expect(panel).toContainText('Maintenance paused');
    await panel.locator('.more-btn').click();
    await page.getByRole('menuitem', { name: 'Reset to unverified' }).click();
    await confirmBox.getByRole('button', { name: 'Reset to unverified' }).click();
    await expect(panelResult).toContainText('Unverified');
    assert.equal((await readBinding()).pause, 'manual_pause');
    await resumeMaintenance();

    // A tool write lands while a result is being recorded: the panel's save is
    // refused against the note it started from, and the typed values stay.
    await openKr('Backup restored');
    await panelResult.click();
    await panel.getByLabel('Evidence name').fill('Manual check');
    const beforeTool = await getNote(approved.noteId);
    const parsedBefore = parseReview(beforeTool.content);
    const verifiedByTool = replaceProgress(beforeTool.content, parsedBefore, [
      {
        ...proposed,
        krId: parsedBefore.keyResults[1].krId,
        observation: { status: 'met' },
        verifiedAt: new Date().toISOString(),
      },
    ]).candidate;
    const updatedByTool = await page.evaluate(
      ({ current, content }) =>
        window.__e2eTestHelpers.requestNote({
          path: `/notes/${current.id}`,
          query: {},
          requestId: 'desktop-record-race',
          method: 'PATCH',
          body: {
            content,
            expected: { content: current.content, projectId: current.projectId },
          },
        }),
      { current: beforeTool, content: verifiedByTool },
    );
    assert.equal(updatedByTool.status, 200);
    await panel.getByLabel('Evidence reference').fill('check:1');
    await panel.getByLabel('Explanation').fill('Checked by hand.');
    await savePanel();
    await expect(
      panel.getByRole('status').filter({ hasText: 'The saved note changed' }),
    ).toBeVisible();
    await expect(panel.getByLabel('Evidence name')).toHaveValue('Manual check');
    assert.equal((await readBinding()).pause, 'manual_pause');
    await panel.getByRole('button', { name: 'Cancel' }).click();
    await expect(panelResult).toContainText('Met');

    // Recording a verified result with evidence.
    await openKr('Improve success rate');
    await panelResult.click();
    await panel.getByLabel(/Current result/).fill('76');
    await panel.getByLabel('Evidence name').fill('Run result');
    await panel.getByLabel('Evidence reference').fill('run:76');
    await panel.getByLabel('Explanation').fill('Verified the actual result.');
    await savePanel();
    await expect(panelResult).toContainText('76 %');
    assert.equal((await readBinding()).pause, 'manual_pause');
    await expect(panel.getByText('run:76', { exact: true })).toBeVisible();
    await resumeMaintenance();

    // Key-result view: adding under a key result and dragging across groups
    // write only the tasks' links.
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
    const taskIn = (group, title) => group.locator('task').filter({ hasText: title });
    const readNote = async () => (await getNote(approved.noteId)).content;
    const successGroup = krGroup('Improve success rate');
    const restoreGroup = krGroup('Backup restored');
    await expect(successGroup).toContainText('76 %');
    const reviewBeforeTasks = await readNote();
    // The + in a key result's heading opens the regular add-task bar, the one
    // the header's + opens. Filled like the other E2E helpers do: the bar
    // reads its parsed title, which lags behind machine-speed typing.
    const globalBar = page.locator('add-task-bar.global .main-input');
    const addTo = async (group, title) => {
      await group
        .locator('.collapsible-header')
        .getByRole('button', { name: 'Add task to this key result' })
        .click();
      await expect(globalBar).toBeFocused();
      await globalBar.fill(title);
      await globalBar.press('Enter');
      await expect(taskIn(group, title)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(globalBar).toHaveCount(0);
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
    assert.equal(await readNote(), reviewBeforeTasks);
    if (isCapture) {
      await mkdir(screenshots, { recursive: true });
      await page.screenshot({
        animations: 'disabled',
        path: path.join(screenshots, 'desktop-key-result-view.png'),
      });
    }

    // Editing a throwaway key result: rename in the panel header, edit the
    // target, record a result, remove it. Each confirmed field is one save.
    const beforeDraft = await readNote();
    await showAddBar();
    await addBar.fill('Ship docs from 2 to 5 pages');
    await expect(page.locator('project-okr-add-bar')).toContainText('Numeric');
    if (isCapture) {
      await page.screenshot({
        animations: 'disabled',
        path: path.join(screenshots, 'desktop-add-key-result.png'),
      });
    }
    await addBar.press('Enter');
    await expect(panel).toContainText('Draft');
    const measurement = panel.getByLabel('How this is measured');
    await expect(measurement).toBeFocused();
    await measurement.fill('Pages reviewed in the guide');
    assert.equal(await readNote(), beforeDraft, 'a draft is not saved early');
    await savePanel();
    await expect(krGroup('Ship docs')).toBeVisible();
    await expect.poll(readNote).toContain('Pages reviewed in the guide');

    await panel.locator('task-title').click();
    const titleField = panel.locator('task-title textarea');
    await titleField.fill('Ship the guide');
    await titleField.press('Enter');
    await expect.poll(readNote).toContain('Ship the guide');
    const guideGroup = krGroup('Ship the guide');
    await expect(guideGroup).toBeVisible();

    await panelRow('Target').click();
    await panel.getByLabel('Target', { exact: true }).fill('6');
    await savePanel();
    await expect(panelRow('Target')).toContainText('≥ 6 pages');
    await expect.poll(readNote).toContain('目标值：6');

    await panelResult.click();
    await panel.getByLabel(/Current result/).fill('3');
    await panel.getByLabel('Evidence name').fill('Guide review');
    await panel.getByLabel('Evidence reference').fill('doc:guide-1');
    await panel.getByLabel('Explanation').fill('Counted reviewed pages.');
    await savePanel();
    await expect(panelResult).toContainText('3 pages');

    // Dragging a key result by its title reorders the definitions; its result
    // stays with it and the drag opens nothing.
    await closePanel();
    const groupRank = async (title) =>
      (
        await page
          .locator('collapsible.task-section .collapsible-title')
          .allTextContents()
      ).findIndex((text) => text.includes(title));
    assert.ok(
      (await groupRank('Ship the guide')) > (await groupRank('Improve success rate')),
    );
    const handle = await settledBox(guideGroup.locator('.collapsible-title'));
    const firstHeader = await settledBox(successGroup.locator('.collapsible-header'));
    await page.mouse.move(handle.x + 20, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + 20, handle.y + handle.height / 2 - 8, { steps: 3 });
    await page.mouse.move(handle.x + 20, firstHeader.y + 2, { steps: 20 });
    await page.mouse.up();
    await expect
      .poll(async () => {
        const note = await readNote();
        return note.indexOf('Ship the guide') < note.indexOf('Improve success rate');
      })
      .toBe(true);
    await expect
      .poll(
        async () =>
          (await groupRank('Ship the guide')) < (await groupRank('Improve success rate')),
      )
      .toBe(true);
    await expect(guideGroup).toContainText('3 pages');
    await expect(panel).toHaveCount(0);
    if (isCapture) {
      await page.screenshot({
        animations: 'disabled',
        path: path.join(screenshots, 'desktop-key-result-reordered.png'),
      });
    }
    await removeKrFromHeader('Ship the guide');
    await expect.poll(readNote).not.toContain('Ship the guide');
    if (isCapture) {
      await openKr('Improve success rate');
      await page.screenshot({
        animations: 'disabled',
        path: path.join(screenshots, 'desktop-key-result-panel.png'),
      });
    }

    // The switch still toggles the list back and forth.
    if (await panel.count()) await closePanel();
    await viewToggle.click();
    await expect(viewToggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('project-okr-view-header')).toHaveCount(0);
    await viewToggle.click();
    await expect(viewToggle).toHaveAttribute('aria-pressed', 'true');
    await resumeMaintenance();

    // Linking tasks stays in the dialog; removing key results moved to the panel.
    await openDialog();
    const numeric = dialog.locator('section').filter({ hasText: 'Improve success rate' });
    await numeric.getByText('Evidence and tasks').click();
    await expect(numeric.getByRole('button', { name: 'Remove key result' })).toHaveCount(
      0,
    );
    await numeric.getByRole('button', { name: 'Link task' }).click();
    await numeric.getByLabel('New task title').fill('Run a new offline check');
    await numeric.getByRole('button', { name: 'Create linked task' }).click();
    await expect(
      numeric.getByRole('button', { name: 'Run a new offline check' }),
    ).toBeVisible();
    await numeric.getByRole('checkbox', { name: 'Run a new offline check' }).check();
    await expect(numeric.getByText('76 %', { exact: true })).toBeVisible();
    if (isCapture) {
      await page.screenshot({
        animations: 'disabled',
        path: path.join(screenshots, 'frontend-review.png'),
      });
    }
    await closeDialog();

    // Removing a key result keeps its tasks unless the listed ones are confirmed.
    await removeKr('Improve success rate');
    await expect(confirmBox.getByText('Run a new offline check')).toBeVisible();
    await confirmBox.getByRole('button', { name: 'Cancel' }).click();
    await expect(
      panel.getByRole('status').filter({ hasText: 'The tasks were kept' }),
    ).toBeVisible();
    await openDialog();
    await expect(dialog.getByText('Inactive task links')).toBeVisible();
    await expect(dialog.getByText('Run a new offline check')).toBeVisible();
    const acceptance = dialog.locator('section').filter({ hasText: 'Backup restored' });
    await acceptance.getByText('Evidence and tasks').click();
    await acceptance.getByRole('button', { name: 'Link task' }).click();
    await acceptance.getByLabel('New task title').fill('An expendable task');
    await acceptance.getByRole('button', { name: 'Create linked task' }).click();
    await expect(
      acceptance.getByRole('button', { name: 'An expendable task' }),
    ).toBeVisible();
    await closeDialog();

    await removeKr('Backup restored');
    await expect(confirmBox.getByText('An expendable task')).toBeVisible();
    await expect(confirmBox.getByText('Run a new offline check')).toHaveCount(0);
    await confirmBox.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.locator('task').getByText('An expendable task')).toHaveCount(0);
    await openDialog();
    await expect(
      dialog.getByText('Add a key result before allowing automatic maintenance.'),
    ).toBeVisible();
    await expect(dialog.getByText('Run a new offline check')).toBeVisible();
    await closeDialog();

    // A family that changes before the second confirmation is not deleted silently.
    await addKr(
      'Protect existing work',
      'Acceptance criteria',
      'Check family before deletion',
    );
    await openDialog();
    const protectedKr = dialog
      .locator('section')
      .filter({ hasText: 'Protect existing work' });
    await protectedKr.getByText('Evidence and tasks').click();
    await protectedKr.getByRole('button', { name: 'Link task' }).click();
    await protectedKr.getByLabel('New task title').fill('Family under review');
    await protectedKr.getByRole('button', { name: 'Create linked task' }).click();
    await expect(
      protectedKr.getByRole('button', { name: 'Family under review' }),
    ).toBeVisible();
    await closeDialog();
    await removeKr('Protect existing work');
    await expect(confirmBox.getByText('Family under review')).toBeVisible();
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
    await confirmBox.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(
      panel.getByRole('status').filter({ hasText: 'could not all be deleted' }),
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

    // A second goal gets its own header, key results and add-key-result bar,
    // in a review note of its own; its tasks link to that note.
    if (await panel.count()) await closePanel();
    // With a goal present, "Add goal" is a small entry that opens the line.
    await expect(page.locator('project-okr-add-goal form')).toHaveCount(0);
    await page.locator('project-okr-add-goal .open-btn').click();
    const goalInput = page.locator('project-okr-add-goal input');
    await expect(goalInput).toBeFocused();
    await goalInput.fill('Grow the community');
    await goalInput.press('Enter');
    await expect(panel.locator('task-title')).toContainText('Grow the community');
    await expect(page.locator('project-okr-view-header')).toHaveCount(2);
    const goalSection = (title) =>
      page.locator('section.okr-goal').filter({
        has: page.locator('project-okr-view-header', { hasText: title }),
      });
    const growth = goalSection('Grow the community');
    const growthBar = growth.locator('project-okr-add-bar input');
    await growthBar.fill('Forum is live');
    await growthBar.press('Enter');
    const criteria = panel.getByLabel('Acceptance criteria');
    await expect(criteria).toBeFocused();
    await criteria.fill('Posts load for a new member');
    await savePanel();
    await expect(panel.locator('.draft-title')).toHaveCount(0);
    const forum = growth.locator('collapsible.task-section').filter({
      hasText: 'Forum is live',
    });
    await expect(forum).toBeVisible();
    await expect(goalSection('A safer offline workflow')).not.toContainText(
      'Forum is live',
    );
    await closePanel();
    await addTo(forum, 'Write the welcome post');
    const forumRef = await linkOf('Write the welcome post');
    assert.notEqual(forumRef.noteId, approved.noteId);
    assert.ok((await getNote(forumRef.noteId)).content.includes(forumRef.krId));
    if (isCapture) {
      await page.screenshot({
        animations: 'disabled',
        path: path.join(screenshots, 'desktop-two-goals.png'),
      });
    }

    // Removing a goal keeps its tasks; they show under "No key result".
    await growth.locator('project-okr-view-header').click();
    await expect(panel.locator('task-title')).toContainText('Grow the community');
    await panel.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Remove goal' }).click();
    await confirmBox.getByRole('button', { name: 'Remove goal' }).click();
    await expect(page.locator('project-okr-view-header')).toHaveCount(1);
    await expect(
      taskIn(krGroup('No key result'), 'Write the welcome post'),
    ).toBeVisible();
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
