import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';
import { ProjectOkrPanelService, type OkrPanelEdit } from './project-okr-panel.service';
import { isKeyResultMet, type ProjectOkrKeyResult } from './project-okr-view.util';

/**
 * The actions of a key result's group header in the task list's key-result
 * view: its current result next to the target, and a button for its detail
 * panel. Clicking the result opens the panel at the result row, as clicking a
 * task's chip opens that field.
 */
@Component({
  selector: 'project-okr-result-summary',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, MatIcon, MatTooltip, TranslatePipe],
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

    .open-btn {
      display: grid;
      place-items: center;
      padding: var(--s-quarter);
    }
  `,
})
export class ProjectOkrResultSummaryComponent {
  private readonly _panel = inject(ProjectOkrPanelService);

  readonly keyResult = input.required<ProjectOkrKeyResult>();
  readonly projectId = input.required<string>();
  readonly isMet = computed(() => isKeyResultMet(this.keyResult()));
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
}
