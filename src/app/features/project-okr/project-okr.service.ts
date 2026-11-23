import { inject, Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import {
  parseReview,
  type ProjectReview,
} from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import type {
  ProjectOkrMaintenanceRequest,
  ProjectOkrMaintenanceResult,
} from '../../../../electron/shared-with-frontend/project-okr-maintenance.model';
import { IS_ELECTRON_TOKEN } from '../../app.constants';
import { DateService } from '../../core/date/date.service';
import { TaskSharedActions } from '../../root-store/meta/task-shared.actions';
import { GlobalConfigService } from '../config/global-config.service';
import { Note } from '../note/note.model';
import { NoteService } from '../note/note.service';
import { ProjectService } from '../project/project.service';
import { RecentlyDeletedService } from '../tasks/recently-deleted/recently-deleted.service';
import { parseProjectChanges } from '../tasks/short-syntax';
import { selectTaskEntities } from '../tasks/store/task.selectors';
import { Task, TaskOkrRef } from '../tasks/task.model';
import { TaskService } from '../tasks/task.service';
import { getDeadlineAutoPlanFields } from '../tasks/util/get-deadline-auto-plan-fields';
import { WorkContextType } from '../work-context/work-context.model';
import { isReviewNote, type KeyResultRef } from './project-okr-view.util';

export interface KrDeleteScope {
  roots: readonly string[];
  tasks: readonly { id: string; title: string; parentId?: string }[];
}

@Injectable({ providedIn: 'root' })
export class ProjectOkrService {
  private readonly _store = inject(Store);
  private readonly _notes = inject(NoteService);
  private readonly _tasks = inject(TaskService);
  private readonly _recentlyDeleted = inject(RecentlyDeletedService);
  private readonly _projects = inject(ProjectService);
  private readonly _config = inject(GlobalConfigService);
  private readonly _date = inject(DateService);
  private readonly _allNotes = toSignal(this._notes.notes$, { requireSync: true });
  private readonly _taskEntities = this._store.selectSignal(selectTaskEntities);
  readonly isDesktop = inject(IS_ELECTRON_TOKEN);
  readonly canManage =
    this.isDesktop && typeof window.ea?.projectOkrMaintenance === 'function';

  /** The project's review notes, one per goal. */
  reviewNotes(projectId: string): Note[] {
    return this._allNotes().filter(
      (note) => note.projectId === projectId && isReviewNote(note),
    );
  }

  projectTasks(projectId: string): Task[] {
    return Object.values(this._taskEntities()).filter(
      (task): task is Task => !!task && task.projectId === projectId && !task.parentId,
    );
  }

  subtasksOf(root: Task): Task[] {
    const state = this._taskEntities();
    return root.subTaskIds
      .map((id) => state[id])
      .filter(
        (task): task is Task =>
          !!task && task.parentId === root.id && task.projectId === root.projectId,
      );
  }

  invalidLinks(note: Note, review: ProjectReview): Task[] {
    return Object.values(this._taskEntities()).filter(
      (task): task is Task =>
        !!task &&
        task.okrRef?.noteId === note.id &&
        (task.projectId !== note.projectId ||
          !!task.parentId ||
          !review.progressSections.has(task.okrRef.krId)),
    );
  }

  async linkedHistory(note: Note): Promise<{ archived: Task[]; deleted: Task[] }> {
    const [all, trash] = await Promise.all([
      this._tasks.getAllTasksForProject(note.projectId ?? ''),
      this._recentlyDeleted.getEntries(),
    ]);
    const matches = (task: Task): boolean =>
      task.projectId === note.projectId &&
      !task.parentId &&
      task.okrRef?.noteId === note.id &&
      !this._taskEntities()[task.id];
    return {
      archived: all.filter(matches),
      deleted: trash.map(({ task }) => task).filter(matches),
    };
  }

  async maintenance(
    request: ProjectOkrMaintenanceRequest,
  ): Promise<ProjectOkrMaintenanceResult> {
    if (!this.canManage) return { status: 'blocked', reason: 'upgrade_required' };
    try {
      return await window.ea.projectOkrMaintenance!(request);
    } catch {
      return { status: 'blocked', reason: 'tool_error' };
    }
  }

  async saveReview(
    projectId: string,
    baseline: Note | undefined,
    content: string,
    pause: boolean,
  ): Promise<string | undefined> {
    if (!this.canManage) return 'upgrade_required';
    if (!baseline) {
      // A new goal: one more review note in the project.
      const before = new Set(this.reviewNotes(projectId).map(({ id }) => id));
      this._notes.add({ projectId, content, isPinnedToToday: false }, true);
      return this.reviewNotes(projectId).some(
        (note) => !before.has(note.id) && note.content === content,
      )
        ? undefined
        : 'note_conflict';
    }
    if (pause) {
      const result = await this.maintenance({
        action: 'pause',
        projectId,
        noteId: baseline.id,
      });
      if (result.status !== 'paused' && result.status !== 'unregistered')
        return result.reason ?? 'tool_error';
    }
    return this._notes.saveContentIfCurrent(
      baseline.id,
      { projectId, content: baseline.content },
      content,
    ).status === 'saved'
      ? undefined
      : 'note_conflict';
  }

  /**
   * Deletes a goal's review note. Its tasks keep their link, which no longer
   * matches a goal, so they show under "No key result".
   */
  removeGoal(note: Note): boolean {
    if (!this.canManage || !this._currentReview(note)) return false;
    this._notes.remove(note);
    return !this.reviewNotes(note.projectId ?? '').some(({ id }) => id === note.id);
  }

  linkTask(note: Note, krId: string, taskId: string): boolean {
    const task = this._eligibleTask(note, taskId);
    const review = this._currentReview(note);
    if (
      !task ||
      !review?.progressSections.has(krId) ||
      (task.okrRef?.noteId === note.id &&
        task.okrRef.krId !== krId &&
        review.progressSections.has(task.okrRef.krId))
    ) {
      return false;
    }
    if (task.okrRef?.noteId === note.id && task.okrRef.krId === krId) return true;
    this._tasks.update(task.id, { okrRef: { noteId: note.id, krId } });
    return this._matches(this._taskEntities()[task.id], note.id, krId);
  }

  unlinkTask(note: Note, krId: string, taskId: string): boolean {
    const task = this._taskEntities()[taskId];
    if (
      !this.canManage ||
      !this._currentReview(note) ||
      !this._matches(task, note.id, krId)
    )
      return false;
    this._tasks.update(taskId, { okrRef: null });
    return this._taskEntities()[taskId]?.okrRef === null;
  }

  /**
   * Drop target of the task list's key-result view: links a top-level task of
   * the project to a goal's key result, replacing any current link (to this
   * goal or another), or unlinks it (`null`).
   * The drop names its target, so unlike `linkTask` an existing link does not
   * block it. One TASK update at most; returns whether the link now matches.
   *
   * Works on every platform: it writes only the task's own `okrRef`, an
   * ordinary synced task field, never the review note. Note edits keep needing
   * the designated desktop (`canManage`).
   */
  moveTaskToKeyResult(
    projectId: string,
    taskId: string,
    target: KeyResultRef | null,
  ): boolean {
    const candidate = this._taskEntities()[taskId];
    const task =
      candidate?.id === taskId && candidate.projectId === projectId && !candidate.parentId
        ? candidate
        : undefined;
    if (!task) return false;
    if (target === null) {
      if (!task.okrRef) return true;
      this._tasks.update(taskId, { okrRef: null });
      return this._taskEntities()[taskId]?.okrRef === null;
    }
    const note = this.reviewNotes(projectId).find(({ id }) => id === target.noteId);
    const review = note && this._currentReview(note);
    if (!review?.progressSections.has(target.krId)) return false;
    const { noteId, krId } = target;
    if (this._matches(task, noteId, krId)) return true;
    this._tasks.update(taskId, { okrRef: { noteId, krId } });
    return this._matches(this._taskEntities()[taskId], noteId, krId);
  }

  addTask(note: Note, krId: string, rawTitle: string): boolean {
    const title = rawTitle.trim();
    if (
      !this.canManage ||
      !note.projectId ||
      !title ||
      !this._currentReview(note)?.progressSections.has(krId)
    )
      return false;
    const project = this._projects.list().find(({ id }) => id === note.projectId);
    if (!project || project.isArchived) return false;
    const requestedProject = this._config.shortSyntax()?.isEnableProject
      ? parseProjectChanges({ title }, this._projects.list()).projectId
      : undefined;
    if (requestedProject && requestedProject !== project.id) return false;
    const task = this._tasks.createNewTaskWithDefaults({
      title,
      additional: { okrRef: { noteId: note.id, krId } },
      workContextType: WorkContextType.PROJECT,
      workContextId: project.id,
    });
    if (task.parentId || task.projectId !== project.id) return false;
    this._store.dispatch(
      TaskSharedActions.addTask({
        task,
        workContextId: project.id,
        workContextType: WorkContextType.PROJECT,
        isAddToBacklog: false,
        isAddToBottom: false,
        ...getDeadlineAutoPlanFields(this._date, task.deadlineDay, task.deadlineWithTime),
      }),
    );
    return !!this._taskEntities()[task.id];
  }

  toggleTaskDone(note: Note, krId: string, taskId: string): boolean {
    const task = this._eligibleTask(note, taskId);
    if (!task || !this._matches(task, note.id, krId)) return false;
    if (task.isDone) this._tasks.setUnDone(taskId);
    else this._tasks.setDone(taskId);
    return true;
  }

  openTask(taskId: string): void {
    if (this._taskEntities()[taskId]) this._tasks.setSelectedId(taskId);
  }

  deleteScope(projectId: string, noteId: string, krId: string): KrDeleteScope {
    const state = this._taskEntities();
    const childrenByParent = new Map<string, string[]>();
    for (const task of Object.values(state)) {
      if (!task?.parentId) continue;
      const siblings = childrenByParent.get(task.parentId);
      if (siblings) siblings.push(task.id);
      else childrenByParent.set(task.parentId, [task.id]);
    }
    const roots = this.projectTasks(projectId).filter((root) => {
      if (!this._matches(root, noteId, krId)) return false;
      // A disagreement between the stored list and child pointers means the
      // confirmation can't establish a safe family for ordinary cascade.
      const ids = new Set(root.subTaskIds);
      return (
        this.subtasksOf(root).length === ids.size &&
        (childrenByParent.get(root.id) ?? []).every((id) => ids.has(id))
      );
    });
    return {
      roots: roots.map(({ id }) => id),
      tasks: roots
        .flatMap((root) => [root, ...this.subtasksOf(root)])
        .map(({ id, title, parentId }) => ({ id, title, parentId })),
    };
  }

  deleteConfirmedTasks(note: Note, krId: string, scope: KrDeleteScope): boolean {
    const current = this._currentReview(note);
    if (
      !this.canManage ||
      !note.projectId ||
      !current ||
      current.progressSections.has(krId) ||
      JSON.stringify(this.deleteScope(note.projectId, note.id, krId)) !==
        JSON.stringify(scope)
    ) {
      return false;
    }
    if (!scope.roots.length) return true;
    this._tasks.removeMultipleTasks([...scope.roots]);
    return scope.tasks.every(({ id }) => !this._taskEntities()[id]);
  }

  private _eligibleTask(note: Note, taskId: string): Task | undefined {
    const task = this._taskEntities()[taskId];
    return this.canManage &&
      task?.id === taskId &&
      task.projectId === note.projectId &&
      !task.parentId
      ? task
      : undefined;
  }

  private _matches(task: Task | undefined, noteId: string, krId: string): boolean {
    const ref: TaskOkrRef | null | undefined = task?.okrRef;
    return ref?.noteId === noteId && ref.krId === krId;
  }

  /** The goal's review as the store holds it now, or `undefined` once it is gone or broken. */
  private _currentReview(note: Note): ProjectReview | undefined {
    const current = this.reviewNotes(note.projectId ?? '').find(
      ({ id }) => id === note.id,
    );
    if (!current) return undefined;
    try {
      return parseReview(current.content, { allowDraft: true });
    } catch {
      return undefined;
    }
  }
}
