import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';
import { ProjectOkrAddTaskTargetService } from './project-okr-add-task-target.service';

/**
 * The last row of a key-result group. It opens the regular add-task bar, the
 * one the header's + opens, and each task added there starts in this project,
 * linked to this key result. Linking writes only the task's own `okrRef`, so it
 * works on every platform, like dragging a task between key results.
 */
@Component({
  selector: 'project-okr-add-task',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIcon, TranslatePipe],
  template: `
    <button
      type="button"
      (click)="open()"
    >
      <mat-icon aria-hidden="true">add</mat-icon>
      <span>{{ T.F.NOTE.OKR.ADD_TASK_TO_KR | translate }}</span>
    </button>
  `,
  styles: `
    button {
      display: flex;
      align-items: center;
      gap: var(--s);
      width: calc(100% - var(--s));
      margin: var(--s-half) var(--s-half) var(--s);
      padding: var(--s-half) var(--s);
      border: 1px dashed var(--divider-color);
      border-radius: var(--card-border-radius);
      background: none;
      color: var(--text-color-muted);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }

    button:hover {
      border-color: var(--text-color-muted);
      color: var(--text-color);
    }

    button:focus-visible {
      outline: var(--focus-ring-width) solid var(--focus-ring-color);
      outline-offset: var(--focus-ring-offset);
    }

    mat-icon {
      flex-shrink: 0;
    }
  `,
})
export class ProjectOkrAddTaskComponent {
  private readonly _target = inject(ProjectOkrAddTaskTargetService);

  readonly projectId = input.required<string>();
  readonly noteId = input.required<string>();
  readonly keyResultId = input.required<string>();
  readonly T = T;

  open(): void {
    this._target.open({
      projectId: this.projectId(),
      noteId: this.noteId(),
      krId: this.keyResultId(),
    });
  }
}
