import { inject, Injectable } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Store } from '@ngrx/store';
import { firstValueFrom } from 'rxjs';
import { T } from '../../t.const';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { selectAllNotes } from '../note/store/note.reducer';
import { okrErrorMessage } from './project-okr-draft.util';
import { ProjectOkrEditorService } from './project-okr-editor.service';
import { findProjectReviewNote } from './project-okr-view.util';
import { ProjectOkrService } from './project-okr.service';

/**
 * The key-result actions offered both in the detail panel's menu and in a
 * key-result header's menu (and the header drag that reorders them): one
 * place for their confirmations, so every entry point behaves the same. Each
 * resolves to whether it was done and, when something needs saying, a
 * message for the user (a translation key).
 */
@Injectable({ providedIn: 'root' })
export class ProjectOkrActionsService {
  private readonly _okr = inject(ProjectOkrService);
  private readonly _editor = inject(ProjectOkrEditorService);
  private readonly _matDialog = inject(MatDialog);
  private readonly _notes = inject(Store).selectSignal(selectAllNotes);

  /** Resets a verified result to unverified after a confirmation. */
  async resetResult(
    projectId: string,
    krId: string,
  ): Promise<{ done: boolean; message?: string }> {
    const note = findProjectReviewNote(this._notes(), projectId);
    if (!note) return { done: false };
    if (!(await this._confirm(T.F.NOTE.OKR.CONFIRM_RESET, T.F.NOTE.OKR.RESET))) {
      return { done: false };
    }
    const reason = await this._editor.recordResult(note, krId, null);
    return reason ? { done: false, message: okrErrorMessage(reason) } : { done: true };
  }

  /**
   * Removes a key result after a confirmation. Its tasks are kept unless the
   * user confirms the listed ones in a second step, as the dialog did.
   */
  async removeKeyResult(
    projectId: string,
    krId: string,
    /** Runs once the key result is gone, before the optional task review. */
    afterRemoved?: () => void,
  ): Promise<{ done: boolean; message?: string }> {
    const note = findProjectReviewNote(this._notes(), projectId);
    if (!note) return { done: false };
    if (!(await this._confirm(T.F.NOTE.OKR.CONFIRM_DELETE_KR, T.F.NOTE.OKR.DELETE_KR))) {
      return { done: false };
    }
    const reason = await this._editor.removeKeyResult(note, krId);
    if (reason) return { done: false, message: okrErrorMessage(reason) };
    afterRemoved?.();
    const current = findProjectReviewNote(this._notes(), projectId);
    if (!current) return { done: true };
    const scope = this._okr.deleteScope(projectId, current.id, krId);
    if (!scope.roots.length) return { done: true };
    const confirmed = await this._confirm(
      T.F.NOTE.OKR.CONFIRM_TASK_DELETE,
      T.G.DELETE,
      scope.tasks.map((task) => (task.parentId ? `— ${task.title}` : task.title)),
    );
    if (confirmed && this._okr.deleteConfirmedTasks(current, krId, scope)) {
      return { done: true };
    }
    return {
      done: true,
      message: confirmed
        ? T.F.NOTE.OKR.TASK_DELETE_CHANGED
        : T.F.NOTE.OKR.KR_DELETED_TASKS_RETAINED,
    };
  }

  /** Saves a new key-result order, as dragged in the key-result view. */
  async reorderKeyResults(
    projectId: string,
    krIds: readonly string[],
  ): Promise<{ done: boolean; message?: string }> {
    const note = findProjectReviewNote(this._notes(), projectId);
    if (!note) return { done: false };
    const reason = await this._editor.reorderKeyResults(note, krIds);
    return reason ? { done: false, message: okrErrorMessage(reason) } : { done: true };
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
