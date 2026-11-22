import { TestBed } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { BehaviorSubject } from 'rxjs';
import { saveReviewDefinition } from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import { IS_ELECTRON_TOKEN } from '../../app.constants';
import { DateService } from '../../core/date/date.service';
import { GlobalConfigService } from '../config/global-config.service';
import { Note } from '../note/note.model';
import { NoteService } from '../note/note.service';
import { ProjectService } from '../project/project.service';
import { RecentlyDeletedService } from '../tasks/recently-deleted/recently-deleted.service';
import { selectTaskEntities } from '../tasks/store/task.selectors';
import { DEFAULT_TASK, Task } from '../tasks/task.model';
import { TaskService } from '../tasks/task.service';
import { ProjectOkrService } from './project-okr.service';

describe('ProjectOkrService', () => {
  const content = saveReviewDefinition(null, 'Goal', [
    {
      krId: 'KR-1',
      definition: { type: 'acceptance', title: 'First', acceptanceCriteria: 'Proof' },
    },
    {
      krId: 'KR-2',
      definition: { type: 'acceptance', title: 'Second', acceptanceCriteria: 'Proof' },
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
  const ref = { noteId: note.id, krId: 'KR-1' };
  const task = (id: string, fields: Partial<Task> = {}): Task => ({
    ...DEFAULT_TASK,
    id,
    title: id,
    projectId: 'project',
    ...fields,
  });
  let instance: ProjectOkrService;
  let tasks: jasmine.SpyObj<TaskService>;
  let notes: jasmine.SpyObj<NoteService>;
  let trash: jasmine.SpyObj<RecentlyDeletedService>;
  let noteState: BehaviorSubject<Note[]>;
  let setEntities: (entities: Record<string, Task>) => void;
  let originalEa: typeof window.ea;

  beforeEach(() => {
    originalEa = window.ea;
    window.ea = {
      projectOkrMaintenance: async () => ({ status: 'paused' }),
    } as unknown as typeof window.ea;
    noteState = new BehaviorSubject([note]);
    notes = jasmine.createSpyObj('NoteService', ['add', 'saveContentIfCurrent'], {
      notes$: noteState,
    });
    tasks = jasmine.createSpyObj('TaskService', [
      'update',
      'removeMultipleTasks',
      'setDone',
      'setUnDone',
      'setSelectedId',
      'getAllTasksForProject',
    ]);
    trash = jasmine.createSpyObj('RecentlyDeletedService', ['getEntries']);
    TestBed.configureTestingModule({
      providers: [
        provideMockStore(),
        { provide: IS_ELECTRON_TOKEN, useValue: true },
        { provide: NoteService, useValue: notes },
        { provide: TaskService, useValue: tasks },
        { provide: ProjectService, useValue: {} },
        { provide: RecentlyDeletedService, useValue: trash },
        { provide: GlobalConfigService, useValue: {} },
        { provide: DateService, useValue: {} },
      ],
    });
    const store = TestBed.inject(MockStore);
    const selector = store.overrideSelector(selectTaskEntities, {});
    setEntities = (entities) => {
      selector.setResult(entities);
      store.refreshState();
    };
    instance = TestBed.inject(ProjectOkrService);
  });

  afterEach(() => {
    window.ea = originalEa;
  });

  it('does not overwrite an existing KR binding but allows an expired reference to be reassigned', () => {
    setEntities({ root: task('root', { okrRef: ref }) });
    expect(instance.linkTask(note, 'KR-2', 'root')).toBeFalse();
    expect(tasks.update).not.toHaveBeenCalled();
    setEntities({ root: task('root', { okrRef: { ...ref, krId: 'KR-99' } }) });
    tasks.update.and.callFake((id, changes) => setEntities({ [id]: task(id, changes) }));
    expect(instance.linkTask(note, 'KR-2', 'root')).toBeTrue();
    expect(tasks.update).toHaveBeenCalledOnceWith('root', {
      okrRef: { ...ref, krId: 'KR-2' },
    });
  });

  it('can explicitly unlink a moved task but cannot add it to the delete scope', () => {
    setEntities({ moved: task('moved', { okrRef: ref, projectId: 'other' }) });
    expect(instance.deleteScope('project', note.id, 'KR-1').roots).toEqual([]);
    tasks.update.and.callFake((id, changes) =>
      setEntities({ [id]: task(id, { projectId: 'other', ...changes }) }),
    );
    expect(instance.unlinkTask(note, 'KR-1', 'moved')).toBeTrue();
    expect(tasks.update).toHaveBeenCalledOnceWith('moved', { okrRef: null });
  });

  it('does not delete tasks when the second confirmation no longer covers the current family', () => {
    const nextContent = saveReviewDefinition(content, 'Goal', []);
    noteState.next([{ ...note, content: nextContent }]);
    setEntities({ root: task('root', { okrRef: ref }) });
    const baseline = instance.deleteScope('project', note.id, 'KR-1');
    setEntities({
      root: task('root', { okrRef: ref, subTaskIds: ['newChild'] }),
      newChild: task('newChild', { parentId: 'root' }),
    });
    expect(instance.deleteConfirmedTasks(note, 'KR-1', baseline)).toBeFalse();
    expect(tasks.removeMultipleTasks).not.toHaveBeenCalled();
  });

  it('does not put a family with an unlisted child in the confirmed delete scope', () => {
    noteState.next([{ ...note, content: saveReviewDefinition(content, 'Goal', []) }]);
    setEntities({ root: task('root', { okrRef: ref }) });
    const before = instance.deleteScope('project', note.id, 'KR-1');
    setEntities({
      root: task('root', { okrRef: ref }),
      orphan: task('orphan', { parentId: 'root' }),
    });
    expect(instance.deleteScope('project', note.id, 'KR-1').roots).toEqual([]);
    expect(instance.deleteConfirmedTasks(note, 'KR-1', before)).toBeFalse();
    expect(tasks.removeMultipleTasks).not.toHaveBeenCalled();
  });

  it('pauses before attempting the note CAS and retains a rejected edit', async () => {
    const pause = spyOn(instance, 'maintenance').and.resolveTo({
      status: 'outcome_unknown',
      reason: 'outcome_unknown',
    });
    expect(await instance.saveReview('project', note, 'changed', true)).toBe(
      'outcome_unknown',
    );
    expect(notes.saveContentIfCurrent).not.toHaveBeenCalled();
    pause.and.resolveTo({ status: 'paused' });
    notes.saveContentIfCurrent.and.returnValue({ status: 'conflict' });
    expect(await instance.saveReview('project', note, 'changed', true)).toBe(
      'note_conflict',
    );
    expect(notes.saveContentIfCurrent).toHaveBeenCalledOnceWith(
      note.id,
      { projectId: 'project', content },
      'changed',
    );
  });

  it('pauses and rechecks the current note even for an explicit reset matching the old baseline', async () => {
    const pause = spyOn(instance, 'maintenance').and.resolveTo({ status: 'paused' });
    notes.saveContentIfCurrent.and.returnValue({ status: 'conflict' });
    expect(await instance.saveReview('project', note, content, true)).toBe(
      'note_conflict',
    );
    expect(pause).toHaveBeenCalled();
    expect(notes.saveContentIfCurrent).toHaveBeenCalledOnceWith(
      note.id,
      { projectId: 'project', content },
      content,
    );
  });

  it('reads archived links and existing trash without treating a restored task as unavailable', async () => {
    const archived = task('archive', { okrRef: ref });
    const deleted = task('deleted', { okrRef: ref });
    const restored = task('restored', { okrRef: ref });
    setEntities({ restored });
    tasks.getAllTasksForProject.and.resolveTo([archived, restored]);
    trash.getEntries.and.resolveTo([
      { id: deleted.id, deletedAt: 1, task: deleted, subTasks: [] },
      { id: restored.id, deletedAt: 1, task: restored, subTasks: [] },
    ]);
    expect(await instance.linkedHistory(note)).toEqual({
      archived: [archived],
      deleted: [deleted],
    });
    expect(tasks.removeMultipleTasks).not.toHaveBeenCalled();
    expect(tasks.update).not.toHaveBeenCalled();
  });

  it('adds a task from the key-result view only for a single review note', () => {
    const addTask = spyOn(instance, 'addTask').and.returnValue(true);
    expect(instance.addTaskToKeyResult('project', 'KR-1', 'New')).toBeTrue();
    expect(addTask).toHaveBeenCalledOnceWith(note, 'KR-1', 'New');

    addTask.calls.reset();
    noteState.next([note, { ...note, id: 'second' }]);
    expect(instance.addTaskToKeyResult('project', 'KR-1', 'New')).toBeFalse();
    expect(addTask).not.toHaveBeenCalled();
  });

  describe('moveTaskToKeyResult', () => {
    beforeEach(() => {
      tasks.update.and.callFake((id, changes) =>
        setEntities({ [id]: task(id, { okrRef: ref, ...changes }) }),
      );
    });

    it('replaces an existing link with one task update', () => {
      setEntities({ root: task('root', { okrRef: ref }) });
      expect(instance.moveTaskToKeyResult('project', 'root', 'KR-2')).toBeTrue();
      expect(tasks.update).toHaveBeenCalledOnceWith('root', {
        okrRef: { noteId: note.id, krId: 'KR-2' },
      });
    });

    it('unlinks with an explicit null and leaves an unlinked task alone', () => {
      setEntities({ root: task('root', { okrRef: ref }) });
      expect(instance.moveTaskToKeyResult('project', 'root', null)).toBeTrue();
      expect(tasks.update).toHaveBeenCalledOnceWith('root', { okrRef: null });

      tasks.update.calls.reset();
      setEntities({ free: task('free') });
      expect(instance.moveTaskToKeyResult('project', 'free', null)).toBeTrue();
      expect(tasks.update).not.toHaveBeenCalled();
    });

    it('writes nothing for the current key result, an unknown one, a subtask or another project', () => {
      setEntities({
        root: task('root', { okrRef: ref }),
        child: task('child', { parentId: 'root' }),
        foreign: task('foreign', { projectId: 'other' }),
      });
      expect(instance.moveTaskToKeyResult('project', 'root', 'KR-1')).toBeTrue();
      expect(instance.moveTaskToKeyResult('project', 'root', 'KR-99')).toBeFalse();
      expect(instance.moveTaskToKeyResult('project', 'child', 'KR-2')).toBeFalse();
      expect(instance.moveTaskToKeyResult('project', 'foreign', 'KR-2')).toBeFalse();
      expect(tasks.update).not.toHaveBeenCalled();
    });

    it('writes nothing while the project has two review notes', () => {
      noteState.next([note, { ...note, id: 'second' }]);
      setEntities({ root: task('root', { okrRef: ref }) });
      expect(instance.moveTaskToKeyResult('project', 'root', 'KR-2')).toBeFalse();
      expect(tasks.update).not.toHaveBeenCalled();
    });

    // Relinking writes only the task, so it does not need the designated desktop.
    it('relinks on the web, without the desktop maintenance bridge', () => {
      window.ea = {} as typeof window.ea;
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          provideMockStore(),
          { provide: IS_ELECTRON_TOKEN, useValue: false },
          { provide: NoteService, useValue: notes },
          { provide: TaskService, useValue: tasks },
          { provide: ProjectService, useValue: {} },
          { provide: RecentlyDeletedService, useValue: trash },
          { provide: GlobalConfigService, useValue: {} },
          { provide: DateService, useValue: {} },
        ],
      });
      const store = TestBed.inject(MockStore);
      store.overrideSelector(selectTaskEntities, { root: task('root', { okrRef: ref }) });
      store.refreshState();
      const web = TestBed.inject(ProjectOkrService);
      expect(web.canManage).toBeFalse();
      tasks.update.and.callFake((id, changes) => {
        store.overrideSelector(selectTaskEntities, { [id]: task(id, changes) });
        store.refreshState();
      });
      expect(web.moveTaskToKeyResult('project', 'root', 'KR-2')).toBeTrue();
      expect(tasks.update).toHaveBeenCalledOnceWith('root', {
        okrRef: { noteId: note.id, krId: 'KR-2' },
      });
    });
  });
});
