import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';
import { SnackService } from '../../core/snack/snack.service';
import { T } from '../../t.const';
import { ProjectOkrActionsService } from './project-okr-actions.service';
import { ProjectOkrPanelService, type OkrPanelEdit } from './project-okr-panel.service';
import { isKeyResultMet, type ProjectOkrKeyResult } from './project-okr-view.util';
import { ProjectOkrService } from './project-okr.service';

/**
 * The actions of a key result's group header in the task list's key-result
 * view: its current result next to the target, and a button for its detail
 * panel. Clicking the result opens the panel at the result row, as clicking a
 * task's chip opens that field. On the designated desktop a menu offers the
 * panel menu's actions without opening the panel first.
 */
@Component({
  selector: 'project-okr-result-summary',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    MatIcon,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    MatTooltip,
    TranslatePipe,
  ],
  template: `
    @let kr = keyResult();
    @let def = kr.definition;
    <button
      type="button"
      class="summary"
      [class.is-met]="isMet()"
      [matTooltip]="
        kr.progress.verifiedAt
          ? (T.F.NOTE.OKR.VERIFIED_AT | translate) +
            ': ' +
            (kr.progress.verifiedAt | date: 'medium')
          : (T.F.NOTE.OKR.UNVERIFIED | translate)
      "
      (click)="open($event, 'result')"
    >
      @if (def.type === 'number') {
        @if (kr.progress.verifiedAt === null) {
          {{ T.F.NOTE.OKR.UNVERIFIED | translate }}
        } @else {
          {{ kr.progress.value }} {{ def.unit }}
        }
        <span class="target"
          >· {{ def.comparison === 'gte' ? '≥' : '≤' }} {{ def.target }}
          {{ def.unit }}</span
        >
      } @else if (kr.progress.verifiedAt === null) {
        {{ T.F.NOTE.OKR.UNVERIFIED | translate }}
      } @else {
        {{
          (kr.progress.status === 'met' ? T.F.NOTE.OKR.MET : T.F.NOTE.OKR.NOT_MET)
            | translate
        }}
      }
    </button>
    <button
      type="button"
      class="open-btn"
      [matTooltip]="T.F.NOTE.OKR.OPEN_DETAILS | translate"
      [attr.aria-label]="T.F.NOTE.OKR.OPEN_DETAILS | translate"
      (click)="open($event)"
    >
      <mat-icon>chevron_right</mat-icon>
    </button>
    @if (canManage) {
      <button
        type="button"
        class="more-btn"
        [matMenuTriggerFor]="krMenu"
        [matTooltip]="T.G.MORE_ACTIONS | translate"
        [attr.aria-label]="T.G.MORE_ACTIONS | translate"
        (click)="$event.preventDefault()"
      >
        <mat-icon>more_vert</mat-icon>
      </button>
      <mat-menu #krMenu="matMenu">
        <button
          mat-menu-item
          (click)="open($event, 'result')"
        >
          <mat-icon>insights</mat-icon>
          <span>{{ T.F.NOTE.OKR.RECORD_RESULT | translate }}</span>
        </button>
        <button
          mat-menu-item
          [disabled]="kr.progress.verifiedAt === null"
          (click)="resetResult()"
        >
          <mat-icon>restart_alt</mat-icon>
          <span>{{ T.F.NOTE.OKR.RESET | translate }}</span>
        </button>
        <button
          mat-menu-item
          (click)="removeKeyResult()"
        >
          <mat-icon>delete</mat-icon>
          <span>{{ T.F.NOTE.OKR.DELETE_KR | translate }}</span>
        </button>
      </mat-menu>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: var(--s-quarter);
      min-width: 0;
      margin-left: auto;
      padding-left: var(--s);
    }

    button {
      border: 0;
      background: none;
      color: var(--text-color-muted);
      font: inherit;
      cursor: pointer;
      border-radius: var(--card-border-radius);
    }

    button:hover {
      background: var(--state-hover);
    }

    button:focus-visible {
      outline: var(--focus-ring-width) solid var(--focus-ring-color);
      outline-offset: var(--focus-ring-offset);
    }

    .summary {
      min-width: 0;
      padding: var(--s-quarter) var(--s-half);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: var(--font-size-sm);
      font-variant-numeric: tabular-nums;
    }

    .summary.is-met {
      color: var(--color-success);
    }

    .target {
      color: var(--text-color-muted);
    }

    .open-btn,
    .more-btn {
      display: grid;
      place-items: center;
      padding: var(--s-quarter);
    }
  `,
})
export class ProjectOkrResultSummaryComponent {
  private readonly _panel = inject(ProjectOkrPanelService);
  private readonly _actions = inject(ProjectOkrActionsService);
  private readonly _snackService = inject(SnackService);

  readonly keyResult = input.required<ProjectOkrKeyResult>();
  readonly projectId = input.required<string>();
  readonly isMet = computed(() => isKeyResultMet(this.keyResult()));
  readonly canManage = inject(ProjectOkrService).canManage;
  readonly T = T;

  open(event: Event, edit?: OkrPanelEdit): void {
    // The group header toggles on click unless a projected action marks it handled.
    event.preventDefault();
    this._panel.open({
      kind: 'keyResult',
      projectId: this.projectId(),
      krId: this.keyResult().krId,
      ...(edit && { edit }),
    });
  }

  async resetResult(): Promise<void> {
    this._report(
      await this._actions.resetResult(this.projectId(), this.keyResult().krId),
    );
  }

  async removeKeyResult(): Promise<void> {
    const krId = this.keyResult().krId;
    const projectId = this.projectId();
    this._report(
      await this._actions.removeKeyResult(projectId, krId, () => {
        // A panel left open on the removed key result would show it gone.
        const target = this._panel.target();
        if (target?.kind === 'keyResult' && target.krId === krId) {
          this._panel.show({ kind: 'goal', projectId });
        }
      }),
    );
  }

  private _report({ done, message }: { done: boolean; message?: string }): void {
    if (message)
      this._snackService.open({ type: done ? 'WARNING' : 'ERROR', msg: message });
  }
}
