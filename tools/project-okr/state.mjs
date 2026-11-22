import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { digest, hasFields, parseReview, ReviewError } from './format.mjs';

const isHash = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const isFingerprintMap = (value) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length > 0 &&
  Object.entries(value).every(
    ([id, hash]) => /^KR-[1-9][0-9]*$/.test(id) && isHash(hash),
  );

export const approvalFor = (review) => ({
  definitionText: review.definitionSection.fullText,
  definitionHash: review.definitionSection.hash,
  metrics: review.metrics,
  progress: Object.fromEntries(
    [...review.progressSections].map(([id, region]) => [id, region.hash]),
  ),
});

export const reviewChange = (review, approved) => {
  if (approved.definitionHash !== review.definitionSection.hash)
    return 'definition_changed';
  if (
    [...review.progressSections].some(
      ([id, region]) => approved.progress[id] !== region.hash,
    )
  ) {
    return 'manual_takeover';
  }
  return null;
};

const validSnapshotId = (value) =>
  typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);

const validApproval = (approval) =>
  hasFields(approval, 'definitionText', 'definitionHash', 'metrics', 'progress') &&
  typeof approval.definitionText === 'string' &&
  approval.definitionHash === digest(approval.definitionText) &&
  isFingerprintMap(approval.metrics) &&
  isFingerprintMap(approval.progress) &&
  Object.keys(approval.metrics).length === Object.keys(approval.progress).length &&
  Object.keys(approval.metrics).every((id) => Object.hasOwn(approval.progress, id));

const validPending = (pending, approved) => {
  if (
    !hasFields(pending, 'snapshotId', 'requestHash', 'candidate', 'updatedKrIds') ||
    !validSnapshotId(pending.snapshotId) ||
    !isHash(pending.requestHash) ||
    !Array.isArray(pending.updatedKrIds) ||
    !pending.updatedKrIds.length ||
    new Set(pending.updatedKrIds).size !== pending.updatedKrIds.length
  )
    return false;
  const review = parseReview(pending.candidate);
  return (
    review.definitionSection.hash === approved.definitionHash &&
    pending.updatedKrIds.every((id) => review.progressSections.has(id)) &&
    [...review.progressSections].every(
      ([id, region]) =>
        (region.hash !== approved.progress[id]) === pending.updatedKrIds.includes(id),
    )
  );
};

const validState = (state) => {
  if (
    !hasFields(
      state,
      'version',
      'projectId',
      'noteId',
      'approved',
      'pause',
      'snapshot',
      'pending',
    ) ||
    state.version !== 1 ||
    typeof state.projectId !== 'string' ||
    typeof state.noteId !== 'string' ||
    !validApproval(state.approved) ||
    ![
      null,
      'definition_changed',
      'manual_takeover',
      'manual_pause',
      'invalid_note_format',
      'note_moved',
      'note_not_found',
    ].includes(state.pause)
  )
    return false;
  if (state.snapshot !== null) {
    const { snapshot } = state;
    if (state.pending !== null || state.pause !== null || !validSnapshotId(snapshot?.id))
      return false;
    if (hasFields(snapshot, 'id', 'completedRequestHash'))
      return isHash(snapshot.completedRequestHash);
    return (
      hasFields(snapshot, 'id', 'content') &&
      reviewChange(parseReview(snapshot.content), state.approved) === null
    );
  }
  return (
    state.pending === null ||
    (state.pause === null && validPending(state.pending, state.approved))
  );
};

export const readState = async (path, binding) => {
  let raw;
  try {
    // The approval, one snapshot or candidate, and bounded metadata fit well
    // within this ceiling even when JSON must escape the Markdown.
    if ((await stat(path)).size > 4 * 1024 * 1024)
      throw new ReviewError('invalid_local_state');
    raw = await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    if (error instanceof ReviewError) throw error;
    throw new ReviewError('local_state_error');
  }
  let state;
  try {
    state = JSON.parse(raw);
    if (!validState(state)) throw new Error();
  } catch {
    throw new ReviewError('invalid_local_state');
  }
  if (state.projectId !== binding.projectId || state.noteId !== binding.noteId) {
    throw new ReviewError('binding_mismatch');
  }
  return state;
};

export const writeState = async (path, state) => {
  const temp = `${path}.tmp`;
  try {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const file = await open(temp, 'w', 0o600);
    try {
      await file.writeFile(JSON.stringify(state), 'utf8');
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temp, path);
  } catch {
    throw new ReviewError('local_state_error');
  }
};

export const dropState = async (path) => {
  try {
    await rm(`${path}.tmp`, { force: true });
    await rm(path, { force: true });
  } catch {
    throw new ReviewError('local_state_error');
  }
};

const openMutex = (address) =>
  new Promise((resolve, reject) => {
    const server = createServer((socket) => socket.destroy());
    server.once('error', reject);
    server.listen({ ...address, exclusive: true }, () => resolve(server));
  });

// Use an OS-owned listener for mutual exclusion, so process death releases
// the lock while its on-disk pending commit survives. The listener serves no
// requests. On platforms without an ephemeral named pipe/socket, use loopback.
export const withBinding = async (directory, noteId, operation) => {
  const path = join(directory, `${digest(noteId)}.json`);
  const key = digest(process.platform === 'win32' ? path.toLowerCase() : path);
  const name = `sp-project-okr-${key}`;
  const address =
    process.platform === 'win32'
      ? { path: `\\\\.\\pipe\\${name}` }
      : process.platform === 'linux'
        ? { path: `\0${name}` }
        : { host: '127.0.0.1', port: 49152 + (parseInt(key.slice(0, 4), 16) % 16384) };
  const deadline = Date.now() + 2000;
  let server;
  while (!server) {
    try {
      server = await openMutex(address);
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw new ReviewError('local_state_error');
      if (Date.now() >= deadline) throw new ReviewError('binding_busy');
      await setTimeout(40);
    }
  }
  try {
    return await operation(path);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
};
