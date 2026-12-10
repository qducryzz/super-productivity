import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { SnackService } from '../../core/snack/snack.service';
import { T } from '../../t.const';
import { okrErrorMessage } from './project-okr-draft.util';
import { ProjectOkrEditorService } from './project-okr-editor.service';
import { ProjectOkrPanelService } from './project-okr-panel.service';
import { ProjectOkrService } from './project-okr.service';

/**
 * The last row of the key-result view: type a goal and press Enter to add it
 * to the project, below the others. The new goal opens in the detail panel,
 * where its key results are added. Needs the designated desktop, as every note
 * edit does.
 */
@Component({
  selector: 'project-okr-add-goal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIcon, MatIconButton, TranslatePipe],
  template: `
    @if (canManage) {
      <form
        [class.has-text]="!!title()"
        (submit)="submit($event)"
      >
        <div class="row">
          <mat-icon aria-hidden="true">add</mat-icon>
          <input
            #titleInput
            type="text"
            autocomplete="off"
            [attr.aria-label]="T.F.NOTE.OKR.ADD_GOAL | translate"
            [placeholder]="T.F.NOTE.OKR.ADD_GOAL | translate"
            [value]="title()"
            [disabled]="busy()"
            (input)="title.set(titleInput.value)"
            (keydown.escape)="title.set(''); titleInput.blur()"
          />
          <button
            mat-icon-button
            type="submit"
            [disabled]="!title().trim() || busy()"
            [attr.aria-label]="T.F.NOTE.OKR.ADD_GOAL | translate"
          >
            <mat-icon>send</mat-icon>
          </button>
        </div>
        <span class="hint">{{ T.F.NOTE.OKR.ADD_GOAL_HINT | translate }}</span>
      </form>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }

    form {
      display: grid;
      gap: var(--s-half);
      margin: 0 0 var(--s);
      padding: 0 var(--s-half) 0 var(--s);
      border: 1px solid transparent;
      border-radius: var(--card-border-radius);
    }

    /* Quiet at rest, like the add-key-result line above it. */
    form:hover {
      background: var(--state-hover);
    }

    form:focus-within,
    form.has-text {
      border-color: var(--c-primary);
      background: var(--card-bg);
    }

    .row {
      display: flex;
      align-items: center;
      gap: var(--s);
      color: var(--text-color-muted);
    }

    input {
      flex: 1;
      min-width: 0;
      border: 0;
      outline: none;
      background: transparent;
      color: var(--text-color);
      font: inherit;
      font-size: var(--font-size-lg);
    }

    .hint {
      display: none;
      padding-bottom: var(--s-half);
      font-size: var(--font-size-sm);
      color: var(--text-color-muted);
    }

    form:focus-within .hint,
    form.has-text .hint {
      display: block;
    }
  `,
})
export class ProjectOkrAddGoalComponent {
  private readonly _editor = inject(ProjectOkrEditorService);
  private readonly _panel = inject(ProjectOkrPanelService);
  private readonly _snackService = inject(SnackService);
  readonly canManage = inject(ProjectOkrService).canManage;

  readonly projectId = input.required<string>();
  readonly title = signal('');
  readonly busy = signal(false);
  readonly T = T;

  async submit(event: Event): Promise<void> {
    event.preventDefault();
    const objective = this.title().trim();
    if (!objective || this.busy()) return;
    this.busy.set(true);
    try {
      const projectId = this.projectId();
      const { noteId, reason } = await this._editor.addGoal(projectId, objective);
      if (noteId) {
        this.title.set('');
        this._panel.open({ kind: 'goal', projectId, noteId });
      } else {
        this._snackService.open({ type: 'ERROR', msg: okrErrorMessage(reason) });
      }
    } finally {
      this.busy.set(false);
    }
  }
}
