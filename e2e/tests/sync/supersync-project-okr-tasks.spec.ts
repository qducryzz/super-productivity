import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { expect, test } from '../../fixtures/supersync.fixture';
import { ProjectPage } from '../../pages/project.page';
import { ImportPage } from '../../pages/import.page';
import { NOTE_TEST_PROJECT, noteFrom, requestNote } from '../../utils/note-rest';
import { serveReleasedClientAssets } from '../../utils/released-client-assets';
import {
  closeClient,
  createSimulatedClient,
  createTestUser,
  getSuperSyncConfig,
  type SimulatedE2EClient,
} from '../../utils/supersync-helpers';

type Ref = { noteId: string; krId: string };
type LinkedTask = {
  id: string;
  title: string;
  projectId: string;
  okrRef?: Ref | null;
};
type StoreAccess = {
  dispatch: (action: unknown) => void;
  subscribe: (
    next: (state: { tasks: { entities: Record<string, LinkedTask> } }) => void,
  ) => {
    unsubscribe: () => void;
  };
};

const findTasks = (page: Page, title: string): Promise<LinkedTask[]> =>
  page.evaluate((taskTitle) => {
    const { store } = (
      window as unknown as {
        __e2eTestHelpers: { store: StoreAccess };
      }
    ).__e2eTestHelpers;
    let matches: LinkedTask[] = [];
    store
      .subscribe(({ tasks }) => {
        matches = Object.values(tasks.entities).filter((task) =>
          task.title.endsWith(taskTitle),
        );
      })
      .unsubscribe();
    return matches;
  }, title);

const patchTask = (page: Page, id: string, changes: Partial<LinkedTask>): Promise<void> =>
  page.evaluate(
    ({ taskId, patch }) => {
      const { store } = (
        window as unknown as {
          __e2eTestHelpers: { store: StoreAccess };
        }
      ).__e2eTestHelpers;
      store.dispatch({
        type: '[Task Shared] updateTask',
        task: { id: taskId, changes: patch },
        meta: { isPersistent: true, entityType: 'TASK', entityId: taskId, opType: 'UPD' },
      });
    },
    { taskId: id, patch: changes },
  );

test('@supersync project duplication remaps a task to the copied review', async ({
  browser,
  baseURL,
  testRunId,
}) => {
  const clients: SimulatedE2EClient[] = [];
  try {
    const config = getSuperSyncConfig(await createTestUser(testRunId));
    const client = async (name: string): Promise<SimulatedE2EClient> => {
      const instance = await createSimulatedClient(browser, baseURL!, name, testRunId);
      clients.push(instance);
      await instance.sync.setupSuperSync(config);
      return instance;
    };
    const writer = await client('writer');
    const projects = new ProjectPage(writer.page);
    await projects.createProject('Review source');
    await writer.workView.addTask('Linked deliverable');
    const [task] = await findTasks(writer.page, 'Linked deliverable');
    expect(task).toBeDefined();
    const content = await readFile('tools/project-okr/template.md', 'utf8');
    const note = noteFrom(
      await requestNote(writer.page, 'POST', undefined, {
        content,
        projectId: task.projectId,
      }),
    );
    const ref = { noteId: note.id, krId: 'KR-1' };
    await patchTask(writer.page, task.id, { okrRef: ref });
    expect((await findTasks(writer.page, task.title))[0].okrRef).toEqual(ref);
    await writer.sync.syncAndWait();
    const observer = await client('observer');
    expect((await findTasks(observer.page, task.title))[0]?.okrRef).toEqual(ref);

    const trigger = writer.page.locator('.project-settings-btn');
    await trigger.click();
    await writer.page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click();
    await expect
      .poll(async () => (await findTasks(writer.page, task.title)).length)
      .toBe(2);
    const copies = await findTasks(writer.page, task.title);
    const copy = copies.find(({ id }) => id !== task.id)!;
    expect(copy.projectId).not.toBe(task.projectId);
    expect(copy.okrRef?.noteId).not.toBe(note.id);
    const copiedNote = noteFrom(
      await requestNote(writer.page, 'GET', copy.okrRef!.noteId),
    );
    expect(copiedNote.projectId).toBe(copy.projectId);
    expect(copies.find(({ id }) => id === task.id)?.okrRef).toEqual(ref);
    await writer.sync.syncAndWait();
    await observer.sync.syncAndWait();
    expect(
      (await findTasks(observer.page, task.title)).find(({ id }) => id === copy.id),
    ).toMatchObject({ okrRef: { noteId: copiedNote.id, krId: 'KR-1' } });
    expect(noteFrom(await requestNote(observer.page, 'GET', copiedNote.id)).content).toBe(
      copiedNote.content,
    );
  } finally {
    for (const instance of clients) await closeClient(instance);
  }
});

test('@supersync released v19.1 preserves a project review reference after a task edit and restart', async ({
  browser,
  baseURL,
  testRunId,
}) => {
  const oldAssets = process.env.COMPAT_OLD_ASSETS;
  test.skip(!oldAssets, 'Set COMPAT_OLD_ASSETS to the unmodified v19.1.0 assets');
  const assets = await serveReleasedClientAssets({ old: oldAssets!, new: oldAssets! });
  const clients: SimulatedE2EClient[] = [];
  try {
    const config = getSuperSyncConfig(await createTestUser(testRunId));
    const writer = await createSimulatedClient(browser, baseURL!, 'writer', testRunId);
    clients.push(writer);
    await writer.sync.setupSuperSync(config);
    await writer.page.goto(`/#/project/${NOTE_TEST_PROJECT}/tasks`);
    await writer.workView.waitForTaskList();
    await writer.workView.addTask('Review evidence task');
    const [task] = await findTasks(writer.page, 'Review evidence task');
    const note = noteFrom(
      await requestNote(writer.page, 'POST', undefined, {
        projectId: NOTE_TEST_PROJECT,
        content: await readFile('tools/project-okr/template.md', 'utf8'),
      }),
    );
    const ref = { noteId: note.id, krId: 'KR-1' };
    await patchTask(writer.page, task.id, { okrRef: ref });
    await writer.sync.syncAndWait();

    const released = await createSimulatedClient(
      browser,
      assets.url,
      'released',
      testRunId,
      {
        serviceWorkers: 'block',
      },
    );
    clients.push(released);
    const versions = new Set<string | null>();
    released.page.on('request', (request) => {
      const url = new URL(request.url());
      const version = url.searchParams.get('appVersion');
      if (url.pathname === '/api/sync/ops' && version) versions.add(version);
    });
    await released.sync.setupSuperSync(config);
    await released.page.goto(`/#/project/${NOTE_TEST_PROJECT}/tasks`);
    await released.workView.waitForTaskList();
    const releasedTask = released.page.locator(`task#t-${task.id}`).first();
    await expect(releasedTask).toContainText(task.title);
    const editedTitle = 'Review evidence edited by an older client';
    await releasedTask.locator('task-title').dispatchEvent('click');
    const textarea = released.page.locator('task-title textarea').first();
    await textarea.waitFor({ state: 'visible' });
    await textarea.evaluate((element: HTMLTextAreaElement, value) => {
      element.focus();
      element.dispatchEvent(new Event('focus', { bubbles: true }));
      element.value = value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('blur', { bubbles: true }));
    }, editedTitle);
    await expect(textarea).toBeHidden();
    await released.sync.syncAndWait();
    expect([...versions]).toEqual(['19.1.0']);
    await released.page.reload();
    await released.workView.waitForTaskList();
    await expect(releasedTask).toContainText(editedTitle);
    const imex = new ImportPage(released.page);
    await imex.navigateToImportPage();
    const download = released.page.waitForEvent('download');
    await imex.exportBackupBtn.click();
    const exportPath = await (await download).path();
    const backup = JSON.parse(await readFile(exportPath, 'utf8')) as {
      data: {
        task: { entities: Record<string, LinkedTask> };
        note: { entities: Record<string, { content: string }> };
      };
    };
    expect(backup.data.task.entities[task.id]).toMatchObject({
      title: editedTitle,
      okrRef: ref,
    });
    expect(backup.data.note.entities[note.id].content).toBe(note.content);
    await writer.sync.syncAndWait();
    expect((await findTasks(writer.page, editedTitle))[0]).toMatchObject({
      id: task.id,
      okrRef: ref,
    });
  } finally {
    for (const item of clients) await closeClient(item);
    await assets.close();
  }
});

for (const relationFirst of [true, false]) {
  test(`@supersync concurrent task title and OKR reference / ${relationFirst ? 'link' : 'title'} first`, async ({
    browser,
    baseURL,
    testRunId,
  }) => {
    const clients: SimulatedE2EClient[] = [];
    try {
      const config = getSuperSyncConfig(await createTestUser(testRunId));
      const makeClient = async (name: string): Promise<SimulatedE2EClient> => {
        const instance = await createSimulatedClient(browser, baseURL!, name, testRunId);
        clients.push(instance);
        await instance.sync.setupSuperSync(config);
        return instance;
      };
      const linker = await makeClient('linker');
      await linker.page.goto(`/#/project/${NOTE_TEST_PROJECT}/tasks`);
      await linker.workView.waitForTaskList();
      await linker.workView.addTask('A concurrent evidence task');
      const [task] = await findTasks(linker.page, 'A concurrent evidence task');
      const note = noteFrom(
        await requestNote(linker.page, 'POST', undefined, {
          projectId: NOTE_TEST_PROJECT,
          content: await readFile('tools/project-okr/template.md', 'utf8'),
        }),
      );
      await linker.sync.syncAndWait();
      const editor = await makeClient('editor');
      expect((await findTasks(editor.page, task.title))[0]?.id).toBe(task.id);
      for (const { page } of clients) {
        await page.evaluate(() => {
          const flags = window as unknown as Record<string, unknown>;
          flags.__SP_E2E_BLOCK_AUTO_SYNC = true;
          flags.__SP_E2E_BLOCK_IMMEDIATE_UPLOAD = true;
          flags.__SP_E2E_BLOCK_WS_DOWNLOAD = true;
        });
      }
      const ref = { noteId: note.id, krId: 'KR-1' };
      const updatedTitle = 'Evidence task renamed concurrently';
      const link = (): Promise<void> => patchTask(linker.page, task.id, { okrRef: ref });
      const rename = (): Promise<void> =>
        patchTask(editor.page, task.id, { title: updatedTitle });
      const first = relationFirst ? linker : editor;
      const second = relationFirst ? editor : linker;
      if (relationFirst) {
        await link();
        await rename();
      } else {
        await rename();
        await link();
      }
      await expect
        .poll(async () => (await findTasks(linker.page, task.title))[0]?.okrRef)
        .toEqual(ref);
      await expect
        .poll(async () => (await findTasks(editor.page, updatedTitle))[0]?.id)
        .toBe(task.id);
      expect((await findTasks(editor.page, updatedTitle))[0]?.okrRef).toBeUndefined();
      await first.sync.syncAndWait();
      await second.sync.syncAndWait();
      await first.sync.syncAndWait();
      for (const { page } of clients) {
        expect((await findTasks(page, updatedTitle))[0]).toMatchObject({
          id: task.id,
          okrRef: ref,
        });
      }
      await patchTask(linker.page, task.id, { okrRef: null });
      await linker.sync.syncAndWait();
      await editor.sync.syncAndWait();
      await editor.page.reload();
      await editor.workView.waitForTaskList();
      expect((await findTasks(editor.page, updatedTitle))[0]).toMatchObject({
        id: task.id,
        okrRef: null,
      });
    } finally {
      for (const instance of clients) await closeClient(instance);
    }
  });
}
