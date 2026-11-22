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
  saveManualProgress,
  saveReviewDefinition,
  saveReviewRemarks,
  type KrDefinition,
  type KrDefinitionEntry,
  type KrProgress,
  type KrUpdate,
} from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import type { ProjectOkrMaintenanceResult } from '../../../../electron/shared-with-frontend/project-okr-maintenance.model';
import { T } from '../../t.const';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { Note } from '../note/note.model';
import { DialogViewArchivedTaskComponent } from '../tasks/dialog-view-archived-task/dialog-view-archived-task.component';
import { SelectTaskMinimalComponent } from '../tasks/select-task/select-task-minimal/select-task-minimal.component';
import { Task } from '../tasks/task.model';
import { ProjectOkrService } from './project-okr.service';

interface DraftKr {
  krId: string;
  title: string;
  type: KrDefinition['type'];
  unit: string;
  baseline: number | null;
  comparison: 'gte' | 'lte';
  target: number | null;
  measurement: string;
  acceptanceCriteria: string;
}

const emptyKr = (krId: string): DraftKr => ({
  krId,
  title: '',
  type: 'number',
  unit: '',
  baseline: null,
  comparison: 'gte',
  target: null,
  measurement: '',
  acceptanceCriteria: '',
});

const readKr = ({ krId, definition }: KrDefinitionEntry): DraftKr => ({
  ...emptyKr(krId),
  ...definition,
});

const writeKr = (row: DraftKr): KrDefinitionEntry => {
  const title = row.title.trim();
  if (row.type === 'acceptance') {
    return {
      krId: row.krId,
      definition: {
        title,
        type: row.type,
        acceptanceCriteria: row.acceptanceCriteria.trim(),
      },
    };
  }
  if (row.baseline === null || row.target === null) throw new Error('Missing metric');
  return {
    krId: row.krId,
    definition: {
      title,
      type: row.type,
      unit: row.unit.trim(),
      baseline: row.baseline,
      comparison: row.comparison,
      target: row.target,
      measurement: row.measurement.trim(),
    },
  };
};

type EditMode = 'definitions' | 'remarks' | 'progress' | 'delete' | null;
type Kr = KrDefinitionEntry & { progress: KrProgress };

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
  private _baseline?: Note;

  readonly data = inject<{ projectId: string; title: string }>(MAT_DIALOG_DATA);
  readonly T = T;
  readonly labels = T.F.NOTE.OKR;
  readonly isDesktop = this._reviews.isDesktop;
  readonly canManage = this._reviews.canManage;
  readonly notes = computed(() => this._reviews.reviewNotes(this.data.projectId));
  readonly note = computed(() =>
    this.notes().length === 1 ? this.notes()[0] : undefined,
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
  readonly editingKr = signal<Kr | undefined>(undefined);
  readonly addingTaskTo = signal<string | undefined>(undefined);
  readonly maintenance = signal<ProjectOkrMaintenanceResult | undefined>(undefined);
  readonly busy = signal(false);
  readonly feedback = signal<string | undefined>(undefined);

  objectiveDraft = '';
  krDraft: DraftKr[] = [];
  remarksDraft = '';
  valueDraft: number | null = null;
  acceptanceDraft: 'met' | 'not_met' = 'met';
  evidenceLabel = '';
  evidenceRef = '';
  explanation = '';
  taskTitle = '';
  deleteTasks = false;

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

  editDefinitions(): void {
    this._start('definitions');
    this.objectiveDraft = this.review()?.objective ?? '';
    this.krDraft = this.review()?.keyResults.map(readKr) ?? [];
  }

  addKr(): void {
    const id = BigInt(`0x${crypto.randomUUID().replaceAll('-', '')}`) + 1n;
    this.krDraft = [...this.krDraft, emptyKr(`KR-${id}`)];
  }

  removeDraftKr(krId: string): void {
    this.krDraft = this.krDraft.filter((kr) => kr.krId !== krId);
  }

  async saveDefinitions(): Promise<void> {
    try {
      const candidate = saveReviewDefinition(
        this._baseline?.content ?? null,
        this.objectiveDraft.trim(),
        this.krDraft.map(writeKr),
      );
      await this._save(candidate, candidate !== this._baseline?.content);
    } catch {
      this.feedback.set(this.labels.INVALID_FIELDS);
    }
  }

  editRemarks(): void {
    this._start('remarks');
    this.remarksDraft = this.parsedRemarks();
  }

  async saveRemarks(): Promise<void> {
    const content = this._baseline?.content;
    if (content === undefined) return;
    try {
      await this._save(
        saveReviewRemarks(
          content,
          parseReview(content, { allowDraft: true }),
          this.remarksDraft,
        ),
        false,
      );
    } catch {
      this.feedback.set(this.labels.INVALID_FIELDS);
    }
  }

  editProgress(kr: Kr): void {
    this._start('progress');
    this.editingKr.set(kr);
    this.valueDraft = kr.progress.value ?? null;
    this.acceptanceDraft = kr.progress.status === 'not_met' ? 'not_met' : 'met';
    this.evidenceLabel = '';
    this.evidenceRef = '';
    this.explanation = '';
  }

  async saveProgress(reset: boolean): Promise<void> {
    const kr = this.editingKr();
    const content = this._baseline?.content;
    if (!kr || content === undefined) return;
    if (reset && !(await this._confirm(this.labels.CONFIRM_RESET, this.labels.RESET)))
      return;
    if (!reset && kr.definition.type === 'number' && this.valueDraft === null) {
      this.feedback.set(this.labels.INVALID_FIELDS);
      return;
    }
    const update: KrUpdate | null = reset
      ? null
      : {
          krId: kr.krId,
          observation:
            kr.definition.type === 'number'
              ? { value: this.valueDraft! }
              : { status: this.acceptanceDraft },
          verifiedAt: new Date().toISOString(),
          evidence: [{ label: this.evidenceLabel.trim(), ref: this.evidenceRef.trim() }],
          explanation: this.explanation.trim(),
        };
    try {
      await this._save(
        saveManualProgress(content, parseReview(content), kr.krId, update),
        true,
      );
    } catch {
      this.feedback.set(this.labels.INVALID_FIELDS);
    }
  }

  confirmDeleteKr(kr: Kr): void {
    this._start('delete');
    this.editingKr.set(kr);
    this.deleteTasks = false;
  }

  async deleteKr(): Promise<void> {
    const kr = this.editingKr();
    const baseline = this._baseline;
    if (!kr || !baseline || this.busy()) return;
    const review = parseReview(baseline.content);
    const candidate = saveReviewDefinition(
      baseline.content,
      review.objective,
      review.keyResults.filter(({ krId }) => krId !== kr.krId),
    );
    const shouldDelete = this.deleteTasks;
    if (!(await this._save(candidate, true)) || !shouldDelete) return;
    const scope = this._reviews.deleteScope(this.data.projectId, baseline.id, kr.krId);
    if (!scope.roots.length) {
      this.feedback.set(this.labels.KR_DELETED_TASKS_RETAINED);
      return;
    }
    const confirmed = await this._confirm(
      this.labels.CONFIRM_TASK_DELETE,
      this.T.G.DELETE,
      scope.tasks.map((task) => (task.parentId ? `— ${task.title}` : task.title)),
    );
    if (!confirmed || !this._reviews.deleteConfirmedTasks(baseline, kr.krId, scope)) {
      this.feedback.set(
        confirmed
          ? this.labels.TASK_DELETE_CHANGED
          : this.labels.KR_DELETED_TASKS_RETAINED,
      );
    }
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
    this._baseline = this.note();
    this.feedback.set(undefined);
    this.editMode.set(mode);
  }

  private async _save(content: string, pause: boolean): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    this.feedback.set(undefined);
    try {
      const error = await this._reviews.saveReview(
        this.data.projectId,
        this._baseline,
        content,
        pause,
      );
      const note = this.note();
      if ((pause || error) && note) {
        this.maintenance.set(
          await this._reviews.maintenance({
            action: 'inspect',
            projectId: this.data.projectId,
            noteId: note.id,
          }),
        );
      }
      if (error) {
        this._showError(error);
        return false;
      }
      this.editMode.set(null);
      this._ref.disableClose = false;
      return true;
    } finally {
      this.busy.set(false);
    }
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
