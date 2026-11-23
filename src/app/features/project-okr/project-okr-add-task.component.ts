import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { SnackService } from '../../core/snack/snack.service';
import { T } from '../../t.const';
import { ProjectOkrService } from './project-okr.service';

/**
 * The last row of a key-result group: type a title and press Enter (or the
 * arrow) to create a top-level task linked to that key result. The whole row
 * is the target, as it looks like a button: a click anywhere on it, the plus
 * included, puts the caret in the field. Same path, short syntax and project
 * check as "Create linked task" in the dialog.
 */
@Component({
  selector: 'project-okr-add-task',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIcon, MatIconButton, TranslatePipe],
  template: `
    <!-- Writes need the designated desktop, like the dialog's "Create linked task". -->
    @if (canManage) {
      <form
        (submit)="add($event)"
        (click)="focusField($event)"
      >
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
        @if (title().trim()) {
          <button
            mat-icon-button
            type="submit"
            class="submit-btn"
            [attr.aria-label]="T.G.ADD | translate"
          >
            <mat-icon>send</mat-icon>
          </button>
        }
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
      cursor: text;
    }

    form:hover {
      border-color: var(--text-color-muted);
    }

    form:focus-within {
      border-color: var(--c-primary);
      color: var(--c-primary);
    }

    mat-icon {
      flex-shrink: 0;
    }

    .submit-btn {
      flex-shrink: 0;
      margin: calc(-1 * var(--s-half)) calc(-1 * var(--s-half)) calc(-1 * var(--s-half)) 0;
      color: var(--c-primary);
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
  private readonly _field = viewChild<ElementRef<HTMLInputElement>>('titleInput');
  readonly T = T;

  focusField(event: MouseEvent): void {
    if ((event.target as HTMLElement).closest('button')) return;
    this._field()?.nativeElement.focus();
  }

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
