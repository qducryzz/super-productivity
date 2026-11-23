import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Store } from '@ngrx/store';
import { LayoutService } from '../../core-ui/layout/layout.service';
import { selectTaskEntities } from '../tasks/store/task.selectors';
import type { TaskCopy } from '../tasks/task.model';
import { TaskService } from '../tasks/task.service';
import type { KeyResultRef } from './project-okr-view.util';

export interface OkrAddTaskTarget extends KeyResultRef {
  projectId: string;
}

/**
 * Adding a task under a key result goes through the regular add-task bar, the
 * one the header's + opens, so short syntax, notes, dates and the rest work
 * the same. While the bar is open for a key result, each task it adds starts
 * in that project, linked to the key result. Local UI state, never persisted;
 * it ends when the bar closes.
 */
@Injectable({ providedIn: 'root' })
export class ProjectOkrAddTaskTargetService {
  private readonly _layout = inject(LayoutService);
  private readonly _tasks = inject(TaskService);
  private readonly _taskEntities = inject(Store).selectSignal(selectTaskEntities);
  private readonly _target = signal<OkrAddTaskTarget | null>(null);
  readonly target = this._target.asReadonly();

  /** What the add-task bar adds to each new task while it adds to a key result. */
  readonly additionalFields = computed<Partial<TaskCopy> | undefined>(() => {
    const target = this._target();
    return target
      ? {
          projectId: target.projectId,
          okrRef: { noteId: target.noteId, krId: target.krId },
        }
      : undefined;
  });

  constructor() {
    effect(() => {
      if (!this._layout.isShowAddTaskBar()) untracked(() => this._target.set(null));
    });
  }

  open(target: OkrAddTaskTarget): void {
    this._target.set(target);
    this._layout.showAddTaskBar();
  }

  /**
   * A key result only takes top-level tasks of its own project. When the bar's
   * project shortcut moved the new task elsewhere, it keeps the task and drops
   * the link.
   */
  afterTaskAdd(taskId: string): void {
    const target = this._target();
    const task = this._taskEntities()[taskId];
    if (!target || !task?.okrRef) return;
    if (task.projectId !== target.projectId || task.parentId) {
      this._tasks.update(taskId, { okrRef: null });
    }
  }
}
