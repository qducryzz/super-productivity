import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';
import { isKeyResultMet, type ProjectOkrKeyResult } from './project-okr-view.util';

/**
 * A key result's current result next to its target, for a group header in the
 * task list's key-result view. Read-only: corrections stay in the dialog.
 */
@Component({
  selector: 'project-okr-result-summary',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, MatTooltip, TranslatePipe],
  template: `
    @let kr = keyResult();
    @let def = kr.definition;
    <span
      class="summary"
      [class.is-met]="isMet()"
      [matTooltip]="
        kr.progress.verifiedAt
          ? (T.F.NOTE.OKR.VERIFIED_AT | translate) +
            ': ' +
            (kr.progress.verifiedAt | date: 'medium')
          : (T.F.NOTE.OKR.UNVERIFIED | translate)
      "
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
    </span>
  `,
  styles: `
    :host {
      display: inline-flex;
      min-width: 0;
      margin-left: auto;
      padding-left: var(--s);
    }

    .summary {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: var(--font-size-sm);
      font-variant-numeric: tabular-nums;
      color: var(--text-color-muted);
    }

    .summary.is-met {
      color: var(--color-success);
    }

    .target {
      color: var(--text-color-muted);
    }
  `,
})
export class ProjectOkrResultSummaryComponent {
  readonly keyResult = input.required<ProjectOkrKeyResult>();
  readonly isMet = computed(() => isKeyResultMet(this.keyResult()));
  readonly T = T;
}
