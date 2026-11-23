import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogActions,
  MatDialogContent,
  MatDialogRef,
  MatDialogTitle,
} from '@angular/material/dialog';
import { MatButton } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import {
  parseReview,
  readReviewRemarks,
} from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import type { ProjectOkrMaintenanceResult } from '../../../../electron/shared-with-frontend/project-okr-maintenance.model';
import { T } from '../../t.const';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { DialogViewArchivedTaskComponent } from '../tasks/dialog-view-archived-task/dialog-view-archived-task.component';
import { SelectTaskMinimalComponent } from '../tasks/select-task/select-task-minimal/select-task-minimal.component';
import { Task } from '../tasks/task.model';
import { ProjectOkrService } from './project-okr.service';
import { ProjectOkrPanelService } from './project-okr-panel.service';
import { ProjectOkrEditorService } from './project-okr-editor.service';
import { okrErrorMessage } from './project-okr-draft.util';
import { findProjectReviewNotes } from './project-okr-view.util';
import { TaskViewCustomizerService } from '../task-view-customizer/task-view-customizer.service';

/**
 * Adding a goal, and per goal: automatic maintenance, task links and link
 * history. A project can have several goals (one review note each); the
 * dialog shows one at a time and lets the user switch. Editing a goal and its
 * key results happens in the detail panel (`ProjectOkrPanelComponent`); this
 * dialog only opens it.
 */
type EditMode = 'create' | null;

@Component({
  selector: 'project-okr-dialog',
  templateUrl: './project-okr-dialog.component.html',
  styleUrl: './project-okr-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    MatButton,
    MatDialogActions,
    MatDialogContent,
    MatDialogTitle,
    SelectTaskMinimalComponent,
    TranslatePipe,
  ],
})
export class ProjectOkrDialogComponent {
  private readonly _dialog = inject(MatDialog);
  private readonly _ref = inject(MatDialogRef<ProjectOkrDialogComponent>);
  private readonly _reviews = inject(ProjectOkrService);
  private readonly _panel = inject(ProjectOkrPanelService);
  private readonly _editor = inject(ProjectOkrEditorService);
  private readonly _customizer = inject(TaskViewCustomizerService);

  readonly data = inject<{ projectId: string; title: string; noteId?: string }>(
    MAT_DIALOG_DATA,
  );
  readonly T = T;
  readonly labels = T.F.NOTE.OKR;
  readonly isDesktop = this._reviews.isDesktop;
  readonly canManage = this._reviews.canManage;
  /** The project's goals, oldest first, as in the task list. */
  readonly notes = computed(() =>
    findProjectReviewNotes(
      this._reviews.reviewNotes(this.data.projectId),
      this.data.projectId,
    ),
  );
  readonly selectedNoteId = signal<string | undefined>(this.data.noteId);
  /** The goal shown: the chosen one while it exists, else the first. */
  readonly note = computed(() => {
    const notes = this.notes();
    return notes.find(({ id }) => id === this.selectedNoteId()) ?? notes[0];
  });
  /** Each goal's title for the switcher; a broken note shows as invalid. */
  readonly goals = computed(() =>
    this.notes().map((note) => {
      try {
        return {
          id: note.id,
          objective: parseReview(note.content, { allowDraft: true }).objective,
        };
      } catch {
        return { id: note.id, objective: undefined };
      }
    }),
  );
  readonly review = computed(() => {
    const content = this.note()?.content;
    if (!content) return undefined;
    try {
      return parseReview(content, { allowDraft: true });
    } catch {
      return undefined;
    }
  });
  readonly parsedRemarks = computed(() => {
    const note = this.note();
    const review = this.review();
    return note && review ? readReviewRemarks(note.content, review) : '';
  });
  readonly rows = computed(() => {
    const review = this.review();
    const note = this.note();
    if (!review || !note) return [];
    const tasks = this._reviews.projectTasks(this.data.projectId);
    const available = tasks.filter(
      (task) =>
        task.okrRef?.noteId !== note.id || !review.progressSections.has(task.okrRef.krId),
    );
    return review.keyResults.map((kr) => ({
      ...kr,
      tasks: tasks
        .filter((task) => task.okrRef?.noteId === note.id && task.okrRef.krId === kr.krId)
        .map((task) => ({ task, children: this._reviews.subtasksOf(task) })),
      archived:
        this.history()?.archived.filter((task) => task.okrRef?.krId === kr.krId) ?? [],
      deleted:
        this.history()?.deleted.filter(
          (task) =>
            task.okrRef?.krId === kr.krId && !this.dismissedDeleted().includes(task.id),
        ) ?? [],
      available,
    }));
  });
  readonly invalidLinks = computed(() => {
    const note = this.note();
    const review = this.review();
    return note && review ? this._reviews.invalidLinks(note, review) : [];
  });
  readonly history = signal<{ archived: Task[]; deleted: Task[] } | undefined>(undefined);
  readonly dismissedDeleted = signal<string[]>([]);
  readonly editMode = signal<EditMode>(null);
  readonly addingTaskTo = signal<string | undefined>(undefined);
  readonly maintenance = signal<ProjectOkrMaintenanceResult | undefined>(undefined);
  readonly busy = signal(false);
  readonly feedback = signal<string | undefined>(undefined);

  objectiveDraft = '';
  taskTitle = '';

  constructor() {
    effect((onCleanup) => {
      const note = this.note();
      if (!note || !this.canManage) return;
      // Each read corresponds to this note revision. Ignore a delayed reply
      // once the store has projected a more recent note.
      let cancelled = false;
      onCleanup(() => {
        cancelled = true;
      });
      this._reviews
        .maintenance({
          action: 'inspect',
          projectId: this.data.projectId,
          noteId: note.id,
        })
        .then((state) => {
          if (!cancelled) this.maintenance.set(state);
        });
    });
  }

  selectGoal(noteId: string): void {
    if (this.note()?.id === noteId) return;
    this.selectedNoteId.set(noteId);
    this.history.set(undefined);
    this.dismissedDeleted.set([]);
    this.addingTaskTo.set(undefined);
    this.maintenance.set(undefined);
    this.feedback.set(undefined);
  }

  startCreate(): void {
    this._start('create');
    this.objectiveDraft = '';
  }

  /**
   * Adds a goal (a new review note with its objective only), then shows the
   * key-result view and the goal's detail panel, where key results are added.
   */
  async saveCreate(): Promise<void> {
    if (!this.objectiveDraft.trim() || this.busy()) return;
    this.busy.set(true);
    this.feedback.set(undefined);
    try {
      const { noteId, reason } = await this._editor.addGoal(
        this.data.projectId,
        this.objectiveDraft,
      );
      if (!noteId) {
        this.feedback.set(okrErrorMessage(reason));
        return;
      }
      this.selectedNoteId.set(noteId);
      this.editMode.set(null);
      this._ref.disableClose = false;
    } finally {
      this.busy.set(false);
    }
    if (!this._customizer.isGroupedByKeyResult())
      this._customizer.toggleKeyResultGrouping();
    this.openInPanel(null);
  }

  /** Closes the dialog and opens the goal (`null`) or a key result in the detail panel. */
  openInPanel(krId: string | null): void {
    const projectId = this.data.projectId;
    const noteId = this.note()?.id;
    if (!noteId) return;
    this._panel.open(
      krId === null
        ? { kind: 'goal', projectId, noteId }
        : { kind: 'keyResult', projectId, noteId, krId },
    );
    this._ref.close();
  }

  async changeMaintenance(allow: boolean): Promise<void> {
    const note = this.note();
    if (!note || this.busy()) return;
    const pendingId = this.maintenance()?.pendingId;
    if (
      allow &&
      !(await this._confirm(
        pendingId ? this.labels.CONFIRM_PENDING : this.labels.CONFIRM_ALLOW,
        pendingId ? this.labels.ACCEPT_PENDING : this.labels.ALLOW,
        undefined,
        pendingId ? note.content : undefined,
      ))
    )
      return;
    this.busy.set(true);
    this.feedback.set(undefined);
    try {
      const ids = { projectId: this.data.projectId, noteId: note.id };
      const result = await this._reviews.maintenance(
        allow
          ? {
              ...ids,
              action: 'approve',
              expectedContent: note.content,
              ...(pendingId && { expectedPendingId: pendingId }),
            }
          : { ...ids, action: 'pause' },
      );
      if (result.status === 'blocked' || result.status === 'outcome_unknown') {
        this.maintenance.set(
          await this._reviews.maintenance({ action: 'inspect', ...ids }),
        );
        this._showError(result.reason);
      } else {
        this.maintenance.set(result.status === 'approved' ? { status: 'ready' } : result);
      }
    } finally {
      this.busy.set(false);
    }
  }

  chooseTask(krId: string): void {
    this.feedback.set(undefined);
    this.taskTitle = '';
    this.addingTaskTo.set(krId);
  }

  linkTask(krId: string, task: Task): void {
    const note = this.note();
    if (note && this._reviews.linkTask(note, krId, task.id))
      this.addingTaskTo.set(undefined);
    else this.feedback.set(this.labels.TASK_CHANGED);
  }

  addTask(krId: string): void {
    const note = this.note();
    if (note && this._reviews.addTask(note, krId, this.taskTitle)) {
      this.taskTitle = '';
      this.addingTaskTo.set(undefined);
    } else this.feedback.set(this.labels.TASK_PROJECT_REQUIRED);
  }

  unlinkTask(krId: string, task: Task): void {
    const note = this.note();
    if (!note || !this._reviews.unlinkTask(note, krId, task.id))
      this.feedback.set(this.labels.TASK_CHANGED);
  }

  toggleDone(krId: string, task: Task): void {
    const note = this.note();
    if (!note || !this._reviews.toggleTaskDone(note, krId, task.id))
      this.feedback.set(this.labels.TASK_CHANGED);
  }

  openTask(taskId: string): void {
    this._reviews.openTask(taskId);
    this._ref.close();
  }

  async loadHistory(event: Event): Promise<void> {
    const note = this.note();
    if (!(event.target instanceof HTMLDetailsElement) || !event.target.open || !note)
      return;
    try {
      const history = await this._reviews.linkedHistory(note);
      if (this.note()?.id === note.id) this.history.set(history);
    } catch {
      this.feedback.set(this.labels.ACTION_FAILED);
    }
  }

  openArchivedTask(task: Task): void {
    this._dialog.open(DialogViewArchivedTaskComponent, { data: { task } });
  }

  dismissDeleted(taskId: string): void {
    this.dismissedDeleted.update((ids) => [...ids, taskId]);
  }

  cancelEdit(): void {
    this._ref.disableClose = false;
    this.editMode.set(null);
    this.feedback.set(undefined);
  }

  close(): void {
    this._ref.close();
  }

  private _start(mode: EditMode): void {
    this._ref.disableClose = true;
    this.feedback.set(undefined);
    this.editMode.set(mode);
  }

  private _confirm(
    message: string,
    okTxt: string,
    details?: readonly string[],
    reviewText?: string,
  ): Promise<boolean> {
    return firstValueFrom(
      this._dialog
        .open(DialogConfirmComponent, {
          data: { message, okTxt, details, reviewText },
        })
        .afterClosed(),
    ).then((result) => result === true);
  }

  private _showError(reason?: string): void {
    switch (reason) {
      case 'note_conflict':
        this.feedback.set(this.labels.NOTE_CHANGED);
        return;
      case 'reset_required':
        this.feedback.set(this.labels.RESET_REQUIRED);
        return;
      case 'outcome_unknown':
        this.feedback.set(this.labels.PENDING_RESULT);
        return;
      case 'binding_busy':
        this.feedback.set(this.labels.MAINTENANCE_BUSY);
        return;
      default:
        this.feedback.set(this.labels.ACTION_FAILED);
    }
  }
}
