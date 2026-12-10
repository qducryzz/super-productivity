import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';
import { ProjectOkrAddTaskTargetService } from './project-okr-add-task-target.service';

/**
 * Adds a task to a key result. It opens the regular add-task bar, the one the
 * header's + opens, and each task added there starts in this project, linked to
 * this key result. Linking writes only the task's own `okrRef`, so it works on
 * every platform, like dragging a task between key results.
 *
 * It is the + in the key result's heading, the only add-task entry there: a
 * row of its own under each key result read as content.
 */
@Component({
  selector: 'project-okr-add-task',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIcon, MatTooltip, TranslatePipe],
  template: `
    <button
      type="button"
      class="icon-btn"
      [matTooltip]="T.F.NOTE.OKR.ADD_TASK_TO_KR | translate"
      [attr.aria-label]="T.F.NOTE.OKR.ADD_TASK_TO_KR | translate"
      (click)="open($event)"
    >
      <mat-icon aria-hidden="true">add</mat-icon>
    </button>
  `,
  styles: `
    :host {
      display: inline-flex;
    }

    button {
      display: flex;
      align-items: center;
      border: 0;
      background: none;
      color: var(--text-color-muted);
      font: inherit;
      cursor: pointer;
      border-radius: var(--card-border-radius);
    }

    button:hover {
      background: var(--state-hover);
      color: var(--text-color);
    }

    button:focus-visible {
      outline: var(--focus-ring-width) solid var(--focus-ring-color);
      outline-offset: var(--focus-ring-offset);
    }

    .icon-btn {
      padding: var(--s-quarter);
    }

    mat-icon {
      flex-shrink: 0;
      font-size: 20px;
      width: 20px;
      height: 20px;
      line-height: 20px;
    }
  `,
})
export class ProjectOkrAddTaskComponent {
  private readonly _target = inject(ProjectOkrAddTaskTargetService);

  readonly projectId = input.required<string>();
  readonly noteId = input.required<string>();
  readonly keyResultId = input.required<string>();
  readonly T = T;

  open(event: Event): void {
    // In the heading, a click would also toggle the group; marking it handled
    // stops that, as the result summary's buttons do.
    event.preventDefault();
    this._target.open({
      projectId: this.projectId(),
      noteId: this.noteId(),
      krId: this.keyResultId(),
    });
  }
}
