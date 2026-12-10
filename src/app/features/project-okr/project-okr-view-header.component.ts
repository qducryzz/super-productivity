import {
  ChangeDetectionStrategy,
  Component,
  computed,
  HostListener,
  inject,
  input,
  output,
} from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';

import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';
import { ProjectOkrPanelService } from './project-okr-panel.service';
import { TaskViewCustomizerService } from '../task-view-customizer/task-view-customizer.service';
import { ProjectOkrService } from './project-okr.service';
import {
  isKeyResultMet,
  keyResultGroupKey,
  type ProjectOkrView,
} from './project-okr-view.util';

/**
 * A goal above its key-result groups in the task list; a project can have
 * several, each with its own header. The met count is a count
 * of key results, not a score. The button opens the goal in the detail panel,
 * read-only where note edits are not allowed. The fold button collapses all of
 * the goal's key results to one line each, for an overview, or expands them.
 * The + asks for a key result to be added, as a key result's + adds a task.
 */
@Component({
  selector: 'project-okr-view-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButton, MatIconButton, MatIcon, MatTooltip, TranslatePipe],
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
    @if (canManage) {
      <button
        mat-icon-button
        type="button"
        class="add-kr-btn"
        [matTooltip]="T.F.NOTE.OKR.ADD_KR | translate"
        [attr.aria-label]="T.F.NOTE.OKR.ADD_KR | translate"
        (click)="requestKeyResult($event)"
      >
        <mat-icon>add</mat-icon>
      </button>
    }
    @if (groupKeys().length) {
      @let label = isAnyExpanded() ? T.F.NOTE.OKR.COLLAPSE_KRS : T.F.NOTE.OKR.EXPAND_KRS;
      <button
        mat-icon-button
        type="button"
        class="fold-btn"
        [matTooltip]="label | translate"
        [attr.aria-label]="label | translate"
        (click)="toggleFold($event)"
      >
        <mat-icon>{{ isAnyExpanded() ? 'unfold_less' : 'unfold_more' }}</mat-icon>
      </button>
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

    /* One step above the key results' 16px headings, which sit above 14px tasks. */
    .goal-text {
      font-size: var(--font-size-xl);
      font-weight: var(--font-weight-semibold);
      color: var(--text-color-most-intense);
      overflow-wrap: anywhere;
    }

    /* As quiet as a key result's own +. */
    .add-kr-btn {
      color: var(--text-color-muted);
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
  private readonly _customizer = inject(TaskViewCustomizerService);
  readonly canManage = inject(ProjectOkrService).canManage;

  readonly view = input.required<ProjectOkrView>();
  readonly projectId = input.required<string>();
  /** The + was used: show this goal's add-key-result line. */
  readonly addKeyResult = output<void>();
  /** The group keys of this goal's key results in the key-result view. */
  readonly groupKeys = computed(() =>
    this.view().keyResults.map((kr) =>
      keyResultGroupKey({ noteId: this.view().noteId, krId: kr.krId }),
    ),
  );
  readonly isAnyExpanded = computed(() => {
    const collapsed = this._customizer.collapsedGroupIds();
    return this.groupKeys().some((key) => !collapsed.includes(key));
  });
  readonly metCount = computed(
    () => this.view().keyResults.filter((kr) => isKeyResultMet(kr)).length,
  );
  readonly T = T;

  toggleFold(event: Event): void {
    // The whole line opens the goal; folding is not opening it.
    event.stopPropagation();
    this._customizer.setGroupsExpanded(this.groupKeys(), !this.isAnyExpanded());
  }

  requestKeyResult(event: Event): void {
    // The whole line opens the goal; adding a key result is not opening it.
    event.stopPropagation();
    this.addKeyResult.emit();
  }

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
