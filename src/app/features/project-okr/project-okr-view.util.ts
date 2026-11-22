import {
  parseReview,
  type ProjectReview,
} from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import type { Note } from '../note/note.model';
import type { TaskCopy } from '../tasks/task.model';

/** A key result as parsed from the review note: definition plus current result. */
export type ProjectOkrKeyResult = ProjectReview['keyResults'][number];

/** The parsed review of one project, as the task list's key-result view reads it. */
export interface ProjectOkrView {
  projectId: string;
  noteId: string;
  objective: string;
  keyResults: readonly ProjectOkrKeyResult[];
}

/**
 * Drop target / group key of the "No key result" bucket in the key-result
 * grouping: dropping a task there clears its `okrRef`. Never persisted; it only
 * flows through the in-memory group keys and drop data.
 */
export const NO_KEY_RESULT_GROUP_ID = 'NO_KEY_RESULT_GROUP';

const REVIEW_NOTE_MARKER = /^<!-- sp-okr:v/m;

export const isReviewNote = (note: Pick<Note, 'content'>): boolean =>
  REVIEW_NOTE_MARKER.test(note.content);

/**
 * The project's single review note, or `undefined` when it has none or several
 * (the dialog asks the user to resolve duplicates first). Returns the store's
 * own object, so a `computed` over it only changes when that note does.
 */
export const findProjectReviewNote = (
  notes: readonly Note[],
  projectId: string,
): Note | undefined => {
  let found: Note | undefined;
  for (const note of notes) {
    if (note.projectId !== projectId || !isReviewNote(note)) continue;
    if (found) return undefined;
    found = note;
  }
  return found;
};

/**
 * The review note as a view model, or `undefined` when it does not parse. A
 * draft without key results still counts: it shows its goal and no groups.
 */
export const toProjectOkrView = (note: Note): ProjectOkrView | undefined => {
  if (!note.projectId) return undefined;
  try {
    const review = parseReview(note.content, { allowDraft: true });
    return {
      projectId: note.projectId,
      noteId: note.id,
      objective: review.objective,
      keyResults: review.keyResults,
    };
  } catch {
    return undefined;
  }
};

export const readProjectOkrView = (
  notes: readonly Note[],
  projectId: string,
): ProjectOkrView | undefined => {
  const note = findProjectReviewNote(notes, projectId);
  return note ? toProjectOkrView(note) : undefined;
};

export interface KeyResultTaskGroup<T> {
  /** The key result's id, or {@link NO_KEY_RESULT_GROUP_ID}. Stable across renames. */
  key: string;
  /** `undefined` for the "No key result" bucket. */
  keyResult?: ProjectOkrKeyResult;
  tasks: T[];
}

/**
 * Groups top-level tasks under the key result their `okrRef` names, in the
 * review's definition order. Every key result gets a group, empty ones
 * included, so each is a drop target. Tasks without a link, or whose link
 * names another note or a key result that no longer exists, go to a trailing
 * "No key result" group. That group is always present too: dragging a task
 * into it unlinks the task. Input order is kept inside each group, so the
 * customizer's sort still applies.
 */
export const groupTasksByKeyResult = <T extends Pick<TaskCopy, 'okrRef'>>(
  tasks: readonly T[],
  view: Pick<ProjectOkrView, 'noteId' | 'keyResults'>,
): KeyResultTaskGroup<T>[] => {
  const groups = view.keyResults.map(
    (keyResult): KeyResultTaskGroup<T> => ({ key: keyResult.krId, keyResult, tasks: [] }),
  );
  const byKrId = new Map(groups.map((group) => [group.key, group]));
  const unlinked: T[] = [];
  for (const task of tasks) {
    const ref = task.okrRef;
    const group = ref && ref.noteId === view.noteId ? byKrId.get(ref.krId) : undefined;
    if (group) group.tasks.push(task);
    else unlinked.push(task);
  }
  return [...groups, { key: NO_KEY_RESULT_GROUP_ID, tasks: unlinked }];
};

/**
 * Whether the key result's verified result reaches its target. Unverified
 * results never count as met.
 */
export const isKeyResultMet = (kr: ProjectOkrKeyResult): boolean => {
  if (kr.progress.verifiedAt === null) return false;
  if (kr.definition.type === 'acceptance') return kr.progress.status === 'met';
  const value = kr.progress.value;
  if (value === null || value === undefined) return false;
  return kr.definition.comparison === 'gte'
    ? value >= kr.definition.target
    : value <= kr.definition.target;
};

/**
 * Where the current value sits between baseline (0) and target (1), clamped.
 * Read only from the key result's own numbers, never from task completion.
 * `null` for acceptance results, unverified results and a zero-width range.
 */
export const keyResultTrackPosition = (kr: ProjectOkrKeyResult): number | null => {
  if (kr.definition.type !== 'number' || kr.progress.verifiedAt === null) return null;
  const value = kr.progress.value;
  const { baseline, target } = kr.definition;
  if (value === null || value === undefined || baseline === target) return null;
  return Math.min(1, Math.max(0, (value - baseline) / (target - baseline)));
};
