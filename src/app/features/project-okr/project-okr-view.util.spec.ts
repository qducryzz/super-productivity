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
  groupTasksByKeyResult,
  isKeyResultMet,
  keyResultTrackPosition,
  NO_KEY_RESULT_GROUP_ID,
  type ProjectOkrView,
  readProjectOkrView,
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

  describe('findProjectReviewNote / readProjectOkrView', () => {
    it('finds the single review note of the project', () => {
      const review = note();
      const plain = note({ id: 'plain', content: '# Ideas' });
      const other = note({ id: 'other', projectId: 'other' });
      expect(findProjectReviewNote([plain, review, other], 'project')).toBe(review);
      expect(readProjectOkrView([plain, review], 'project')).toEqual({
        projectId: 'project',
        noteId: 'note',
        objective: 'Ship a reliable core flow',
        keyResults: jasmine.any(Array),
      });
    });

    it('returns nothing for no review, two reviews or a broken one', () => {
      expect(
        readProjectOkrView([note({ content: '# Ideas' })], 'project'),
      ).toBeUndefined();
      expect(
        findProjectReviewNote([note(), note({ id: 'second' })], 'project'),
      ).toBeUndefined();
      expect(
        readProjectOkrView([note({ content: '<!-- sp-okr:v1 -->\nbroken' })], 'project'),
      ).toBeUndefined();
    });
  });

  describe('groupTasksByKeyResult', () => {
    const view = { noteId: 'note', keyResults: keyResults(definition) };
    const task = (
      id: string,
      okrRef?: TaskOkrRef | null,
    ): { id: string; okrRef?: TaskOkrRef | null } => ({ id, okrRef });

    it('keeps definition order, empty groups and the input order inside a group', () => {
      const groups = groupTasksByKeyResult(
        [
          task('b', { noteId: 'note', krId: 'KR-1' }),
          task('a', { noteId: 'note', krId: 'KR-1' }),
        ],
        view,
      );
      // "No key result" stays as a drop target even when empty.
      expect(groups.map((g) => g.key)).toEqual(['KR-1', 'KR-2', NO_KEY_RESULT_GROUP_ID]);
      expect(groups[0].tasks.map((t) => t.id)).toEqual(['b', 'a']);
      expect(groups[0].keyResult?.definition.title).toBe('Lower error rate');
      expect(groups[1].tasks).toEqual([]);
      expect(groups[2].tasks).toEqual([]);
    });

    it('puts unlinked and inactive links into a trailing "No key result" group', () => {
      const groups = groupTasksByKeyResult(
        [
          task('none'),
          task('cleared', null),
          task('gone', { noteId: 'note', krId: 'KR-99' }),
          task('foreign', { noteId: 'other-note', krId: 'KR-1' }),
          task('linked', { noteId: 'note', krId: 'KR-2' }),
        ],
        view,
      );
      expect(groups.map((g) => g.key)).toEqual(['KR-1', 'KR-2', NO_KEY_RESULT_GROUP_ID]);
      expect(groups[2].keyResult).toBeUndefined();
      expect(groups[2].tasks.map((t) => t.id)).toEqual([
        'none',
        'cleared',
        'gone',
        'foreign',
      ]);
    });

    it('has no groups but "No key result" for a draft without key results', () => {
      const groups = groupTasksByKeyResult([task('a')], {
        noteId: 'note',
        keyResults: [],
      });
      expect(groups.map((g) => g.key)).toEqual([NO_KEY_RESULT_GROUP_ID]);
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
