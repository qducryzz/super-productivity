import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';
import { ProjectService } from '../project/project.service';
import { openProjectOkrDialog } from './open-project-okr-dialog';
import { ProjectOkrService } from './project-okr.service';
import { isKeyResultMet, type ProjectOkrView } from './project-okr-view.util';

/**
 * The goal above the task list's key-result groups. The met count is a count
 * of key results, not a score; the button opens the Goals and results dialog,
 * which stays the only editor.
 */
@Component({
  selector: 'project-okr-view-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButton, MatIcon, MatTooltip, TranslatePipe],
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
      [matTooltip]="T.F.NOTE.OKR.TITLE | translate"
      (click)="openDialog()"
    >
      {{ (canManage ? T.G.EDIT : T.F.NOTE.OKR.DETAILS) | translate }}
    </button>
  `,
  styles: `
    :host {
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
  private readonly _matDialog = inject(MatDialog);
  private readonly _projectService = inject(ProjectService);
  readonly canManage = inject(ProjectOkrService).canManage;

  readonly view = input.required<ProjectOkrView>();
  readonly projectId = input.required<string>();
  readonly metCount = computed(
    () => this.view().keyResults.filter((kr) => isKeyResultMet(kr)).length,
  );
  readonly T = T;

  async openDialog(): Promise<void> {
    const project = this._projectService.list().find(({ id }) => id === this.projectId());
    if (project) await openProjectOkrDialog(this._matDialog, project);
  }
}
