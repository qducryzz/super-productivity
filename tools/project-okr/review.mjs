import { randomUUID } from 'node:crypto';
import {
  digest,
  hasFields,
  parseReview,
  replaceProgress,
  ReviewError,
} from './format.mjs';
import { bodyLimit } from './local-rest.mjs';
import {
  approvalFor,
  dropState,
  readState,
  reviewChange,
  withBinding,
  writeState,
} from './state.mjs';

const safeId = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value);
const safeBinding = (input) => ({
  projectId: safeId(input?.projectId) ? input.projectId : null,
  noteId: safeId(input?.noteId) ? input.noteId : null,
});

const locallyBlocked = (binding, reason) => ({ status: 'blocked', ...binding, reason });
const unknownOutcome = (binding) => ({
  status: 'outcome_unknown',
  ...binding,
  reason: 'outcome_unknown',
});
const applied = (binding, updatedKrIds) => ({
  status: 'applied',
  ...binding,
  updatedKrIds,
});
const unchanged = (binding) => ({ status: 'unchanged', ...binding, updatedKrIds: [] });

const errorReason = (error) =>
  error instanceof ReviewError ? error.reason : 'tool_error';

const readNote = async ({ noteId, projectId }, rest) => {
  const response = await rest.get(noteId);
  if (response.status === 404) throw new ReviewError('note_not_found');
  if (response.status === 401) throw new ReviewError('unauthorized');
  const note = response.body?.data;
  if (
    response.status !== 200 ||
    !response.body?.ok ||
    note?.id !== noteId ||
    typeof note.content !== 'string'
  ) {
    throw new ReviewError('rest_unavailable');
  }
  if (note.projectId !== projectId) throw new ReviewError('note_moved');
  return note.content;
};

const noteFailurePauses = (reason) =>
  ['note_not_found', 'note_moved', 'invalid_note_format'].includes(reason);

const confirmPending = async (state, path, content) => {
  if (content !== state.pending.candidate) return null;
  const review = parseReview(content);
  const confirmed = {
    ...state,
    approved: approvalFor(review),
    pending: null,
    snapshot: {
      id: state.pending.snapshotId,
      completedRequestHash: state.pending.requestHash,
    },
  };
  await writeState(path, confirmed);
  return confirmed;
};

const reviewResult = (binding, parsed, state) => ({
  status: 'ok',
  ...binding,
  objective: parsed.objective,
  keyResults: parsed.keyResults,
  humanNotes: parsed.humanNotes,
  maintenanceState: state.pause || state.pending ? 'paused' : 'ready',
  definitionApproved: parsed.definitionSection.hash === state.approved.definitionHash,
  ...(state.pending ? { reason: 'outcome_unknown' } : {}),
  ...(state.pause ? { reason: state.pause } : {}),
  ...(state.snapshot ? { snapshotId: state.snapshot.id } : {}),
});

const run = async (input, ctx, fields, operation) => {
  const binding = safeBinding(input);
  if (!binding.noteId || !binding.projectId || !hasFields(input, ...fields)) {
    return locallyBlocked(binding, 'invalid_request');
  }
  try {
    return await withBinding(ctx.directory, binding.noteId, (path) =>
      operation(binding, path),
    );
  } catch (error) {
    return locallyBlocked(binding, errorReason(error));
  }
};

export const read_review = (input, ctx) =>
  run(input, ctx, ['projectId', 'noteId'], async (binding, path) => {
    let state = await readState(path, binding);
    if (!state) return locallyBlocked(binding, 'unregistered');

    let content;
    let review;
    try {
      content = await readNote(binding, ctx.rest);
      review = parseReview(content);
    } catch (error) {
      if (state.pending) return locallyBlocked(binding, 'outcome_unknown');
      const reason = errorReason(error);
      if (!state.pause && noteFailurePauses(reason)) {
        await writeState(path, { ...state, snapshot: null, pause: reason });
      }
      return locallyBlocked(binding, reason);
    }

    if (state.pending) {
      try {
        const confirmed = await confirmPending(state, path, content);
        if (!confirmed) return reviewResult(binding, review, state);
        state = confirmed;
      } catch {
        return reviewResult(binding, review, state);
      }
    }
    const pause = state.pause ?? reviewChange(review, state.approved);
    const snapshot = pause ? null : { id: randomUUID(), content };
    const current = { ...state, snapshot, pause };
    await writeState(path, current);
    return reviewResult(binding, review, current);
  });

const rejectedPatch = (response) => {
  if (!response || response.body?.ok !== false) return null;
  const {
    status,
    body: { error },
  } = response;
  if (
    status === 400 &&
    error?.code === 'UNSUPPORTED_FIELD' &&
    Array.isArray(error.details?.fields) &&
    error.details.fields.includes('expected')
  )
    return 'unsupported_conditional_write';
  if (status === 400) return 'invalid_update';
  if (status === 401) return 'unauthorized';
  if (status === 404 && error?.code === 'NOTE_NOT_FOUND') return 'note_not_found';
  if (status === 409 && error?.code === 'NOTE_CONFLICT') return 'note_conflict';
  if (status === 413) return 'note_too_large';
  if (status === 503 && error?.code === 'APP_NOT_READY') return 'app_not_ready';
  return null;
};

const reconcileUpdate = async (binding, path, state, attempt, rest) => {
  try {
    const current = await readNote(binding, rest);
    if (await confirmPending(state, path, current)) {
      return state.pending.snapshotId === attempt.snapshotId &&
        state.pending.requestHash === attempt.requestHash
        ? applied(binding, state.pending.updatedKrIds)
        : locallyBlocked(binding, 'stale_snapshot');
    }
  } catch {
    // Keep the one pending commit for the next read or an operator decision.
  }
  return unknownOutcome(binding);
};

export const update_progress = (input, ctx) =>
  run(
    input,
    ctx,
    ['projectId', 'noteId', 'snapshotId', 'updates'],
    async (binding, path) => {
      if (!Array.isArray(input.updates)) return locallyBlocked(binding, 'invalid_update');
      const state = await readState(path, binding);
      if (!state) return locallyBlocked(binding, 'unregistered');
      const attempt = {
        snapshotId: input.snapshotId,
        requestHash: digest(JSON.stringify(input.updates)),
      };
      if (state.pending) return reconcileUpdate(binding, path, state, attempt, ctx.rest);
      if (state.pause) return locallyBlocked(binding, state.pause);
      if (!state.snapshot || state.snapshot.id !== input.snapshotId) {
        return locallyBlocked(binding, 'stale_snapshot');
      }
      if (state.snapshot.completedRequestHash) {
        return state.snapshot.completedRequestHash === attempt.requestHash
          ? unchanged(binding)
          : locallyBlocked(binding, 'stale_snapshot');
      }

      const { content } = state.snapshot;
      const review = parseReview(content);
      const { candidate, updatedKrIds } = replaceProgress(content, review, input.updates);
      if (!updatedKrIds.length) return unchanged(binding);
      const body = JSON.stringify({
        content: candidate,
        expected: { content, projectId: binding.projectId },
      });
      if (Buffer.byteLength(body) > bodyLimit)
        return locallyBlocked(binding, 'note_too_large');
      const pending = { ...attempt, candidate, updatedKrIds };
      const committing = { ...state, pending, snapshot: null };
      await writeState(path, committing);

      let response;
      try {
        response = await ctx.rest.patch(binding.noteId, body);
      } catch (error) {
        if (errorReason(error) === 'rest_token_unavailable') {
          await writeState(path, { ...committing, pending: null });
          return locallyBlocked(binding, 'rest_token_unavailable');
        }
        // A retired response or a transport failure does not establish whether
        // the renderer dispatched the update. A GET is the sole confirmation.
      }
      const rejection = rejectedPatch(response);
      if (rejection) {
        const pause = noteFailurePauses(rejection) ? rejection : null;
        await writeState(path, { ...committing, pending: null, pause });
        return locallyBlocked(binding, rejection);
      }
      return reconcileUpdate(binding, path, committing, attempt, ctx.rest);
    },
  );

export const authorize = (input, ctx, confirm) =>
  run(input, ctx, ['projectId', 'noteId'], async (binding, path) => {
    let previous;
    try {
      previous = await readState(path, binding);
    } catch (error) {
      if (errorReason(error) !== 'invalid_local_state') throw error;
    }
    const content = await readNote(binding, ctx.rest);
    const review = parseReview(content);
    const mustReset = review.keyResults
      .filter(
        ({ krId, progress }) =>
          progress.verifiedAt !== null &&
          previous?.approved.metrics[krId] !== review.metrics[krId],
      )
      .map(({ krId }) => krId);
    const code = digest(content).slice(0, 12);
    if (
      !(await confirm({
        content,
        previousDefinition: previous?.approved.definitionText,
        pending: Boolean(previous?.pending),
        pendingId: previous?.pending?.snapshotId,
        code,
        mustReset,
      }))
    )
      return locallyBlocked(binding, 'operator_cancelled');
    if (mustReset.length) return locallyBlocked(binding, 'reset_required');
    if ((await readNote(binding, ctx.rest)) !== content)
      return locallyBlocked(binding, 'note_conflict');
    await writeState(path, {
      version: 1,
      ...binding,
      approved: approvalFor(review),
      pause: null,
      snapshot: null,
      pending: null,
    });
    return { status: 'approved', ...binding };
  });

// Called on the designated device. Inspecting the dialog doesn't invalidate
// the current external agent snapshot or reconcile a pending request by itself.
export const inspectMaintenance = (input, ctx) =>
  run(input, ctx, ['projectId', 'noteId'], async (binding, path) => {
    const state = await readState(path, binding);
    if (!state) return { status: 'unregistered', ...binding };
    if (state.pending)
      return {
        status: 'paused',
        ...binding,
        reason: 'outcome_unknown',
        pendingId: state.pending.snapshotId,
      };
    if (state.pause) return { status: 'paused', ...binding, reason: state.pause };
    const review = parseReview(await readNote(binding, ctx.rest));
    const reason = reviewChange(review, state.approved);
    return reason
      ? { status: 'paused', ...binding, reason }
      : { status: 'ready', ...binding };
  });

export const pauseMaintenance = (input, ctx) =>
  run(input, ctx, ['projectId', 'noteId'], async (binding, path) => {
    let state;
    try {
      state = await readState(path, binding);
    } catch (error) {
      if (errorReason(error) !== 'invalid_local_state') throw error;
      // The CLI already refuses to write with a corrupt record. Let the user
      // make the resets a fresh approval will require, without clearing it.
      return { status: 'unregistered', ...binding, reason: 'invalid_local_state' };
    }
    if (!state) return { status: 'unregistered', ...binding };
    if (state.pending) {
      const confirmed = await confirmPending(
        state,
        path,
        await readNote(binding, ctx.rest),
      );
      if (!confirmed) return unknownOutcome(binding);
      state = confirmed;
    }
    await writeState(path, { ...state, snapshot: null, pause: 'manual_pause' });
    return { status: 'paused', ...binding, reason: 'manual_pause' };
  });

export const forget = (input, ctx, confirm) =>
  run(input, ctx, ['projectId', 'noteId'], async (binding, path) => {
    try {
      if (!(await readState(path, binding)))
        return locallyBlocked(binding, 'unregistered');
    } catch (error) {
      if (errorReason(error) !== 'invalid_local_state') throw error;
    }
    if (!(await confirm())) return locallyBlocked(binding, 'operator_cancelled');
    await dropState(path);
    return { status: 'unregistered', ...binding };
  });
