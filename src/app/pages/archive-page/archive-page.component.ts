import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import {
  MatFormField,
  MatLabel,
  MatPrefix,
  MatSuffix,
} from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { MatOption, MatSelect } from '@angular/material/select';
import { MatTooltip } from '@angular/material/tooltip';
import { Store } from '@ngrx/store';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { DateService } from '../../core/date/date.service';
import { TaskArchiveService } from '../../features/archive/task-archive.service';
import { selectAllProjectColorsAndTitles } from '../../features/project/store/project.selectors';
import { DialogViewArchivedTaskComponent } from '../../features/tasks/dialog-view-archived-task/dialog-view-archived-task.component';
import { Task } from '../../features/tasks/task.model';
import { TaskSharedActions } from '../../root-store/meta/task-shared.actions';
import { T } from '../../t.const';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { MsToStringPipe } from '../../ui/duration/ms-to-string.pipe';

/** How many rows render before "Show more"; archives can hold thousands. */
const PAGE_SIZE = 100;

/** When a task left the active list: done, else last changed, else created. */
export const archivedAt = (task: Task): number =>
  task.doneOn ?? task.modified ?? task.created;

/**
 * Every archived task of every project in one flat list, newest first: the
 * place to find finished work again. Subtasks stay with their parent (shown
 * as a count). Search matches titles and notes; a project filter narrows it.
 */
@Component({
  selector: 'archive-page',
  templateUrl: './archive-page.component.html',
  styleUrls: ['./archive-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    MatButton,
    MatFormField,
    MatIcon,
    MatIconButton,
    MatInput,
    MatLabel,
    MatOption,
    MatPrefix,
    MatSelect,
    MatSuffix,
    MatTooltip,
    MsToStringPipe,
    TranslatePipe,
  ],
})
export class ArchivePageComponent implements OnInit {
  private readonly _taskArchiveService = inject(TaskArchiveService);
  private readonly _matDialog = inject(MatDialog);
  private readonly _store = inject(Store);
  private readonly _dateService = inject(DateService);

  readonly T = T;
  readonly searchTerm = signal('');
  /** A project id, or `''` for all projects. */
  readonly projectFilter = signal('');
  readonly limit = signal(PAGE_SIZE);
  readonly isLoading = signal(true);
  readonly projects = this._store.selectSignal(selectAllProjectColorsAndTitles);

  private readonly _tasks = signal<Task[]>([]);
  /** The archive's top-level tasks with their subtasks, newest first. */
  private readonly _rows = computed(() => {
    const tasks = this._tasks();
    const byId = new Map(tasks.map((task) => [task.id, task]));
    return tasks
      .filter((task) => !task.parentId || !byId.has(task.parentId))
      .map((task) => ({
        task,
        subTasks: task.subTaskIds
          .map((id) => byId.get(id))
          .filter((sub): sub is Task => !!sub),
      }))
      .sort((a, b) => archivedAt(b.task) - archivedAt(a.task));
  });

  /** Projects that have archived tasks, for the filter, by title. */
  readonly projectOptions = computed(() => {
    const projects = this.projects() as Record<string, { title: string } | undefined>;
    const ids = new Set(this._rows().map(({ task }) => task.projectId));
    return [...ids]
      .filter((id) => !!id && projects[id])
      .map((id) => ({ id, title: projects[id]!.title }))
      .sort((a, b) => a.title.localeCompare(b.title));
  });

  readonly matches = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const projectId = this.projectFilter();
    return this._rows().filter(
      ({ task, subTasks }) =>
        (!projectId || task.projectId === projectId) &&
        (!term ||
          [task, ...subTasks].some(
            (t) =>
              t.title.toLowerCase().includes(term) ||
              (t.notes ?? '').toLowerCase().includes(term),
          )),
    );
  });
  readonly shown = computed(() => this.matches().slice(0, this.limit()));
  readonly total = computed(() => this._rows().length);

  ngOnInit(): void {
    void this.reload();
  }

  async reload(): Promise<void> {
    this.isLoading.set(true);
    try {
      const archive = await this._taskArchiveService.load();
      this._tasks.set(
        archive.ids
          .map((id) => archive.entities[id])
          .filter((task): task is Task => !!task),
      );
    } finally {
      this.isLoading.set(false);
    }
  }

  setSearch(term: string): void {
    this.searchTerm.set(term);
    this.limit.set(PAGE_SIZE);
  }

  setProject(projectId: string): void {
    this.projectFilter.set(projectId);
    this.limit.set(PAGE_SIZE);
  }

  showMore(): void {
    this.limit.update((limit) => limit + PAGE_SIZE);
  }

  projectOf(task: Task): { title: string; color?: string } | undefined {
    return (this.projects() as Record<string, { title: string; color?: string }>)[
      task.projectId
    ];
  }

  viewDetails(task: Task): void {
    this._matDialog.open(DialogViewArchivedTaskComponent, {
      restoreFocus: true,
      data: { task },
    });
  }

  /** Moves the task, with its subtasks, back into Today, as History does. */
  async restore(task: Task, subTasks: Task[]): Promise<void> {
    const isConfirmed = await firstValueFrom(
      this._matDialog
        .open(DialogConfirmComponent, {
          restoreFocus: true,
          data: {
            okTxt: T.G.DO_IT,
            message: T.F.WORKLOG.D_CONFIRM_RESTORE,
            translateParams: { title: task.title },
          },
        })
        .afterClosed(),
    );
    if (isConfirmed !== true) return;
    this._store.dispatch(
      TaskSharedActions.restoreTask({
        task,
        subTasks,
        restoreToToday: {
          today: this._dateService.todayStr(),
          startOfNextDayDiffMs: this._dateService.getStartOfNextDayDiffMs(),
        },
      }),
    );
    const restored = new Set([task.id, ...subTasks.map(({ id }) => id)]);
    this._tasks.update((tasks) => tasks.filter(({ id }) => !restored.has(id)));
  }
}
