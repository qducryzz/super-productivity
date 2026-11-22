import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from '../../fixtures/supersync.fixture';
import {
  countLocalNoteUpdates,
  NOTE_TEST_PROJECT,
  noteFrom,
  requestNote,
} from '../../utils/note-rest';
import {
  closeClient,
  createSimulatedClient,
  createTestUser,
  getSuperSyncConfig,
  type SimulatedE2EClient,
} from '../../utils/supersync-helpers';

test('@supersync a conditional note save replays as one ordinary update', async ({
  browser,
  baseURL,
  testRunId,
}) => {
  const clients: SimulatedE2EClient[] = [];
  try {
    const { parseReview, replaceProgress } = await import(
      pathToFileURL(resolve('tools/project-okr/format.mjs')).href
    );
    const config = getSuperSyncConfig(await createTestUser(testRunId));
    const makeClient = async (name: string): Promise<SimulatedE2EClient> => {
      const client = await createSimulatedClient(browser, baseURL!, name, testRunId);
      clients.push(client);
      await client.sync.setupSuperSync(config);
      return client;
    };
    const writer = await makeClient('writer');
    const template = await readFile('tools/project-okr/template.md', 'utf8');
    const baseline = `${template.replaceAll('\r\n', '\n').trimEnd()}\n\nKeep this human review remark.\n`;
    const originalReview = parseReview(baseline);
    const note = noteFrom(
      await requestNote(writer.page, 'POST', undefined, {
        projectId: NOTE_TEST_PROJECT,
        content: baseline,
      }),
    );
    await writer.sync.syncAndWait();
    const observer = await makeClient('observer');
    await expect
      .poll(async () => (await requestNote(observer.page, 'GET', note.id)).status)
      .toBe(200);
    expect(noteFrom(await requestNote(observer.page, 'GET', note.id)).content).toBe(
      baseline,
    );

    const verification = {
      verifiedAt: '2026-11-16T10:00:00+08:00',
      evidence: [{ label: 'Verification run', ref: 'test-run:review-sync-1' }],
      explanation: 'Checked the full review against the current test run.',
    };
    const { candidate: content } = replaceProgress(baseline, originalReview, [
      { krId: 'KR-1', observation: { value: 2.3 }, ...verification },
      { krId: 'KR-2', observation: { status: 'met' }, ...verification },
    ]);
    const expected = { content: baseline, projectId: NOTE_TEST_PROJECT };
    expect(
      (await requestNote(writer.page, 'PATCH', note.id, { content, expected })).status,
    ).toBe(200);
    expect(await countLocalNoteUpdates(writer.page, note.id)).toBe(1);
    await writer.sync.syncAndWait();
    await observer.sync.syncAndWait();

    const receivedContent = noteFrom(
      await requestNote(observer.page, 'GET', note.id),
    ).content;
    expect(receivedContent).toBe(content);
    const observedReview = parseReview(receivedContent);
    expect(observedReview.definitionSection.fullText).toBe(
      originalReview.definitionSection.fullText,
    );
    expect(observedReview.humanNotes).toBe(originalReview.humanNotes);
    expect(observedReview.keyResults[0].progress).toMatchObject({
      value: 2.3,
      ...verification,
    });
    expect(observedReview.keyResults[1].progress).toMatchObject({
      status: 'met',
      ...verification,
    });
    expect(await countLocalNoteUpdates(observer.page, note.id)).toBe(0);
    await observer.page.reload();
    await observer.workView.waitForTaskList();
    expect(noteFrom(await requestNote(observer.page, 'GET', note.id)).content).toBe(
      content,
    );
    expect(await countLocalNoteUpdates(observer.page, note.id)).toBe(0);
  } finally {
    for (const client of clients) await closeClient(client);
  }
});
