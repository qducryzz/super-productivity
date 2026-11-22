import { randomUUID } from 'node:crypto';
import { ipcMain } from 'electron';
import { getWin } from '../main-window';
import { forwardRequestToRenderer } from '../local-rest-api';
import { IPC } from '../shared-with-frontend/ipc-events.const';
import { LOCAL_REST_API_MAX_BODY_BYTES } from '../shared-with-frontend/local-rest-api.model';
import type {
  ProjectOkrMaintenanceRequest,
  ProjectOkrMaintenanceResult,
} from '../shared-with-frontend/project-okr-maintenance.model';
import { reviewBindingDirectory } from '../../tools/project-okr/config.mjs';
import {
  authorize,
  inspectMaintenance,
  pauseMaintenance,
} from '../../tools/project-okr/review.mjs';

const isId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-zA-Z0-9_-]{1,200}$/.test(id);

const isRequest = (value: unknown): value is ProjectOkrMaintenanceRequest => {
  if (typeof value !== 'object' || value === null) return false;
  const { projectId, noteId, action, expectedContent, expectedPendingId } =
    value as Record<string, unknown>;
  if (!isId(projectId) || !isId(noteId)) return false;
  if (action === 'inspect' || action === 'pause') return Object.keys(value).length === 3;
  const keys = Object.keys(value).length;
  const pendingIsValid =
    (keys === 4 && expectedPendingId === undefined) ||
    (keys === 5 &&
      typeof expectedPendingId === 'string' &&
      /^[a-f0-9-]{36}$/.test(expectedPendingId));
  return (
    action === 'approve' &&
    pendingIsValid &&
    typeof expectedContent === 'string' &&
    Buffer.byteLength(expectedContent) <= LOCAL_REST_API_MAX_BODY_BYTES
  );
};

export const initProjectOkrIpc = (): void => {
  ipcMain.handle(
    IPC.PROJECT_OKR_MAINTENANCE,
    async (event, input: unknown): Promise<ProjectOkrMaintenanceResult> => {
      try {
        const win = getWin();
        if (
          event.sender !== win.webContents ||
          event.senderFrame !== win.webContents.mainFrame ||
          !isRequest(input)
        ) {
          return { status: 'blocked', reason: 'invalid_request' };
        }
        const binding = { projectId: input.projectId, noteId: input.noteId };
        const context = {
          directory: reviewBindingDirectory(),
          rest: {
            get: (noteId: string) =>
              forwardRequestToRenderer({
                requestId: randomUUID(),
                method: 'GET',
                path: `/notes/${noteId}`,
                query: {},
              }),
          },
        };
        switch (input.action) {
          case 'inspect':
            return await inspectMaintenance(binding, context);
          case 'pause':
            return await pauseMaintenance(binding, context);
          case 'approve': {
            let pendingChanged = false;
            const result = await authorize(binding, context, ({ content, pendingId }) => {
              pendingChanged = pendingId !== input.expectedPendingId;
              return !pendingChanged && content === input.expectedContent;
            });
            return result.reason === 'operator_cancelled'
              ? {
                  status: 'blocked',
                  reason: pendingChanged ? 'outcome_unknown' : 'note_conflict',
                }
              : result;
          }
        }
      } catch {
        return { status: 'blocked', reason: 'tool_error' };
      }
    },
  );
};
