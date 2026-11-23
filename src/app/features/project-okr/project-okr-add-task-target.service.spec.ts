import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { LayoutService } from '../../core-ui/layout/layout.service';
import { selectTaskEntities } from '../tasks/store/task.selectors';
import { DEFAULT_TASK, Task } from '../tasks/task.model';
import { TaskService } from '../tasks/task.service';
import { ProjectOkrAddTaskTargetService } from './project-okr-add-task-target.service';

describe('ProjectOkrAddTaskTargetService', () => {
  const isShowAddTaskBar = signal(false);
  let layout: { isShowAddTaskBar: typeof isShowAddTaskBar; showAddTaskBar: jasmine.Spy };
  let tasks: jasmine.SpyObj<TaskService>;
  let store: MockStore;
  let service: ProjectOkrAddTaskTargetService;
  const target = { projectId: 'project', noteId: 'note', krId: 'KR-1' };
  const task = (extra: Partial<Task>): Task => ({
    ...DEFAULT_TASK,
    id: 't',
    title: 'T',
    projectId: 'project',
    okrRef: { noteId: 'note', krId: 'KR-1' },
    ...extra,
  });

  beforeEach(() => {
    isShowAddTaskBar.set(false);
    layout = {
      isShowAddTaskBar,
      showAddTaskBar: jasmine
        .createSpy('showAddTaskBar')
        .and.callFake(() => isShowAddTaskBar.set(true)),
    };
    tasks = jasmine.createSpyObj('TaskService', ['update']);
    TestBed.configureTestingModule({
      providers: [
        provideMockStore({ selectors: [{ selector: selectTaskEntities, value: {} }] }),
        { provide: LayoutService, useValue: layout },
        { provide: TaskService, useValue: tasks },
      ],
    });
    store = TestBed.inject(MockStore);
    service = TestBed.inject(ProjectOkrAddTaskTargetService);
  });

  it('opens the add-task bar adding into the project, linked to the key result', () => {
    service.open(target);
    expect(layout.showAddTaskBar).toHaveBeenCalled();
    expect(service.additionalFields()).toEqual({
      projectId: 'project',
      okrRef: { noteId: 'note', krId: 'KR-1' },
    });
  });

  it('forgets the key result once the bar closes', () => {
    service.open(target);
    TestBed.tick();
    isShowAddTaskBar.set(false);
    TestBed.tick();
    expect(service.target()).toBeNull();
    expect(service.additionalFields()).toBeUndefined();
  });

  it('drops the link of a task the project shortcut moved elsewhere', () => {
    service.open(target);
    store.overrideSelector(selectTaskEntities, {
      t: task({ projectId: 'elsewhere' }),
    });
    store.refreshState();
    service.afterTaskAdd('t');
    expect(tasks.update).toHaveBeenCalledOnceWith('t', { okrRef: null });
  });

  it('keeps the link of a task added to the project', () => {
    service.open(target);
    store.overrideSelector(selectTaskEntities, { t: task({}) });
    store.refreshState();
    service.afterTaskAdd('t');
    expect(tasks.update).not.toHaveBeenCalled();
  });
});
