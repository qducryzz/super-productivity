import {
  parseReview,
  saveManualProgress,
  saveReviewDefinition,
  type KrUpdate,
} from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import { Note } from '../note/note.model';
import { TaskOkrRef } from '../tasks/task.model';
import {
  findProjectReviewNote,
  findProjectReviewNotes,
  groupTasksByKeyResult,
  isKeyResultMet,
  keyResultGroupKey,
  keyResultTrackPosition,
  NO_KEY_RESULT_GROUP_ID,
  parseKeyResultGroupKey,
  type ProjectOkrView,
  readProjectOkrViews,
  toProjectOkrView,
} from './project-okr-view.util';

describe('project-okr-view.util', () => {
  const definition = saveReviewDefinition(null, 'Ship a reliable core flow', [
    {
      krId: 'KR-1',
      definition: {
        type: 'number',
        title: 'Lower error rate',
        unit: '%',
        baseline: 5,
        comparison: 'lte',
        target: 1,
        measurement: 'Regression suite',
      },
    },
    {
      krId: 'KR-2',
      definition: {
        type: 'acceptance',
        title: 'Restore works',
        acceptanceCriteria: 'Drill',
      },
    },
  ]);
  const note = (fields: Partial<Note> = {}): Note => ({
    id: 'note',
    projectId: 'project',
    content: definition,
    created: 1,
    modified: 1,
    isPinnedToToday: false,
    ...fields,
  });
  const verified = (
    content: string,
    krId: string,
    observation: KrUpdate['observation'],
  ): string =>
    saveManualProgress(content, parseReview(content, { allowDraft: true }), krId, {
      krId,
      observation,
      verifiedAt: '2026-11-20T10:00:00+08:00',
      evidence: [{ label: 'Report', ref: 'test-run:1' }],
      explanation: 'Checked.',
    });
  const keyResults = (content: string): ProjectOkrView['keyResults'] =>
    toProjectOkrView(note({ content }))!.keyResults;

  describe('findProjectReviewNotes / readProjectOkrViews', () => {
    it('lists every goal of the project, oldest first', () => {
      const second = note({ id: 'second', created: 5 });
      const first = note({ created: 2 });
      const plain = note({ id: 'plain', content: '# Ideas' });
      const other = note({ id: 'other', projectId: 'other' });
      expect(findProjectReviewNotes([second, plain, first, other], 'project')).toEqual([
        first,
        second,
      ]);
      expect(findProjectReviewNote([second, first], 'project', 'second')).toBe(second);
      expect(findProjectReviewNote([second, first], 'other', 'second')).toBeUndefined();
      expect(readProjectOkrViews([plain, second, first], 'project')).toEqual([
        {
          projectId: 'project',
          noteId: 'note',
          objective: 'Ship a reliable core flow',
          keyResults: jasmine.any(Array),
        },
        jasmine.objectContaining({ noteId: 'second' }),
      ]);
    });

    it('leaves out plain and broken notes', () => {
      expect(readProjectOkrViews([note({ content: '# Ideas' })], 'project')).toEqual([]);
      expect(
        readProjectOkrViews(
          [note({ id: 'broken', content: '<!-- sp-okr:v1 -->\nbroken' }), note()],
          'project',
        ).map(({ noteId }) => noteId),
      ).toEqual(['note']);
    });
  });

  describe('keyResultGroupKey / parseKeyResultGroupKey', () => {
    it('names the goal and the key result, and reads them back', () => {
      const key = keyResultGroupKey({ noteId: 'n_1-a', krId: 'KR-2' });
      expect(key).toBe('n_1-a:KR-2');
      expect(parseKeyResultGroupKey(key)).toEqual({ noteId: 'n_1-a', krId: 'KR-2' });
      expect(parseKeyResultGroupKey(NO_KEY_RESULT_GROUP_ID)).toBeNull();
    });
  });

  describe('groupTasksByKeyResult', () => {
    const view = (noteId = 'note'): ProjectOkrView => ({
      projectId: 'project',
      noteId,
      objective: 'Goal',
      keyResults: keyResults(definition),
    });
    const task = (
      id: string,
      okrRef?: TaskOkrRef | null,
    ): { id: string; okrRef?: TaskOkrRef | null } => ({ id, okrRef });
    const keys = (groups: { key: string }[]): string[] => groups.map((g) => g.key);

    it('keeps definition order, empty groups and the input order inside a group', () => {
      const { goals, unlinked } = groupTasksByKeyResult(
        [
          task('b', { noteId: 'note', krId: 'KR-1' }),
          task('a', { noteId: 'note', krId: 'KR-1' }),
        ],
        [view()],
      );
      const [groups] = goals.map((goal) => goal.groups);
      expect(keys(groups)).toEqual(['note:KR-1', 'note:KR-2']);
      expect(groups[0].tasks.map((t) => t.id)).toEqual(['b', 'a']);
      expect(groups[0].keyResult?.definition.title).toBe('Lower error rate');
      expect(groups[0].noteId).toBe('note');
      expect(groups[1].tasks).toEqual([]);
      // "No key result" stays as a drop target even when empty.
      expect(unlinked).toEqual({ key: NO_KEY_RESULT_GROUP_ID, tasks: [] });
    });

    it('keeps the same key result id apart across goals', () => {
      const { goals, unlinked } = groupTasksByKeyResult(
        [
          task('first', { noteId: 'note', krId: 'KR-1' }),
          task('second', { noteId: 'other', krId: 'KR-1' }),
        ],
        [view(), view('other')],
      );
      expect(goals.map((goal) => goal.view.noteId)).toEqual(['note', 'other']);
      expect(goals[0].groups[0].tasks.map((t) => t.id)).toEqual(['first']);
      expect(goals[1].groups[0].tasks.map((t) => t.id)).toEqual(['second']);
      expect(keys(goals[1].groups)).toEqual(['other:KR-1', 'other:KR-2']);
      expect(unlinked.tasks).toEqual([]);
    });

    it('puts unlinked and inactive links into "No key result"', () => {
      const { unlinked } = groupTasksByKeyResult(
        [
          task('none'),
          task('cleared', null),
          task('gone', { noteId: 'note', krId: 'KR-99' }),
          task('removed goal', { noteId: 'removed', krId: 'KR-1' }),
          task('linked', { noteId: 'note', krId: 'KR-2' }),
        ],
        [view()],
      );
      expect(unlinked.keyResult).toBeUndefined();
      expect(unlinked.tasks.map((t) => t.id)).toEqual([
        'none',
        'cleared',
        'gone',
        'removed goal',
      ]);
    });

    it('gives a goal without key results no groups', () => {
      const { goals, unlinked } = groupTasksByKeyResult(
        [task('a')],
        [{ ...view(), keyResults: [] }],
      );
      expect(goals[0].groups).toEqual([]);
      expect(unlinked.tasks.map((t) => t.id)).toEqual(['a']);
    });
  });

  describe('isKeyResultMet / keyResultTrackPosition', () => {
    it('treats unverified results as not met and without a position', () => {
      const [numeric, acceptance] = keyResults(definition);
      expect(isKeyResultMet(numeric)).toBeFalse();
      expect(isKeyResultMet(acceptance)).toBeFalse();
      expect(keyResultTrackPosition(numeric)).toBeNull();
      expect(keyResultTrackPosition(acceptance)).toBeNull();
    });

    it('compares a numeric result in the defined direction', () => {
      const halfway = keyResults(verified(definition, 'KR-1', { value: 3 }))[0];
      expect(isKeyResultMet(halfway)).toBeFalse();
      expect(keyResultTrackPosition(halfway)).toBe(0.5);

      const reached = keyResults(verified(definition, 'KR-1', { value: 0.5 }))[0];
      expect(isKeyResultMet(reached)).toBeTrue();
      expect(keyResultTrackPosition(reached)).toBe(1);

      const worse = keyResults(verified(definition, 'KR-1', { value: 7 }))[0];
      expect(keyResultTrackPosition(worse)).toBe(0);
    });

    it('reads an acceptance result from its status', () => {
      const met = keyResults(verified(definition, 'KR-2', { status: 'met' }))[1];
      const notMet = keyResults(verified(definition, 'KR-2', { status: 'not_met' }))[1];
      expect(isKeyResultMet(met)).toBeTrue();
      expect(isKeyResultMet(notMet)).toBeFalse();
    });
  });
});
