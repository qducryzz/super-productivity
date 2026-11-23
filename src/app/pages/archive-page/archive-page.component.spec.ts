import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { DateService } from '../../core/date/date.service';
import { TaskArchiveService } from '../../features/archive/task-archive.service';
import { selectAllProjectColorsAndTitles } from '../../features/project/store/project.selectors';
import { DEFAULT_TASK, Task } from '../../features/tasks/task.model';
import { TaskSharedActions } from '../../root-store/meta/task-shared.actions';
import { ArchivePageComponent } from './archive-page.component';

describe('ArchivePageComponent', () => {
  const task = (id: string, extra: Partial<Task> = {}): Task => ({
    ...DEFAULT_TASK,
    id,
    title: id,
    projectId: 'p1',
    isDone: true,
    created: 1,
    ...extra,
  });
  const tasks = [
    task('Old', { doneOn: 100 }),
    task('New parent', { doneOn: 300, subTaskIds: ['Child'] }),
    task('Child', { doneOn: 300, parentId: 'New parent' }),
    task('Other project', { doneOn: 200, projectId: 'p2', notes: 'rigging notes' }),
  ];
  let fixture: ComponentFixture<ArchivePageComponent>;
  let component: ArchivePageComponent;
  let store: MockStore;
  let confirm: boolean;

  beforeEach(async () => {
    confirm = true;
    TestBed.configureTestingModule({
      imports: [ArchivePageComponent, TranslateModule.forRoot(), NoopAnimationsModule],
      providers: [
        provideMockStore({
          selectors: [
            {
              selector: selectAllProjectColorsAndTitles,
              value: {
                p1: { title: 'IntoDead', color: '#f00' },
                p2: { title: 'Website' },
              },
            },
          ],
        }),
        {
          provide: TaskArchiveService,
          useValue: {
            load: () =>
              Promise.resolve({
                ids: tasks.map(({ id }) => id),
                entities: Object.fromEntries(tasks.map((t) => [t.id, t])),
              }),
          },
        },
        {
          provide: MatDialog,
          useValue: {
            open: jasmine
              .createSpy('open')
              .and.callFake(() => ({ afterClosed: () => of(confirm) })),
          },
        },
        {
          provide: DateService,
          useValue: { todayStr: () => '2026-11-23', getStartOfNextDayDiffMs: () => 0 },
        },
      ],
    });
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
    fixture = TestBed.createComponent(ArchivePageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  const titles = (): string[] => component.shown().map(({ task: t }) => t.title);

  it('lists top-level archived tasks newest first, subtasks with their parent', () => {
    expect(titles()).toEqual(['New parent', 'Other project', 'Old']);
    expect(component.shown()[0].subTasks.map(({ id }) => id)).toEqual(['Child']);
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('IntoDead');
    expect(text).toContain('Website');
  });

  it('searches titles and notes, including subtasks, and filters by project', () => {
    component.setSearch('rigging');
    expect(titles()).toEqual(['Other project']);
    component.setSearch('child');
    expect(titles()).toEqual(['New parent']);
    component.setSearch('');
    component.setProject('p1');
    expect(titles()).toEqual(['New parent', 'Old']);
    expect(component.projectOptions().map(({ title }) => title)).toEqual([
      'IntoDead',
      'Website',
    ]);
  });

  it('restores a task with its subtasks into Today after a confirmation', async () => {
    const [row] = component.shown();
    confirm = false;
    await component.restore(row.task, row.subTasks);
    expect(store.dispatch).not.toHaveBeenCalled();

    confirm = true;
    await component.restore(row.task, row.subTasks);
    expect(store.dispatch).toHaveBeenCalledOnceWith(
      TaskSharedActions.restoreTask({
        task: row.task,
        subTasks: row.subTasks,
        restoreToToday: { today: '2026-11-23', startOfNextDayDiffMs: 0 },
      }),
    );
    expect(titles()).toEqual(['Other project', 'Old']);
  });
});
