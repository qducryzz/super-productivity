import { mkdtemp, readFile, readdir, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from '../../fixtures/test.fixture';
import { markdownEditor } from '../../utils/markdown-editor';
import {
  countLocalNoteUpdates,
  NOTE_TEST_PROJECT,
  noteFrom,
  requestNote,
} from '../../utils/note-rest';

test('a project review survives restart and a human edit outside its generated sections', async ({
  page,
  workViewPage,
  notePage,
}, testInfo) => {
  const toolDirectory = resolve('tools/project-okr');
  const { authorize, read_review, update_progress } = await import(
    pathToFileURL(join(toolDirectory, 'review.mjs')).href
  );
  const template = await readFile(join(toolDirectory, 'template.md'), 'utf8');
  const original = template.replace(/\r?\n/g, '\r\n');
  const directory = await mkdtemp(join(tmpdir(), 'sp-project-review-e2e-'));
  try {
    await page.goto(`/#/project/${NOTE_TEST_PROJECT}/tasks`);
    await workViewPage.waitForTaskList();
    const note = noteFrom(
      await requestNote(page, 'POST', undefined, {
        content: original,
        projectId: NOTE_TEST_PROJECT,
      }),
    );
    const binding = { noteId: note.id, projectId: NOTE_TEST_PROJECT };
    const context = {
      directory,
      rest: {
        get: (id: string) => requestNote(page, 'GET', id),
        patch: (id: string, body: string) =>
          requestNote(page, 'PATCH', id, JSON.parse(body)),
      },
    };
    expect(await authorize(binding, context, () => true)).toMatchObject({
      status: 'approved',
    });
    const { snapshotId } = await read_review(binding, context);
    expect(
      await update_progress(
        {
          ...binding,
          snapshotId,
          updates: [
            {
              krId: 'KR-1',
              observation: { value: 2.3 },
              verifiedAt: '2026-11-16T10:00:00+08:00',
              evidence: [{ label: 'Regression report', ref: 'test-run:reliability_1' }],
              explanation: 'Measured in the core workflow.',
            },
            {
              krId: 'KR-2',
              observation: { status: 'met' },
              verifiedAt: '2026-11-16T10:00:00+08:00',
              evidence: [{ label: 'Recovery run', ref: 'test-run:recovery_2' }],
              explanation: 'The restored data passed the integrity checks.',
            },
          ],
        },
        context,
      ),
    ).toMatchObject({ status: 'applied', updatedKrIds: ['KR-1', 'KR-2'] });
    expect(await countLocalNoteUpdates(page, note.id)).toBe(1);
    const automaticContent = noteFrom(await requestNote(page, 'GET', note.id)).content;

    await page.reload();
    await workViewPage.waitForTaskList();
    expect(noteFrom(await requestNote(page, 'GET', note.id)).content).toBe(
      automaticContent,
    );
    await notePage.ensureNotesVisible();
    const preview = page.locator(`#n-${note.id} .markdown-preview`);
    await expect(preview).toContainText('提高核心流程的可靠性');
    await preview.click();
    const editor = markdownEditor(notePage.noteDialog);
    await expect(editor).toContainText('Regression report');
    await expect(editor).toContainText('2.3 %');
    await expect(editor).toContainText('已达成');
    await expect(editor).toContainText('test-run:reliability_1');
    await expect(editor).not.toContainText('sp-okr:');
    if (process.env.SP_OKR_E2E_CAPTURE === '1') {
      await page.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath('project-review.png'),
      });
    }
    await notePage.noteDialog.locator('#T-save-note').click();
    await expect(notePage.noteDialog).toBeHidden();
    expect(noteFrom(await requestNote(page, 'GET', note.id)).content).toBe(
      automaticContent,
    );

    await preview.click();
    await editor.press('ControlOrMeta+End');
    await editor.pressSequentially('A human remark.');
    await notePage.noteDialog.locator('#T-save-note').click();
    await expect(notePage.noteDialog).toBeHidden();
    expect(noteFrom(await requestNote(page, 'GET', note.id)).content).toBe(
      `${automaticContent}A human remark.`,
    );
    const refreshed = await read_review(binding, context);
    expect(refreshed).toMatchObject({
      maintenanceState: 'ready',
      definitionApproved: true,
    });
    expect(refreshed.humanNotes).toContain('A human remark.');
    expect(refreshed.keyResults[0].progress.evidence[0].ref).toBe(
      'test-run:reliability_1',
    );

    await page.locator('.project-settings-btn').click();
    await page.getByRole('menuitem', { name: 'Goals and results' }).click();
    const reviewDialog = page.locator('project-okr-dialog');
    await expect(
      reviewDialog.getByText('Use the designated desktop to edit this review.'),
    ).toBeVisible();
    await expect(reviewDialog.getByText('2.3 %', { exact: true })).toBeVisible();
    await expect(
      reviewDialog.getByRole('button', { name: 'Edit goal and definitions' }),
    ).toHaveCount(0);
    await expect(
      reviewDialog.getByRole('button', { name: 'Allow automatic maintenance' }),
    ).toHaveCount(0);
  } finally {
    for (const file of await readdir(directory)) {
      await rm(join(directory, file), { force: true });
    }
    await rmdir(directory);
  }
});
