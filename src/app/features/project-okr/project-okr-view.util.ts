import {
  parseReview,
  type ProjectReview,
} from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import type { Note } from '../note/note.model';
import type { TaskCopy } from '../tasks/task.model';

/** A key result as parsed from the review note: definition plus current result. */
export type ProjectOkrKeyResult = ProjectReview['keyResults'][number];

/**
 * One goal of a project, as the task list's key-result view reads it. Each
 * goal is its own review note; a project can have several.
 */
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
 * The project's review notes, one per goal, oldest first so goals keep their
 * place as new ones are added. The store's own objects, so a `computed` over
 * them only changes when a note does.
 */
export const findProjectReviewNotes = (
  notes: readonly Note[],
  projectId: string,
): Note[] =>
  notes
    .filter((note) => note.projectId === projectId && isReviewNote(note))
    .sort((a, b) => a.created - b.created);

/** One goal's review note of the project, by its note id. */
export const findProjectReviewNote = (
  notes: readonly Note[],
  projectId: string,
  noteId: string,
): Note | undefined =>
  notes.find(
    (note) => note.id === noteId && note.projectId === projectId && isReviewNote(note),
  );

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

/** The project's goals that parse, in goal order. Broken notes are left out. */
export const readProjectOkrViews = (
  notes: readonly Note[],
  projectId: string,
): ProjectOkrView[] =>
  findProjectReviewNotes(notes, projectId)
    .map(toProjectOkrView)
    .filter((view): view is ProjectOkrView => !!view);

/** A key result across goals: its goal's note and its id within that note. */
export interface KeyResultRef {
  noteId: string;
  krId: string;
}

/**
 * The group key and drop target of a key result. Key-result ids repeat across
 * goals (each note numbers its own from KR-1), so the key names the note too.
 * Note ids never contain a colon.
 */
export const keyResultGroupKey = ({ noteId, krId }: KeyResultRef): string =>
  `${noteId}:${krId}`;

/** The key result a group key names, or `null` for "No key result" and unknown keys. */
export const parseKeyResultGroupKey = (key: string): KeyResultRef | null => {
  const at = key.lastIndexOf(':');
  return at > 0 && at < key.length - 1
    ? { noteId: key.slice(0, at), krId: key.slice(at + 1) }
    : null;
};

export interface KeyResultTaskGroup<T> {
  /** {@link keyResultGroupKey}, or {@link NO_KEY_RESULT_GROUP_ID}. Stable across renames. */
  key: string;
  /** The goal's note; `undefined` for the "No key result" bucket. */
  noteId?: string;
  /** `undefined` for the "No key result" bucket. */
  keyResult?: ProjectOkrKeyResult;
  tasks: T[];
}

/** One goal's key-result groups, as the task list shows them under the goal. */
export interface GoalTaskGroups<T> {
  view: ProjectOkrView;
  groups: KeyResultTaskGroup<T>[];
}

/**
 * Groups top-level tasks under the key result their `okrRef` names: goal by
 * goal, each in its review's definition order. Every key result gets a group,
 * empty ones included, so each is a drop target. Tasks without a link, or
 * whose link names a goal or key result that no longer exists, go to the
 * "No key result" group, which is always present too: dragging a task into it
 * unlinks the task. Input order is kept inside each group, so the customizer's
 * sort still applies.
 */
export const groupTasksByKeyResult = <T extends Pick<TaskCopy, 'okrRef'>>(
  tasks: readonly T[],
  views: readonly ProjectOkrView[],
): { goals: GoalTaskGroups<T>[]; unlinked: KeyResultTaskGroup<T> } => {
  const byKey = new Map<string, KeyResultTaskGroup<T>>();
  const goals = views.map((view) => ({
    view,
    groups: view.keyResults.map((keyResult) => {
      const key = keyResultGroupKey({ noteId: view.noteId, krId: keyResult.krId });
      const group: KeyResultTaskGroup<T> = {
        key,
        noteId: view.noteId,
        keyResult,
        tasks: [],
      };
      byKey.set(key, group);
      return group;
    }),
  }));
  const unlinked: KeyResultTaskGroup<T> = { key: NO_KEY_RESULT_GROUP_ID, tasks: [] };
  for (const task of tasks) {
    const ref = task.okrRef;
    (ref ? (byKey.get(keyResultGroupKey(ref)) ?? unlinked) : unlinked).tasks.push(task);
  }
  return { goals, unlinked };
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
