import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';
import { missingDraftFields } from './project-okr-draft.util';
import { ProjectOkrPanelService } from './project-okr-panel.service';
import { parseKeyResultQuickAdd } from './project-okr-quick-add.util';
import { ProjectOkrService } from './project-okr.service';

/**
 * The add-key-result bar below a goal's key-result groups, like the add-task bar:
 * one line, chips showing what it understood, Enter opens the draft in the
 * detail panel to fill what the line could not give. Needs the designated
 * desktop, as every note edit does.
 */
@Component({
  selector: 'project-okr-add-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIcon, MatIconButton, TranslatePipe],
  template: `
    @if (canManage) {
      <form
        [class.has-text]="!!line()"
        (submit)="submit($event)"
      >
        <div class="row">
          <mat-icon aria-hidden="true">flag</mat-icon>
          <input
            #lineInput
            type="text"
            autocomplete="off"
            [attr.aria-label]="T.F.NOTE.OKR.ADD_KR | translate"
            [placeholder]="T.F.NOTE.OKR.ADD_KR | translate"
            [value]="line()"
            (input)="line.set(lineInput.value)"
            (keydown.escape)="line.set(''); lineInput.blur()"
          />
          <button
            mat-icon-button
            type="submit"
            [disabled]="!draft()"
            [attr.aria-label]="T.F.NOTE.OKR.ADD_KR | translate"
          >
            <mat-icon>send</mat-icon>
          </button>
        </div>
        <div
          class="chips"
          aria-live="polite"
        >
          @if (draft(); as parsed) {
            <span class="chip">{{
              (parsed.type === 'number' ? T.F.NOTE.OKR.NUMERIC : T.F.NOTE.OKR.ACCEPTANCE)
                | translate
            }}</span>
            @if (parsed.type === 'number') {
              <span class="chip numbers"
                >{{ parsed.baseline }} {{ parsed.unit }} →
                {{ parsed.comparison === 'gte' ? '≥' : '≤' }} {{ parsed.target }}
                {{ parsed.unit }}</span
              >
            }
            @for (field of stillNeeded(); track field) {
              <span class="chip is-needed"
                >{{ T.F.NOTE.OKR.REQUIRED | translate }}:
                {{ fieldLabels[field] | translate }}</span
              >
            }
          } @else {
            <span class="hint">{{ T.F.NOTE.OKR.ADD_KR_HINT | translate }}</span>
          }
        </div>
      </form>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }

    /* At rest a quiet line like the other add rows of the view; it becomes a
       field only while in use. */
    form {
      display: grid;
      gap: var(--s-half);
      margin: var(--s2) 0 var(--s);
      padding: 0 var(--s-half) 0 var(--s);
      border: 1px solid transparent;
      border-radius: var(--card-border-radius);
    }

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

    /* What the line understood, shown while the bar is in use. */
    .chips {
      display: none;
      flex-wrap: wrap;
      gap: var(--s-half);
      min-height: 22px;
      padding-bottom: var(--s-half);
    }

    form:focus-within .chips,
    form.has-text .chips {
      display: flex;
    }

    .chip {
      padding: 1px var(--s);
      border-radius: 10px;
      font-size: var(--font-size-sm);
      background: var(--state-hover);
      color: var(--text-color);
    }

    .chip.is-needed {
      color: var(--color-warning);
    }

    .numbers {
      font-variant-numeric: tabular-nums;
    }

    .hint {
      flex: 1 1 auto;
      min-width: 0;
      font-size: var(--font-size-sm);
      color: var(--text-color-muted);
    }
  `,
})
export class ProjectOkrAddBarComponent {
  private readonly _panel = inject(ProjectOkrPanelService);
  readonly canManage = inject(ProjectOkrService).canManage;

  readonly projectId = input.required<string>();
  /** The goal the new key result joins. */
  readonly noteId = input.required<string>();
  readonly line = signal('');
  readonly draft = computed(() => parseKeyResultQuickAdd(this.line()));
  /** Required fields the line did not give, besides the title it always gives. */
  readonly stillNeeded = computed(() => {
    const draft = this.draft();
    return draft ? missingDraftFields(draft).filter((field) => field !== 'title') : [];
  });
  readonly fieldLabels = {
    title: T.F.NOTE.OKR.KR_TITLE,
    unit: T.F.NOTE.OKR.UNIT,
    baseline: T.F.NOTE.OKR.BASELINE,
    target: T.F.NOTE.OKR.TARGET,
    measurement: T.F.NOTE.OKR.MEASUREMENT,
    acceptanceCriteria: T.F.NOTE.OKR.CRITERIA,
  } as const;
  readonly T = T;

  submit(event: Event): void {
    event.preventDefault();
    const draft = this.draft();
    if (!draft) return;
    this._panel.open({
      kind: 'draft',
      projectId: this.projectId(),
      noteId: this.noteId(),
      draft,
    });
    this.line.set('');
  }
}
