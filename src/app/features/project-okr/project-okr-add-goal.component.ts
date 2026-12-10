import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { SnackService } from '../../core/snack/snack.service';
import { T } from '../../t.const';
import { okrErrorMessage } from './project-okr-draft.util';
import { ProjectOkrEditorService } from './project-okr-editor.service';
import { ProjectOkrPanelService } from './project-okr-panel.service';
import { ProjectOkrService } from './project-okr.service';

/**
 * Where the key-result view's goals end: a hairline with a small "Add goal"
 * on it. Used, it becomes a line to type a goal into; Enter adds the goal to
 * the project, below the others, and opens it in the detail panel, where its
 * key results are added. Left empty, the line folds back. A project without a
 * goal shows the line from the start: adding one is all there is to do. Needs
 * the designated desktop, as every note edit does.
 */
@Component({
  selector: 'project-okr-add-goal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIcon, MatIconButton, TranslatePipe],
  template: `
    @if (canManage && !isAlwaysOpen() && !isOpen()) {
      <div class="closed">
        <button
          type="button"
          class="open-btn"
          (click)="isOpen.set(true)"
        >
          <mat-icon aria-hidden="true">add</mat-icon>
          {{ T.F.NOTE.OKR.ADD_GOAL | translate }}
        </button>
        <span
          class="rule"
          aria-hidden="true"
        ></span>
      </div>
    } @else if (canManage) {
      <form
        [class.has-text]="!!title()"
        (submit)="submit($event)"
        (focusout)="onFocusOut($event)"
      >
        <div class="row">
          <mat-icon aria-hidden="true">add</mat-icon>
          <input
            #titleInput
            type="text"
            autocomplete="off"
            [attr.aria-label]="T.F.NOTE.OKR.ADD_GOAL | translate"
            [placeholder]="T.F.NOTE.OKR.ADD_GOAL | translate"
            [value]="title()"
            [disabled]="busy()"
            (input)="title.set(titleInput.value)"
            (keydown.escape)="title.set(''); titleInput.blur()"
          />
          <button
            mat-icon-button
            type="submit"
            class="send-btn"
            [disabled]="!title().trim() || busy()"
            [attr.aria-label]="T.F.NOTE.OKR.ADD_GOAL | translate"
          >
            <mat-icon>send</mat-icon>
          </button>
        </div>
        <span class="hint">{{ T.F.NOTE.OKR.ADD_GOAL_HINT | translate }}</span>
      </form>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }

    .closed {
      display: flex;
      align-items: center;
      gap: var(--s);
      margin: var(--s3) 0 var(--s);
    }

    .rule {
      flex: 1 1 auto;
      height: 1px;
      background: var(--divider-color);
    }

    .open-btn {
      display: inline-flex;
      align-items: center;
      gap: var(--s-half);
      padding: var(--s-half) var(--s);
      border: 0;
      border-radius: var(--card-border-radius);
      background: none;
      color: var(--text-color-muted);
      font: inherit;
      font-size: var(--font-size-sm);
      white-space: nowrap;
      cursor: pointer;
    }

    .open-btn:hover {
      background: var(--state-hover);
      color: var(--text-color);
    }

    .open-btn:focus-visible {
      outline: var(--focus-ring-width) solid var(--focus-ring-color);
      outline-offset: var(--focus-ring-offset);
    }

    .open-btn mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
      line-height: 16px;
    }

    /* At rest one quiet 36px row, set like the add-task rows; it becomes a
       field, with its send button, only while in use. */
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
      min-height: 36px;
      color: var(--text-color-muted);
    }

    .row > mat-icon {
      flex-shrink: 0;
      font-size: 20px;
      width: 20px;
      height: 20px;
      line-height: 20px;
    }

    input {
      flex: 1;
      min-width: 0;
      border: 0;
      outline: none;
      background: transparent;
      color: var(--text-color);
      font: inherit;
      font-size: var(--font-size-md);
    }

    /* iOS zooms into inputs under 16px. */
    :host-context(body.isTouchPrimary) input {
      font-size: 16px;
    }

    input::placeholder {
      color: var(--text-color-muted);
    }

    /* Material sets the button's display; out-rank it. */
    form .row > .send-btn {
      display: none;
    }

    form:focus-within .row > .send-btn,
    form.has-text .row > .send-btn {
      display: inline-flex;
    }

    .hint {
      display: none;
      padding-bottom: var(--s-half);
      font-size: var(--font-size-sm);
      color: var(--text-color-muted);
    }

    form:focus-within .hint,
    form.has-text .hint {
      display: block;
    }
  `,
})
export class ProjectOkrAddGoalComponent {
  private readonly _editor = inject(ProjectOkrEditorService);
  private readonly _panel = inject(ProjectOkrPanelService);
  private readonly _snackService = inject(SnackService);
  readonly canManage = inject(ProjectOkrService).canManage;

  readonly projectId = input.required<string>();
  /** For a project without a goal: the line is there without being asked for. */
  readonly isAlwaysOpen = input(false);
  readonly isOpen = signal(false);
  readonly title = signal('');
  readonly busy = signal(false);
  readonly T = T;
  private readonly _titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');

  constructor() {
    // Asked for, the line takes the focus once it is rendered.
    effect(() => {
      if (this.isOpen()) this._titleInput()?.nativeElement.focus();
    });
  }

  /** Escape blurs the emptied line, so it folds back here as well. */
  onFocusOut(event: FocusEvent): void {
    const form = event.currentTarget as HTMLElement;
    if (
      this.title().trim() ||
      this.busy() ||
      form.contains(event.relatedTarget as Node | null)
    ) {
      return;
    }
    this.isOpen.set(false);
  }

  async submit(event: Event): Promise<void> {
    event.preventDefault();
    const objective = this.title().trim();
    if (!objective || this.busy()) return;
    this.busy.set(true);
    try {
      const projectId = this.projectId();
      const { noteId, reason } = await this._editor.addGoal(projectId, objective);
      if (noteId) {
        this.title.set('');
        this.isOpen.set(false);
        this._panel.open({ kind: 'goal', projectId, noteId });
      } else {
        this._snackService.open({ type: 'ERROR', msg: okrErrorMessage(reason) });
      }
    } finally {
      this.busy.set(false);
    }
  }
}
