import type { Page } from '@playwright/test';
import type {
  LocalRestApiRequestPayload,
  LocalRestApiResponsePayload,
} from '../../electron/shared-with-frontend/local-rest-api.model';
import type { Note } from '../../src/app/features/note/note.model';
import type { StoredOperationLogEntry } from '../../src/app/op-log/persistence/operation-log-store-rows';

export const NOTE_TEST_PROJECT = 'INBOX_PROJECT';

type NoteTestHelpers = {
  requestNote: (
    payload: LocalRestApiRequestPayload,
  ) => Promise<LocalRestApiResponsePayload>;
  flushPendingWrites: () => Promise<void>;
};

export const requestNote = async (
  page: Page,
  method: string,
  id?: string,
  body?: unknown,
): Promise<LocalRestApiResponsePayload> => {
  await page.waitForFunction(
    () => !!(window as Window & { __e2eTestHelpers?: unknown }).__e2eTestHelpers,
  );
  return page.evaluate(
    (payload) =>
      (
        window as Window & { __e2eTestHelpers: NoteTestHelpers }
      ).__e2eTestHelpers.requestNote(payload),
    {
      requestId: 'note-e2e',
      method,
      path: id ? `/notes/${id}` : '/notes',
      body,
      query: {},
    },
  );
};

export const noteFrom = (response: LocalRestApiResponsePayload): Note => {
  if (!response.body.ok) {
    throw new Error(
      `Note request failed: ${response.status} ${response.body.error.code}`,
    );
  }
  return response.body.data as Note;
};

export const countLocalNoteUpdates = (page: Page, noteId: string): Promise<number> =>
  page.evaluate(async (id) => {
    await (
      window as Window & { __e2eTestHelpers: NoteTestHelpers }
    ).__e2eTestHelpers.flushPendingWrites();
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('SUP_OPS');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const entries = await new Promise<StoredOperationLogEntry[]>((resolve, reject) => {
        const request = db.transaction('ops').objectStore('ops').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return entries.filter(
        ({ source, op }) =>
          source === 'local' &&
          ('a' in op
            ? op.d === id && op.a === 'NU'
            : op.entityId === id && op.actionType === '[Note] Update Note'),
      ).length;
    } finally {
      db.close();
    }
  }, noteId);
