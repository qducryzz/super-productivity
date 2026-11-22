import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChildren,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { Store } from '@ngrx/store';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import {
  parseReview,
  readReviewRemarks,
} from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import type { ProjectOkrMaintenanceResult } from '../../../../electron/shared-with-frontend/project-okr-maintenance.model';
import { T } from '../../t.const';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { TaskTitleComponent } from '../../ui/task-title/task-title.component';
import { selectAllNotes } from '../note/store/note.reducer';
import { ProjectService } from '../project/project.service';
import { selectTaskEntities } from '../tasks/store/task.selectors';
import { Task } from '../tasks/task.model';
import { openProjectOkrDialog } from './open-project-okr-dialog';
import {
  definitionFromDraft,
  draftFromDefinition,
  type KrDraft,
  type KrDraftField,
  missingDraftFields,
  newKeyResultId,
  okrErrorMessage,
} from './project-okr-draft.util';
import { ProjectOkrEditorService } from './project-okr-editor.service';
import { ProjectOkrPanelService } from './project-okr-panel.service';
import { ProjectOkrResultSummaryComponent } from './project-okr-result-summary.component';
import {
  findProjectReviewNote,
  isKeyResultMet,
  keyResultTrackPosition,
  toProjectOkrView,
} from './project-okr-view.util';
import { ProjectOkrService } from './project-okr.service';

type Editing = 'definition' | 'result' | 'remarks' | null;

/**
 * The goals-and-results detail panel, in the right panel like task details:
 * the goal, one key result, or a new key result's draft. Each row edits and
 * saves on its own through `ProjectOkrEditorService`; confirmations reuse the
 * dialog's. Read-only where note edits are not allowed (`canManage`).
 */
@Component({
  selector: 'project-okr-panel',
  templateUrl: './project-okr-panel.component.html',
  styleUrl: './project-okr-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    MatButton,
    MatIcon,
    MatIconButton,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    MatTooltip,
    ProjectOkrResultSummaryComponent,
    TaskTitleComponent,
    TranslatePipe,
  ],
})
export class ProjectOkrPanelComponent {
  private readonly _panel = inject(ProjectOkrPanelService);
  private readonly _okr = inject(ProjectOkrService);
  private readonly _editor = inject(ProjectOkrEditorService);
  private readonly _matDialog = inject(MatDialog);
  private readonly _projectService = inject(ProjectService);
  private readonly _store = inject(Store);
  private readonly _notes = this._store.selectSignal(selectAllNotes);
  private readonly _taskEntities = this._store.selectSignal(selectTaskEntities);

  readonly T = T;
  readonly labels = T.F.NOTE.OKR;
  readonly canManage = this._okr.canManage;
  readonly target = this._panel.target;

  readonly note = computed(() => {
    const target = this.target();
    return target ? findProjectReviewNote(this._notes(), target.projectId) : undefined;
  });
  readonly view = computed(() => {
    const note = this.note();
    return note ? toProjectOkrView(note) : undefined;
  });
  readonly keyResult = computed(() => {
    const target = this.target();
    return target?.kind === 'keyResult'
      ? this.view()?.keyResults.find(({ krId }) => krId === target.krId)
      : undefined;
  });
  readonly isMet = computed(() => {
    const kr = this.keyResult();
    return !!kr && isKeyResultMet(kr);
  });
  /** Baseline (0) to target (1), from the result's own numbers only. */
  readonly position = computed(() => {
    const kr = this.keyResult();
    return kr ? keyResultTrackPosition(kr) : null;
  });
  /** The header's result: the value with its unit, or a translation key. */
  readonly resultText = computed(() => {
    const kr = this.keyResult();
    if (!kr || kr.progress.verifiedAt === null) return this.labels.UNVERIFIED;
    if (kr.definition.type === 'number')
      return `${kr.progress.value} ${kr.definition.unit}`;
    return kr.progress.status === 'met' ? this.labels.MET : this.labels.NOT_MET;
  });
  readonly metCount = computed(
    () => this.view()?.keyResults.filter((kr) => isKeyResultMet(kr)).length ?? 0,
  );
  readonly remarks = computed(() => {
    const note = this.note();
    const view = this.view();
    if (!note || !view) return '';
    try {
      return readReviewRemarks(
        note.content,
        parseReview(note.content, { allowDraft: true }),
      );
    } catch {
      return '';
    }
  });
  readonly linkedTasks = computed<Task[]>(() => {
    const note = this.note();
    const kr = this.keyResult();
    if (!note || !kr) return [];
    return Object.values(this._taskEntities()).filter(
      (task): task is Task =>
        !!task &&
        !task.parentId &&
        task.projectId === note.projectId &&
        task.okrRef?.noteId === note.id &&
        task.okrRef.krId === kr.krId,
    );
  });

  readonly editing = signal<Editing>(null);
  readonly busy = signal(false);
  readonly feedback = signal<string | undefined>(undefined);
  readonly maintenance = signal<ProjectOkrMaintenanceResult | undefined>(undefined);
  readonly isPaused = computed(() => this.maintenance()?.status === 'paused');
  readonly maintenanceLabel = computed(() => {
    const status = this.maintenance()?.status;
    return status === 'ready'
      ? this.labels.MAINTENANCE_READY
      : status === 'paused'
        ? this.labels.MAINTENANCE_PAUSED
        : this.labels.MAINTENANCE_OFF;
  });
  /** The definition form, and a new key result's whole draft. */
  readonly draft = signal<KrDraft | null>(null);
  readonly missing = computed(() => {
    const draft = this.draft();
    return draft ? missingDraftFields(draft) : [];
  });

  resultValue: number | null = null;
  resultStatus: 'met' | 'not_met' = 'met';
  evidenceLabel = '';
  evidenceRef = '';
  explanation = '';
  remarksDraft = '';
  newTaskTitle = '';
  // The note as it was when the open form started; saves compare against it.
  private _baseline = this.note();
  // Form fields carry `#field` and their `name`; the one to focus once rendered.
  private readonly _fields = viewChildren('field', { read: ElementRef });
  private _focusName: string | null = null;

  constructor() {
    effect(() => {
      const name = this._focusName;
      const field = this._fields().find(
        (ref) => (ref.nativeElement as HTMLElement).getAttribute('name') === name,
      );
      if (!field) return;
      (field.nativeElement as HTMLElement).focus();
      this._focusName = null;
    });
    // A new target starts clean, or opens the form it asks for.
    effect(() => {
      const target = this.target();
      untracked(() => {
        this.feedback.set(undefined);
        this.editing.set(null);
        this.draft.set(null);
        if (target?.kind === 'draft') {
          this.draft.set({ ...target.draft });
          this._focusName = missingDraftFields(target.draft)[0] ?? 'title';
          this.editing.set('definition');
        } else if (target?.kind === 'keyResult' && target.edit === 'definition') {
          this.editDefinition();
        } else if (target?.kind === 'keyResult' && target.edit === 'result') {
          this.editResult();
        }
      });
    });
    // Maintenance state for the open review, as the dialog reads it.
    effect((onCleanup) => {
      const note = this.note();
      if (!note?.projectId || !this.canManage) return;
      let cancelled = false;
      onCleanup(() => {
        cancelled = true;
      });
      this._okr
        .maintenance({ action: 'inspect', projectId: note.projectId, noteId: note.id })
        .then((state) => {
          if (!cancelled) this.maintenance.set(state);
        });
    });
  }

  // ---- titles ----

  async renameGoal(newTitle: string, wasChanged: boolean): Promise<void> {
    const note = this.note();
    if (!wasChanged || !note || !newTitle.trim()) return;
    await this._run(() => this._editor.renameGoal(note, newTitle));
  }

  async renameKeyResult(newTitle: string, wasChanged: boolean): Promise<void> {
    const draft = this.draft();
    if (this.target()?.kind === 'draft' && draft) {
      this.draft.set({ ...draft, title: newTitle });
      return;
    }
    const note = this.note();
    const kr = this.keyResult();
    if (!wasChanged || !note || !kr || !newTitle.trim()) return;
    const definition = definitionFromDraft({
      ...draftFromDefinition(kr.definition),
      title: newTitle,
    });
    if (!definition) return;
    await this._run(() => this._editor.saveKeyResult(note, kr.krId, definition));
  }

  // ---- definition ----

  /** Opens the definition form, focused on the row that was clicked. */
  editDefinition(field: KrDraftField | 'type' = 'type'): void {
    const kr = this.keyResult();
    if (!this.canManage || !kr) return;
    this._start('definition', field === 'target' ? 'baseline' : field);
    this.draft.set(draftFromDefinition(kr.definition));
  }

  patchDraft(patch: Partial<KrDraft>): void {
    const draft = this.draft();
    if (draft) this.draft.set({ ...draft, ...patch });
  }

  async saveDefinition(): Promise<void> {
    const draft = this.draft();
    const target = this.target();
    const definition = draft && definitionFromDraft(draft);
    if (!definition || !target) {
      this.feedback.set(this.labels.INVALID_FIELDS);
      return;
    }
    if (target.kind === 'draft') {
      const note = this.note();
      if (!note) return;
      const krId = newKeyResultId();
      if (await this._run(() => this._editor.saveKeyResult(note, krId, definition))) {
        this._panel.show({ kind: 'keyResult', projectId: target.projectId, krId });
      }
      return;
    }
    const kr = this.keyResult();
    const baseline = this._baseline;
    if (!kr || !baseline) return;
    if (
      await this._run(() => this._editor.saveKeyResult(baseline, kr.krId, definition))
    ) {
      this.editing.set(null);
      this.draft.set(null);
    }
  }

  // ---- result ----

  editResult(): void {
    const kr = this.keyResult();
    if (!this.canManage || !kr) return;
    this._start('result', 'value');
    this.resultValue = kr.progress.value ?? null;
    this.resultStatus = kr.progress.status === 'not_met' ? 'not_met' : 'met';
    this.evidenceLabel = '';
    this.evidenceRef = '';
    this.explanation = '';
  }

  async saveResult(): Promise<void> {
    const kr = this.keyResult();
    const baseline = this._baseline;
    if (!kr || !baseline) return;
    const isNumber = kr.definition.type === 'number';
    if (
      (isNumber && (this.resultValue === null || !Number.isFinite(this.resultValue))) ||
      !this.evidenceLabel.trim() ||
      !this.evidenceRef.trim() ||
      !this.explanation.trim()
    ) {
      this.feedback.set(this.labels.INVALID_FIELDS);
      return;
    }
    const saved = await this._run(() =>
      this._editor.recordResult(baseline, kr.krId, {
        krId: kr.krId,
        observation: isNumber
          ? { value: this.resultValue! }
          : { status: this.resultStatus },
        verifiedAt: new Date().toISOString(),
        evidence: [{ label: this.evidenceLabel.trim(), ref: this.evidenceRef.trim() }],
        explanation: this.explanation.trim(),
      }),
    );
    if (saved) this.editing.set(null);
  }

  async resetResult(): Promise<void> {
    const kr = this.keyResult();
    const note = this.note();
    if (!kr || !note) return;
    if (!(await this._confirm(this.labels.CONFIRM_RESET, this.labels.RESET))) return;
    await this._run(() => this._editor.recordResult(note, kr.krId, null));
  }

  // ---- removal ----

  async removeKeyResult(): Promise<void> {
    const kr = this.keyResult();
    const note = this.note();
    const target = this.target();
    if (!kr || !note || !target) return;
    if (!(await this._confirm(this.labels.CONFIRM_DELETE_KR, this.labels.DELETE_KR)))
      return;
    if (!(await this._run(() => this._editor.removeKeyResult(note, kr.krId)))) return;
    this._panel.show({ kind: 'goal', projectId: target.projectId });
    const current = this.note();
    if (!current) return;
    // Tasks are kept unless the user confirms the listed ones, as in the dialog.
    const scope = this._okr.deleteScope(target.projectId, current.id, kr.krId);
    if (!scope.roots.length) return;
    const confirmed = await this._confirm(
      this.labels.CONFIRM_TASK_DELETE,
      this.T.G.DELETE,
      scope.tasks.map((task) => (task.parentId ? `— ${task.title}` : task.title)),
    );
    if (!confirmed || !this._okr.deleteConfirmedTasks(current, kr.krId, scope)) {
      this.feedback.set(
        confirmed
          ? this.labels.TASK_DELETE_CHANGED
          : this.labels.KR_DELETED_TASKS_RETAINED,
      );
    }
  }

  // ---- goal ----

  editRemarks(): void {
    if (!this.canManage || !this.note()) return;
    this._start('remarks', 'remarks');
    this.remarksDraft = this.remarks();
  }

  async saveRemarks(): Promise<void> {
    const baseline = this._baseline;
    if (!baseline) return;
    if (await this._run(() => this._editor.saveRemarks(baseline, this.remarksDraft))) {
      this.editing.set(null);
    }
  }

  openDialog(): void {
    const projectId = this.target()?.projectId;
    const project = this._projectService.list().find(({ id }) => id === projectId);
    if (project) void openProjectOkrDialog(this._matDialog, project);
  }

  openKeyResult(krId: string): void {
    const projectId = this.target()?.projectId;
    if (projectId) this._panel.show({ kind: 'keyResult', projectId, krId });
  }

  // ---- linked tasks ----

  openTask(task: Task): void {
    this._okr.openTask(task.id);
  }

  toggleDone(task: Task): void {
    const note = this.note();
    const kr = this.keyResult();
    if (!note || !kr || !this._okr.toggleTaskDone(note, kr.krId, task.id)) {
      this.feedback.set(this.labels.TASK_CHANGED);
    }
  }

  unlink(task: Task): void {
    const note = this.note();
    const kr = this.keyResult();
    if (!note || !kr || !this._okr.unlinkTask(note, kr.krId, task.id)) {
      this.feedback.set(this.labels.TASK_CHANGED);
    }
  }

  addTask(): void {
    const kr = this.keyResult();
    const projectId = this.target()?.projectId;
    if (!kr || !projectId || !this.newTaskTitle.trim()) return;
    if (this._okr.addTaskToKeyResult(projectId, kr.krId, this.newTaskTitle)) {
      this.newTaskTitle = '';
      this.feedback.set(undefined);
    } else {
      this.feedback.set(this.labels.TASK_PROJECT_REQUIRED);
    }
  }

  // ---- shared ----

  cancel(): void {
    if (this.target()?.kind === 'draft') {
      this._panel.close();
      return;
    }
    this.editing.set(null);
    this.draft.set(null);
    this.feedback.set(undefined);
  }

  private _start(editing: Exclude<Editing, null>, focusName: string): void {
    this._baseline = this.note();
    this._focusName = focusName;
    this.feedback.set(undefined);
    this.editing.set(editing);
  }

  /** Runs one write; on refusal keeps the form open and shows why. */
  private async _run(write: () => Promise<string | undefined>): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    this.feedback.set(undefined);
    try {
      const reason = await write();
      const note = this.note();
      if (note?.projectId && this.canManage) {
        this.maintenance.set(
          await this._okr.maintenance({
            action: 'inspect',
            projectId: note.projectId,
            noteId: note.id,
          }),
        );
      }
      if (reason) {
        this.feedback.set(okrErrorMessage(reason));
        return false;
      }
      return true;
    } finally {
      this.busy.set(false);
    }
  }

  private _confirm(
    message: string,
    okTxt: string,
    details?: readonly string[],
  ): Promise<boolean> {
    return firstValueFrom(
      this._matDialog
        .open(DialogConfirmComponent, { data: { message, okTxt, details } })
        .afterClosed(),
    ).then((result) => result === true);
  }
}
