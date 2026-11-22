import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  inject,
  input,
} from '@angular/core';
import { Store } from '@ngrx/store';
import { SnackService } from '../../core/snack/snack.service';
import { TaskTitleComponent } from '../../ui/task-title/task-title.component';
import { selectAllNotes } from '../note/store/note.reducer';
import {
  definitionFromDraft,
  draftFromDefinition,
  okrErrorMessage,
} from './project-okr-draft.util';
import { ProjectOkrEditorService } from './project-okr-editor.service';
import { findProjectReviewNote, type ProjectOkrKeyResult } from './project-okr-view.util';
import { ProjectOkrService } from './project-okr.service';

/**
 * A key result's title in its group header, renamed in place like a task
 * title. A rename is a definition change: one conditional note save that
 * pauses automatic maintenance, as in the panel. Plain text where note edits
 * are not allowed, so a click there still folds the group.
 */
@Component({
  selector: 'project-okr-group-title',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TaskTitleComponent],
  template: `
    @if (canManage) {
      <task-title
        [value]="keyResult().definition.title"
        [resetToLastExternalValueTrigger]="keyResult().definition.title"
        (valueEdited)="rename($event.newVal, $event.wasChanged)"
      ></task-title>
    } @else {
      <span class="text">{{ keyResult().definition.title }}</span>
    }
  `,
  styles: `
    /* The header's empty title slot also grows; take nearly all free space and
       keep a readable width, so the result summary truncates before the title. */
    :host {
      display: block;
      flex: 100 1 0;
      min-width: min(10rem, 45%);
      font-size: var(--font-size-sm);
      font-weight: var(--font-weight-semibold);
      letter-spacing: var(--letter-spacing-wide);
      color: var(--text-color-muted);
    }

    .text {
      display: block;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
})
export class ProjectOkrGroupTitleComponent {
  private readonly _editor = inject(ProjectOkrEditorService);
  private readonly _snackService = inject(SnackService);
  private readonly _notes = inject(Store).selectSignal(selectAllNotes);
  readonly canManage = inject(ProjectOkrService).canManage;

  readonly keyResult = input.required<ProjectOkrKeyResult>();
  readonly projectId = input.required<string>();

  @HostListener('click', ['$event'])
  onClick(event: MouseEvent): void {
    // Editing the title must not fold the group (see collapsible's header).
    if (this.canManage) event.preventDefault();
  }

  async rename(newTitle: string, wasChanged: boolean): Promise<void> {
    const note = findProjectReviewNote(this._notes(), this.projectId());
    const kr = this.keyResult();
    const definition = definitionFromDraft({
      ...draftFromDefinition(kr.definition),
      title: newTitle,
    });
    if (!wasChanged || !note || !definition) return;
    const reason = await this._editor.saveKeyResult(note, kr.krId, definition);
    if (reason) this._snackService.open({ type: 'ERROR', msg: okrErrorMessage(reason) });
  }
}
