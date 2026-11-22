import { expect, test } from '../../fixtures/test.fixture';
import { fillMarkdownEditor, markdownEditor } from '../../utils/markdown-editor';
import {
  countLocalNoteUpdates,
  NOTE_TEST_PROJECT,
  noteFrom,
  requestNote,
} from '../../utils/note-rest';

test('conditional saves admit at most one different update on the same baseline', async ({
  page,
  workViewPage,
}) => {
  await workViewPage.waitForTaskList();
  const note = noteFrom(
    await requestNote(page, 'POST', undefined, {
      content: 'Original',
      projectId: NOTE_TEST_PROJECT,
    }),
  );
  const expected = { content: note.content, projectId: NOTE_TEST_PROJECT };
  const writes = await Promise.all(
    ['First update', 'Second update'].map((content) =>
      requestNote(page, 'PATCH', note.id, { content, expected }),
    ),
  );
  const matches = writes.filter((response) => response.status === 200);
  const saved = noteFrom(await requestNote(page, 'GET', note.id));

  // On the pre-conditional endpoint an unknown field is rejected, without an op.
  if (matches.length === 0) {
    expect(writes.map(({ body }) => (body.ok ? undefined : body.error.code))).toEqual([
      'UNSUPPORTED_FIELD',
      'UNSUPPORTED_FIELD',
    ]);
    expect(saved.content).toBe(note.content);
    expect(await countLocalNoteUpdates(page, note.id)).toBe(0);
  }
  expect(writes.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(saved.content).toBe(noteFrom(matches[0]).content);
  expect(writes.find(({ status }) => status === 409)?.body).toMatchObject({
    ok: false,
    error: { code: 'NOTE_CONFLICT' },
  });

  const noop = await requestNote(page, 'PATCH', note.id, {
    content: saved.content,
    expected: { ...expected, content: saved.content },
  });
  expect(noop.status).toBe(200);
  const staleProject = await requestNote(page, 'PATCH', note.id, {
    content: 'Wrong project update',
    expected: { content: saved.content, projectId: 'other-project' },
  });
  expect(staleProject.status).toBe(409);
  expect(await countLocalNoteUpdates(page, note.id)).toBe(1);
});

test('a stale automation snapshot cannot replace a human save', async ({
  page,
  workViewPage,
  notePage,
}) => {
  await page.goto(`/#/project/${NOTE_TEST_PROJECT}/tasks`);
  await workViewPage.waitForTaskList();
  const note = noteFrom(
    await requestNote(page, 'POST', undefined, {
      content: 'The starting note',
      projectId: NOTE_TEST_PROJECT,
    }),
  );
  await notePage.ensureNotesVisible();
  const noteLocator = page.locator(`#n-${note.id}`);
  await noteLocator.locator('.markdown-preview').click();
  await fillMarkdownEditor(notePage.noteDialog, 'Human edits');

  const competingWrite = await page.evaluate(async (n) => {
    // Click then submit in the same browser turn, while the editor is closing.
    // A check before close with an afterClosed write would still lose this race.
    document.querySelector<HTMLButtonElement>('#T-save-note')!.click();
    const helpers = (
      window as Window & {
        __e2eTestHelpers: {
          requestNote: (payload: {
            method: string;
            path: string;
            query: Record<string, string>;
            requestId: string;
            body: unknown;
          }) => Promise<{ status: number }>;
        };
      }
    ).__e2eTestHelpers;
    return helpers.requestNote({
      method: 'PATCH',
      path: `/notes/${n.id}`,
      query: {},
      requestId: 'note-e2e-competing-write',
      body: {
        content: 'A competing write',
        expected: { projectId: n.projectId, content: n.content },
      },
    });
  }, note);

  expect(competingWrite.status).toBe(409);
  await expect(notePage.noteDialog).toBeHidden();
  expect(noteFrom(await requestNote(page, 'GET', note.id)).content).toBe('Human edits');
  expect(await countLocalNoteUpdates(page, note.id)).toBe(1);
});

for (const saveVia of ['button', 'shortcut', 'navigation'] as const) {
  test(`a stale editor preserves its text on save via ${saveVia}`, async ({
    page,
    workViewPage,
    notePage,
  }, testInfo) => {
    await page.goto(`/#/project/${NOTE_TEST_PROJECT}/tasks`);
    await workViewPage.waitForTaskList();
    const note = noteFrom(
      await requestNote(page, 'POST', undefined, {
        content: 'Editor baseline',
        projectId: NOTE_TEST_PROJECT,
      }),
    );
    await notePage.ensureNotesVisible();
    await page.locator(`#n-${note.id} .markdown-preview`).click();
    const dialog = notePage.noteDialog;
    const editor = markdownEditor(dialog);
    const humanText = 'My unsaved change';
    await fillMarkdownEditor(dialog, humanText);

    const savedContent = 'Newer stored text';
    const agentUpdate = await requestNote(page, 'PATCH', note.id, {
      content: savedContent,
      expected: { projectId: NOTE_TEST_PROJECT, content: note.content },
    });
    // Drive the stale editor on the old endpoint too, using the ordinary PATCH
    // to simulate a known store change before conditional writes existed.
    if (!agentUpdate.body.ok && agentUpdate.body.error.code === 'UNSUPPORTED_FIELD') {
      expect(
        (await requestNote(page, 'PATCH', note.id, { content: savedContent })).status,
      ).toBe(200);
    } else {
      expect(agentUpdate.status).toBe(200);
    }

    if (saveVia === 'button') {
      // The draft cannot checkpoint, but the editor remains the copy path.
      await page.evaluate(() => {
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key.startsWith('SUP_LOCAL_DRAFT_')) {
            throw new DOMException('Draft quota exceeded', 'QuotaExceededError');
          }
          setItem.call(this, key, value);
        };
      });
      await dialog.locator('#T-save-note').click();
    } else if (saveVia === 'shortcut') {
      await editor.press('ControlOrMeta+Enter');
    } else {
      await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')));
    }

    // The old close handler writes after the dialog animation. Wait for either
    // its dismissal or the new feedback before asserting persisted content.
    await expect
      .poll(
        async () =>
          !(await dialog.isVisible()) || (await dialog.getByRole('alert').isVisible()),
      )
      .toBe(true);
    expect(noteFrom(await requestNote(page, 'GET', note.id)).content).toBe(savedContent);
    await expect(dialog.getByRole('alert')).toHaveText(/could not save/i);
    await expect(editor).toHaveText(humanText);
    if (process.env.SP_OKR_E2E_CAPTURE === '1' && saveVia === 'button') {
      await page.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath('draft-unavailable.png'),
      });
    }
    expect(await countLocalNoteUpdates(page, note.id)).toBe(1);
    if (saveVia !== 'button') {
      const draft = await page.evaluate(
        (id) => JSON.parse(localStorage.getItem(`SUP_LOCAL_DRAFT_NOTE:${id}`) ?? 'null'),
        note.id,
      );
      expect(draft).toMatchObject({ content: humanText, baseContent: note.content });
    }
    if (saveVia === 'shortcut') {
      await dialog.getByRole('button', { name: 'Keep draft and close' }).click();
      await expect(dialog).toBeHidden();
      await page.locator(`#n-${note.id} .markdown-preview`).click();
      await page.getByRole('button', { name: 'Review draft' }).click();
      await expect(editor).toHaveText(humanText);
      // A recovered conflicting draft requires a deliberate save.
      await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')));
      await expect(editor).toHaveText(humanText);
      expect(noteFrom(await requestNote(page, 'GET', note.id)).content).toBe(
        savedContent,
      );
    }
  });
}
