import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { TranslateModule } from '@ngx-translate/core';
import { EMPTY } from 'rxjs';
import { saveReviewDefinition } from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import { SnackService } from '../../core/snack/snack.service';
import { T } from '../../t.const';
import { Note } from '../note/note.model';
import { selectAllNotes } from '../note/store/note.reducer';
import { ProjectService } from '../project/project.service';
import { MentionConfigService } from '../tasks/mention-config.service';
import { selectTaskEntities } from '../tasks/store/task.selectors';
import { DEFAULT_TASK, Task } from '../tasks/task.model';
import { emptyKrDraft } from './project-okr-draft.util';
import { ProjectOkrEditorService } from './project-okr-editor.service';
import { ProjectOkrAddTaskTargetService } from './project-okr-add-task-target.service';
import { ProjectOkrPanelComponent } from './project-okr-panel.component';
import { ProjectOkrPanelService } from './project-okr-panel.service';
import { ProjectOkrService } from './project-okr.service';

describe('ProjectOkrPanelComponent', () => {
  const note: Note = {
    id: 'note',
    projectId: 'project',
    content: saveReviewDefinition(null, 'Reliable core flow', [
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
    ]),
    created: 1,
    modified: 1,
    isPinnedToToday: false,
  };
  const linked: Task = {
    ...DEFAULT_TASK,
    id: 'task',
    title: 'Fix flaky login test',
    projectId: 'project',
    okrRef: { noteId: 'note', krId: 'KR-1' },
  };
  let editor: jasmine.SpyObj<ProjectOkrEditorService>;
  let fixture: ComponentFixture<ProjectOkrPanelComponent>;
  let component: ProjectOkrPanelComponent;
  let panel: ProjectOkrPanelService;

  let addTaskTarget: jasmine.SpyObj<ProjectOkrAddTaskTargetService>;
  const setup = (canManage = true, notes: Note[] = [note]): void => {
    addTaskTarget = jasmine.createSpyObj('ProjectOkrAddTaskTargetService', ['open']);
    editor = jasmine.createSpyObj('ProjectOkrEditorService', [
      'renameGoal',
      'saveKeyResult',
      'removeKeyResult',
      'recordResult',
      'saveRemarks',
    ]);
    for (const spy of Object.values(editor))
      (spy as jasmine.Spy).and.resolveTo(undefined);
    TestBed.configureTestingModule({
      imports: [
        ProjectOkrPanelComponent,
        TranslateModule.forRoot(),
        NoopAnimationsModule,
      ],
      providers: [
        provideMockStore({
          selectors: [
            { selector: selectAllNotes, value: notes },
            { selector: selectTaskEntities, value: { task: linked } },
          ],
        }),
        { provide: ProjectOkrEditorService, useValue: editor },
        {
          provide: ProjectOkrService,
          useValue: {
            canManage,
            maintenance: jasmine.createSpy().and.resolveTo({ status: 'paused' }),
            deleteScope: () => ({ roots: [], tasks: [] }),
          },
        },
        { provide: MatDialog, useValue: { open: jasmine.createSpy('open') } },
        { provide: ProjectService, useValue: { list: () => [] } },
        { provide: MentionConfigService, useValue: { mentionConfig$: EMPTY } },
        { provide: SnackService, useValue: { open: jasmine.createSpy('snack') } },
        { provide: ProjectOkrAddTaskTargetService, useValue: addTaskTarget },
      ],
    });
    spyOn(TestBed.inject(MockStore), 'dispatch');
    panel = TestBed.inject(ProjectOkrPanelService);
    fixture = TestBed.createComponent(ProjectOkrPanelComponent);
    component = fixture.componentInstance;
  };
  const show = (target: Parameters<ProjectOkrPanelService['open']>[0]): HTMLElement => {
    panel.open(target);
    fixture.detectChanges();
    return fixture.nativeElement;
  };
  const keyResult = {
    kind: 'keyResult',
    projectId: 'project',
    noteId: 'note',
    krId: 'KR-1',
  } as const;

  it('shows a key result as rows with its linked tasks', () => {
    setup();
    const host = show(keyResult);
    const text = host.textContent ?? '';
    expect(text).toContain('Lower error rate');
    expect(text).toContain('5 % →');
    expect(text).toContain('Regression suite');
    expect(text).toContain('Fix flaky login test');
    expect(component.linkedTasks().map(({ id }) => id)).toEqual(['task']);
  });

  it('saves an edited definition against the note it started from', async () => {
    setup();
    show(keyResult);
    component.editDefinition('target');
    component.patchDraft({ target: 2 });
    await component.saveDefinition();
    expect(editor.saveKeyResult).toHaveBeenCalledOnceWith(note, 'KR-1', {
      title: 'Lower error rate',
      type: 'number',
      unit: '%',
      baseline: 5,
      comparison: 'lte',
      target: 2,
      measurement: 'Regression suite',
    });
    expect(component.editing()).toBeNull();
  });

  it('keeps the form open and explains a conflict', async () => {
    setup();
    show(keyResult);
    editor.saveKeyResult.and.resolveTo('note_conflict');
    component.editDefinition();
    component.patchDraft({ measurement: 'Nightly suite' });
    await component.saveDefinition();
    expect(component.editing()).toBe('definition');
    expect(component.feedback()).toBe(T.F.NOTE.OKR.NOTE_CHANGED);
  });

  it('records a result only with evidence and an explanation', async () => {
    setup();
    show(keyResult);
    component.editResult();
    component.resultValue = 3;
    await component.saveResult();
    expect(editor.recordResult).not.toHaveBeenCalled();
    expect(component.feedback()).toBe(T.F.NOTE.OKR.INVALID_FIELDS);

    component.evidenceLabel = 'Report';
    component.evidenceRef = 'run:3';
    component.explanation = 'Measured.';
    await component.saveResult();
    expect(editor.recordResult).toHaveBeenCalledOnceWith(
      note,
      'KR-1',
      jasmine.objectContaining({
        krId: 'KR-1',
        observation: { value: 3 },
        evidence: [{ label: 'Report', ref: 'run:3' }],
        explanation: 'Measured.',
      }),
    );
  });

  it('saves a new key result once its required fields are filled', async () => {
    setup();
    show({
      kind: 'draft',
      projectId: 'project',
      noteId: 'note',
      draft: { ...emptyKrDraft(), type: 'acceptance', title: 'Restore works' },
    });
    expect(component.editing()).toBe('definition');
    expect(component.missing()).toEqual(['acceptanceCriteria']);
    component.patchDraft({ acceptanceCriteria: 'Drill passes' });
    expect(component.missing()).toEqual([]);
    await component.saveDefinition();
    const [baseline, krId, definition] = editor.saveKeyResult.calls.mostRecent().args;
    expect(baseline).toBe(note);
    expect(krId).toMatch(/^KR-\d+$/);
    expect(definition).toEqual({
      title: 'Restore works',
      type: 'acceptance',
      acceptanceCriteria: 'Drill passes',
    });
    expect(panel.target()).toEqual({
      kind: 'keyResult',
      projectId: 'project',
      noteId: 'note',
      krId,
    });
  });

  it('renames the goal and saves review notes', async () => {
    setup();
    show({ kind: 'goal', projectId: 'project', noteId: 'note' });
    await component.renameGoal('A calm core flow', true);
    expect(editor.renameGoal).toHaveBeenCalledOnceWith(note, 'A calm core flow');
    component.editRemarks();
    component.remarksDraft = 'Revisit in December.';
    await component.saveRemarks();
    expect(editor.saveRemarks).toHaveBeenCalledOnceWith(note, 'Revisit in December.');
  });

  it('lists the key results on the goal and opens one on click', () => {
    setup();
    const host = show({ kind: 'goal', projectId: 'project', noteId: 'note' });
    const line = host.querySelector<HTMLElement>('.kr-line')!;
    expect(line.textContent).toContain('Lower error rate');
    line.click();
    expect(panel.target()).toEqual(keyResult);
  });

  it('shows the goal its target names when the project has several', () => {
    const second: Note = {
      ...note,
      id: 'second',
      created: 2,
      content: saveReviewDefinition(null, 'Grow the community', []),
    };
    setup(true, [note, second]);
    const host = show({ kind: 'goal', projectId: 'project', noteId: 'second' });
    expect(component.note()).toBe(second);
    expect(host.querySelectorAll('.kr-line').length).toBe(0);
    show(keyResult);
    expect(component.note()).toBe(note);
  });

  it('adds a task through the regular add-task bar, linked to the key result', () => {
    setup();
    const host = show(keyResult);
    host.querySelector<HTMLElement>('.add-task')!.click();
    expect(addTaskTarget.open).toHaveBeenCalledOnceWith({
      projectId: 'project',
      noteId: 'note',
      krId: 'KR-1',
    });
  });

  it('starts recording a result from a click on the result', () => {
    setup();
    const host = show(keyResult);
    host.querySelector<HTMLElement>('.result')!.click();
    expect(component.editing()).toBe('result');
  });

  it('opens straight into the result form when asked to', () => {
    setup();
    show({ ...keyResult, edit: 'result' });
    expect(component.editing()).toBe('result');
  });

  it('is read-only without the designated desktop', async () => {
    setup(false);
    const host = show(keyResult);
    expect(host.querySelector('.more-btn')).toBeNull();
    // Linking a task writes only the task, so adding one works everywhere.
    expect(host.querySelector('.add-task')).not.toBeNull();
    component.editDefinition();
    component.editResult();
    expect(component.editing()).toBeNull();
    await fixture.whenStable();
    expect(component.isPaused()).toBeFalse();
  });
});
