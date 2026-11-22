import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';
import {
  keyResultTrackPosition,
  type ProjectOkrKeyResult,
} from './project-okr-view.util';

/**
 * One line under an expanded key-result group: baseline → target with the
 * current value's position for numeric results, the criteria for acceptance
 * results, and when it was last verified, if it was. The position comes from the result's
 * own numbers, never from the tasks below it.
 */
@Component({
  selector: 'project-okr-result-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, TranslatePipe],
  template: `
    @let kr = keyResult();
    @let def = kr.definition;
    @if (def.type === 'number') {
      <span class="end">{{ def.baseline }} {{ def.unit }}</span>
      <span
        class="track"
        aria-hidden="true"
      >
        @if (position(); as pos) {
          <span
            class="fill"
            [style.width.%]="pos * 100"
          ></span>
        }
      </span>
      <span class="end"
        >{{ def.comparison === 'gte' ? '≥' : '≤' }} {{ def.target }} {{ def.unit }}</span
      >
    } @else {
      <span class="criteria">{{ def.acceptanceCriteria }}</span>
    }
    <!-- "Unverified" is already in the group header's summary. -->
    @if (kr.progress.verifiedAt) {
      <span class="verified">
        {{ T.F.NOTE.OKR.VERIFIED_AT | translate }}
        {{ kr.progress.verifiedAt | date: 'mediumDate' }}
      </span>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s-half) var(--s);
      padding: var(--s-half) var(--s) 0 var(--s3);
      font-size: var(--font-size-sm);
      font-variant-numeric: tabular-nums;
      color: var(--text-color-muted);
    }

    .track {
      position: relative;
      flex: 0 1 10rem;
      min-width: 3rem;
      height: 4px;
      border-radius: 2px;
      background: var(--divider-color);
      overflow: hidden;
    }

    .fill {
      position: absolute;
      inset: 0 auto 0 0;
      background: var(--c-primary);
    }

    .criteria {
      flex: 0 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .verified {
      white-space: nowrap;
    }
  `,
})
export class ProjectOkrResultDetailComponent {
  readonly keyResult = input.required<ProjectOkrKeyResult>();
  readonly position = computed(() => keyResultTrackPosition(this.keyResult()));
  readonly T = T;
}
