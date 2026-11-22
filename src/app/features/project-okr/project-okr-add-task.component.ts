import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { SnackService } from '../../core/snack/snack.service';
import { T } from '../../t.const';
import { ProjectOkrService } from './project-okr.service';

/**
 * The last row of a key-result group: type a title and press Enter to create a
 * top-level task linked to that key result. Same path, short syntax and
 * project check as "Create linked task" in the dialog.
 */
@Component({
  selector: 'project-okr-add-task',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIcon, TranslatePipe],
  template: `
    <!-- Writes need the designated desktop, like the dialog's "Create linked task". -->
    @if (canManage) {
      <form (submit)="add($event)">
        <mat-icon aria-hidden="true">add</mat-icon>
        <input
          #titleInput
          type="text"
          autocomplete="off"
          [attr.aria-label]="T.F.NOTE.OKR.ADD_TASK_TO_KR | translate"
          [placeholder]="T.F.NOTE.OKR.ADD_TASK_TO_KR | translate"
          [value]="title()"
          (input)="title.set(titleInput.value)"
          (keydown.escape)="title.set(''); titleInput.blur()"
        />
      </form>
    }
  `,
  styles: `
    form {
      display: flex;
      align-items: center;
      gap: var(--s);
      margin: var(--s-half) var(--s-half) var(--s);
      padding: var(--s-half) var(--s);
      border: 1px dashed var(--divider-color);
      border-radius: var(--card-border-radius);
      color: var(--text-color-muted);
    }

    form:focus-within {
      border-color: var(--c-primary);
      color: var(--c-primary);
    }

    mat-icon {
      flex-shrink: 0;
    }

    input {
      flex: 1;
      min-width: 0;
      border: 0;
      outline: none;
      background: transparent;
      color: var(--text-color);
      font: inherit;
    }
  `,
})
export class ProjectOkrAddTaskComponent {
  private readonly _okr = inject(ProjectOkrService);
  private readonly _snackService = inject(SnackService);

  readonly canManage = this._okr.canManage;
  readonly projectId = input.required<string>();
  readonly keyResultId = input.required<string>();
  readonly title = signal('');
  readonly T = T;

  add(event: Event): void {
    event.preventDefault();
    const title = this.title().trim();
    if (!title) return;
    if (this._okr.addTaskToKeyResult(this.projectId(), this.keyResultId(), title)) {
      this.title.set('');
    } else {
      this._snackService.open({ type: 'ERROR', msg: T.F.NOTE.OKR.TASK_PROJECT_REQUIRED });
    }
  }
}
