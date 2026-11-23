import { TestBed } from '@angular/core/testing';
import {
  parseReview,
  readReviewRemarks,
  saveManualProgress,
  saveReviewDefinition,
} from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import { Note } from '../note/note.model';
import { ProjectOkrEditorService } from './project-okr-editor.service';
import { ProjectOkrService } from './project-okr.service';

describe('ProjectOkrEditorService', () => {
  const content = saveReviewDefinition(null, 'Reliable core flow', [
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
  const note: Note = {
    id: 'note',
    projectId: 'project',
    content,
    created: 1,
    modified: 1,
    isPinnedToToday: false,
  };
  let saveReview: jasmine.Spy;
  let editor: ProjectOkrEditorService;
  const saved = (): { content: string; pause: boolean } => {
    const [projectId, baseline, candidate, pause] = saveReview.calls.mostRecent().args;
    expect(projectId).toBe('project');
    expect(baseline).toBe(note);
    return { content: candidate, pause };
  };

  beforeEach(() => {
    saveReview = jasmine.createSpy('saveReview').and.resolveTo(undefined);
    TestBed.configureTestingModule({
      providers: [{ provide: ProjectOkrService, useValue: { saveReview } }],
    });
    editor = TestBed.inject(ProjectOkrEditorService);
  });

  it('renames the goal with one pausing save', async () => {
    expect(await editor.renameGoal(note, '  Ship   a calm core flow ')).toBeUndefined();
    const { content: next, pause } = saved();
    expect(pause).toBeTrue();
    expect(parseReview(next).objective).toBe('Ship a calm core flow');
    expect(parseReview(next).keyResults.length).toBe(2);
  });

  it('replaces one key result and leaves the others as they were', async () => {
    await editor.saveKeyResult(note, 'KR-2', {
      type: 'acceptance',
      title: 'Restore passes',
      acceptanceCriteria: 'Monthly drill passes',
    });
    const { content: next, pause } = saved();
    expect(pause).toBeTrue();
    const [first, second] = parseReview(next).keyResults;
    expect(first.definition).toEqual(parseReview(content).keyResults[0].definition);
    expect(second.definition).toEqual({
      type: 'acceptance',
      title: 'Restore passes',
      acceptanceCriteria: 'Monthly drill passes',
    });
  });

  it('appends a new key result with an unverified result section', async () => {
    await editor.saveKeyResult(note, 'KR-3', {
      type: 'acceptance',
      title: 'Docs updated',
      acceptanceCriteria: 'Wiki reviewed',
    });
    const review = parseReview(saved().content);
    expect(review.keyResults.map(({ krId }) => krId)).toEqual(['KR-1', 'KR-2', 'KR-3']);
    expect(review.keyResults[2].progress.status).toBe('unverified');
  });

  it('reorders key results with their results, keeping unlisted ones', async () => {
    const recorded = saveManualProgress(content, parseReview(content), 'KR-2', {
      krId: 'KR-2',
      observation: { status: 'met' },
      verifiedAt: '2026-11-01T00:00:00.000Z',
      evidence: [{ label: 'Drill', ref: 'run:1' }],
      explanation: 'Passed.',
    });
    const withResult = { ...note, content: recorded };
    await editor.reorderKeyResults(withResult, ['KR-2', 'KR-1']);
    const [, baseline, candidate, pause] = saveReview.calls.mostRecent().args;
    expect(baseline).toBe(withResult);
    expect(pause).toBeTrue();
    expect(
      parseReview(candidate).keyResults.map(({ krId, progress }) => [
        krId,
        progress.verifiedAt,
      ]),
    ).toEqual([
      ['KR-2', '2026-11-01T00:00:00.000Z'],
      ['KR-1', null],
    ]);

    saveReview.calls.reset();
    await editor.reorderKeyResults(note, ['KR-2']);
    expect(parseReview(saved().content).keyResults.map(({ krId }) => krId)).toEqual([
      'KR-2',
      'KR-1',
    ]);
    saveReview.calls.reset();
    expect(await editor.reorderKeyResults(note, ['KR-1', 'KR-2'])).toBeUndefined();
    expect(saveReview).not.toHaveBeenCalled();
  });

  it('removes a key result', async () => {
    await editor.removeKeyResult(note, 'KR-1');
    expect(parseReview(saved().content).keyResults.map(({ krId }) => krId)).toEqual([
      'KR-2',
    ]);
  });

  it('records and resets a result, pausing maintenance', async () => {
    await editor.recordResult(note, 'KR-1', {
      krId: 'KR-1',
      observation: { value: 3 },
      verifiedAt: '2026-11-22T10:00:00+08:00',
      evidence: [{ label: 'Report', ref: 'run:3' }],
      explanation: 'Measured.',
    });
    const recorded = saved();
    expect(recorded.pause).toBeTrue();
    expect(parseReview(recorded.content).keyResults[0].progress.value).toBe(3);

    const withResult: Note = { ...note, content: recorded.content };
    saveReview.calls.reset();
    await editor.recordResult(withResult, 'KR-1', null);
    const [, , reset, pause] = saveReview.calls.mostRecent().args;
    expect(pause).toBeTrue();
    expect(parseReview(reset).keyResults[0].progress.verifiedAt).toBeNull();
  });

  it('saves review notes without pausing maintenance', async () => {
    await editor.saveRemarks(note, 'Revisit in December.');
    const { content: next, pause } = saved();
    expect(pause).toBeFalse();
    expect(readReviewRemarks(next, parseReview(next))).toContain('Revisit in December.');
  });

  it('writes nothing for an unchanged definition', async () => {
    const [first] = parseReview(content).keyResults;
    expect(await editor.saveKeyResult(note, 'KR-1', first.definition)).toBeUndefined();
    expect(saveReview).not.toHaveBeenCalled();
  });

  it('refuses invalid fields without writing', async () => {
    expect(
      await editor.saveKeyResult(note, 'KR-1', {
        type: 'acceptance',
        title: '',
        acceptanceCriteria: 'x',
      }),
    ).toBe('invalid_fields');
    expect(await editor.renameGoal({ ...note, content: '# Not a review' }, 'x')).toBe(
      'invalid_fields',
    );
    expect(saveReview).not.toHaveBeenCalled();
  });

  it('passes on a refusal from the conditional save', async () => {
    saveReview.and.resolveTo('note_conflict');
    expect(await editor.removeKeyResult(note, 'KR-2')).toBe('note_conflict');
  });
});
