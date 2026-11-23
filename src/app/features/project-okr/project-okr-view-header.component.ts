import {
  ChangeDetectionStrategy,
  Component,
  computed,
  HostListener,
  inject,
  input,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';

import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';
import { ProjectOkrPanelService } from './project-okr-panel.service';
import { ProjectOkrService } from './project-okr.service';
import { isKeyResultMet, type ProjectOkrView } from './project-okr-view.util';

/**
 * A goal above its key-result groups in the task list; a project can have
 * several, each with its own header. The met count is a count
 * of key results, not a score. The button opens the goal in the detail panel,
 * read-only where note edits are not allowed.
 */
@Component({
  selector: 'project-okr-view-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButton, MatIcon, TranslatePipe],
  template: `
    <mat-icon class="goal-icon">flag</mat-icon>
    <div class="goal">
      <span class="goal-label">{{ T.F.NOTE.OKR.OBJECTIVE | translate }}</span>
      <span class="goal-text">{{ view().objective }}</span>
    </div>
    @if (view().keyResults.length) {
      <span class="met-count">{{
        T.F.NOTE.OKR.MET_COUNT
          | translate: { met: metCount(), total: view().keyResults.length }
      }}</span>
    }
    <button
      mat-button
      type="button"
    >
      {{ (canManage ? T.G.EDIT : T.F.NOTE.OKR.OPEN_DETAILS) | translate }}
    </button>
  `,
  styles: `
    :host {
      cursor: pointer;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s-half) var(--s);
      padding: var(--s-half) var(--s-half) var(--s) var(--s);
    }

    .goal-icon {
      flex-shrink: 0;
      color: var(--c-primary);
    }

    .goal {
      display: flex;
      flex-direction: column;
      flex: 1 1 12rem;
      min-width: 0;
    }

    .goal-label {
      font-size: var(--font-size-xs);
      letter-spacing: var(--letter-spacing-wide);
      color: var(--text-color-muted);
    }

    .goal-text {
      font-weight: var(--font-weight-semibold);
      overflow-wrap: anywhere;
    }

    .met-count {
      font-size: var(--font-size-sm);
      font-variant-numeric: tabular-nums;
      color: var(--text-color-muted);
    }
  `,
})
export class ProjectOkrViewHeaderComponent {
  private readonly _panel = inject(ProjectOkrPanelService);
  readonly canManage = inject(ProjectOkrService).canManage;

  readonly view = input.required<ProjectOkrView>();
  readonly projectId = input.required<string>();
  readonly metCount = computed(
    () => this.view().keyResults.filter((kr) => isKeyResultMet(kr)).length,
  );
  readonly T = T;

  // The whole goal line opens the goal, as a task row opens task details;
  // the button stays as the keyboard way in.
  @HostListener('click')
  openGoal(): void {
    this._panel.open({
      kind: 'goal',
      projectId: this.projectId(),
      noteId: this.view().noteId,
    });
  }
}
