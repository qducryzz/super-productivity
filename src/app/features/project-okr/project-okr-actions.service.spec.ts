import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideMockStore } from '@ngrx/store/testing';
import { of } from 'rxjs';
import { saveReviewDefinition } from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import { T } from '../../t.const';
import { Note } from '../note/note.model';
import { selectAllNotes } from '../note/store/note.reducer';
import { ProjectOkrActionsService } from './project-okr-actions.service';
import { ProjectOkrEditorService } from './project-okr-editor.service';
import { ProjectOkrService } from './project-okr.service';

describe('ProjectOkrActionsService', () => {
  const note: Note = {
    id: 'note',
    projectId: 'project',
    content: saveReviewDefinition(null, 'Goal', [
      {
        krId: 'KR-1',
        definition: { type: 'acceptance', title: 'A', acceptanceCriteria: 'a' },
      },
    ]),
    created: 1,
    modified: 1,
    isPinnedToToday: false,
  };
  let answers: boolean[];
  let editor: jasmine.SpyObj<ProjectOkrEditorService>;
  let okr: {
    canManage: boolean;
    deleteScope: jasmine.Spy;
    deleteConfirmedTasks: jasmine.Spy;
    removeGoal: jasmine.Spy;
  };
  let actions: ProjectOkrActionsService;

  beforeEach(() => {
    answers = [];
    editor = jasmine.createSpyObj('ProjectOkrEditorService', [
      'recordResult',
      'removeKeyResult',
      'reorderKeyResults',
    ]);
    editor.recordResult.and.resolveTo(undefined);
    editor.removeKeyResult.and.resolveTo(undefined);
    editor.reorderKeyResults.and.resolveTo(undefined);
    okr = {
      canManage: true,
      removeGoal: jasmine.createSpy('removeGoal').and.returnValue(true),
      deleteScope: jasmine.createSpy().and.returnValue({ roots: [], tasks: [] }),
      deleteConfirmedTasks: jasmine.createSpy().and.returnValue(true),
    };
    TestBed.configureTestingModule({
      providers: [
        provideMockStore({ selectors: [{ selector: selectAllNotes, value: [note] }] }),
        { provide: ProjectOkrEditorService, useValue: editor },
        { provide: ProjectOkrService, useValue: okr },
        {
          provide: MatDialog,
          useValue: { open: () => ({ afterClosed: () => of(answers.shift() ?? false) }) },
        },
      ],
    });
    actions = TestBed.inject(ProjectOkrActionsService);
  });

  it('resets only after the confirmation', async () => {
    answers = [false];
    expect(await actions.resetResult('project', 'note', 'KR-1')).toEqual({ done: false });
    expect(editor.recordResult).not.toHaveBeenCalled();
    answers = [true];
    expect(await actions.resetResult('project', 'note', 'KR-1')).toEqual({ done: true });
    expect(editor.recordResult).toHaveBeenCalledOnceWith(note, 'KR-1', null);
  });

  it('removes a key result without tasks in one confirmation', async () => {
    answers = [true];
    const afterRemoved = jasmine.createSpy('afterRemoved');
    expect(
      await actions.removeKeyResult('project', 'note', 'KR-1', afterRemoved),
    ).toEqual({
      done: true,
    });
    expect(editor.removeKeyResult).toHaveBeenCalledOnceWith(note, 'KR-1');
    expect(afterRemoved).toHaveBeenCalled();
  });

  it('keeps the tasks unless the listed ones are confirmed', async () => {
    okr.deleteScope.and.returnValue({ roots: ['t'], tasks: [{ id: 't', title: 'T' }] });
    answers = [true, false];
    expect(await actions.removeKeyResult('project', 'note', 'KR-1')).toEqual({
      done: true,
      message: T.F.NOTE.OKR.KR_DELETED_TASKS_RETAINED,
    });
    expect(okr.deleteConfirmedTasks).not.toHaveBeenCalled();

    answers = [true, true];
    expect(await actions.removeKeyResult('project', 'note', 'KR-1')).toEqual({
      done: true,
    });
    expect(okr.deleteConfirmedTasks).toHaveBeenCalled();
  });

  it('reports a refused save', async () => {
    editor.removeKeyResult.and.resolveTo('note_conflict');
    answers = [true];
    expect(await actions.removeKeyResult('project', 'note', 'KR-1')).toEqual({
      done: false,
      message: T.F.NOTE.OKR.NOTE_CHANGED,
    });
  });

  it('removes a goal only after the confirmation', async () => {
    answers = [false];
    expect(await actions.removeGoal('project', 'note')).toEqual({ done: false });
    expect(okr.removeGoal).not.toHaveBeenCalled();
    answers = [true];
    expect(await actions.removeGoal('project', 'note')).toEqual({ done: true });
    expect(okr.removeGoal).toHaveBeenCalledOnceWith(note);
    expect(await actions.removeGoal('project', 'other')).toEqual({ done: false });
  });

  it('acts only on the named goal', async () => {
    answers = [true];
    expect(await actions.resetResult('project', 'other', 'KR-1')).toEqual({
      done: false,
    });
    expect(editor.recordResult).not.toHaveBeenCalled();
  });

  it('saves a new order without asking', async () => {
    expect(await actions.reorderKeyResults('project', 'note', ['KR-1'])).toEqual({
      done: true,
    });
    expect(editor.reorderKeyResults).toHaveBeenCalledOnceWith(note, ['KR-1']);
    editor.reorderKeyResults.and.resolveTo('note_conflict');
    expect(await actions.reorderKeyResults('project', 'note', ['KR-1'])).toEqual({
      done: false,
      message: T.F.NOTE.OKR.NOTE_CHANGED,
    });
    expect(await actions.reorderKeyResults('project', 'other', ['KR-1'])).toEqual({
      done: false,
    });
  });
});
