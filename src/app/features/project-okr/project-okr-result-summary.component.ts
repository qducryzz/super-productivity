import { DatePipe } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  Renderer2,
  viewChild,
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
 * task's chip opens that field. On the designated desktop a right-click on the
 * header opens a menu at the pointer, as on a task, with the panel menu's
 * actions.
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
    <!-- Unverified is where every key result starts, so the heading says
         nothing until there is a result; a numeric one still shows its target.
         The panel spells the state out. -->
    @if (kr.progress.verifiedAt !== null || def.type === 'number') {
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
          @if (kr.progress.verifiedAt !== null) {
            {{ kr.progress.value }} {{ def.unit }} ·
          }
          <span class="target"
            >{{ def.comparison === 'gte' ? '≥' : '≤' }} {{ def.target }}
            {{ def.unit }}</span
          >
        } @else {
          {{
            (kr.progress.status === 'met' ? T.F.NOTE.OKR.MET : T.F.NOTE.OKR.NOT_MET)
              | translate
          }}
        }
      </button>
    }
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
      <!-- The menu opens where the header was right-clicked. -->
      <span
        #menuAnchor
        class="menu-anchor"
        aria-hidden="true"
        [matMenuTriggerFor]="krMenu"
      ></span>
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

    .menu-anchor {
      position: fixed;
      width: 0;
      height: 0;
      visibility: hidden;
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
  private readonly _actions = inject(ProjectOkrActionsService);
  private readonly _snackService = inject(SnackService);

  readonly keyResult = input.required<ProjectOkrKeyResult>();
  readonly projectId = input.required<string>();
  /** The goal's review note the key result belongs to. */
  readonly noteId = input.required<string>();
  readonly isMet = computed(() => isKeyResultMet(this.keyResult()));
  readonly canManage = inject(ProjectOkrService).canManage;
  readonly T = T;
  private readonly _menuTrigger = viewChild(MatMenuTrigger);
  private readonly _menuAnchor = viewChild<ElementRef<HTMLElement>>('menuAnchor');

  constructor() {
    if (!this.canManage) return;
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const renderer = inject(Renderer2);
    const destroyRef = inject(DestroyRef);
    // The whole header answers a right-click, title included, not only the
    // actions this component projects into it.
    afterNextRender(() => {
      const header = host.closest<HTMLElement>('.collapsible-header') ?? host;
      const stop = renderer.listen(header, 'contextmenu', (ev: MouseEvent) =>
        this.openMenu(ev),
      );
      destroyRef.onDestroy(stop);
    });
  }

  openMenu(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const anchor = this._menuAnchor()?.nativeElement;
    if (!anchor) return;
    // Move the anchor before the menu measures it.
    anchor.style.left = `${event.clientX}px`;
    anchor.style.top = `${event.clientY}px`;
    this._menuTrigger()?.openMenu();
  }

  open(event: Event, edit?: OkrPanelEdit): void {
    // The group header toggles on click unless a projected action marks it handled.
    event.preventDefault();
    this._panel.open({
      kind: 'keyResult',
      projectId: this.projectId(),
      noteId: this.noteId(),
      krId: this.keyResult().krId,
      ...(edit && { edit }),
    });
  }

  async resetResult(): Promise<void> {
    this._report(
      await this._actions.resetResult(
        this.projectId(),
        this.noteId(),
        this.keyResult().krId,
      ),
    );
  }

  async removeKeyResult(): Promise<void> {
    const krId = this.keyResult().krId;
    const projectId = this.projectId();
    const noteId = this.noteId();
    this._report(
      await this._actions.removeKeyResult(projectId, noteId, krId, () => {
        // A panel left open on the removed key result would show it gone.
        const target = this._panel.target();
        if (
          target?.kind === 'keyResult' &&
          target.noteId === noteId &&
          target.krId === krId
        ) {
          this._panel.show({ kind: 'goal', projectId, noteId });
        }
      }),
    );
  }

  private _report({ done, message }: { done: boolean; message?: string }): void {
    if (message)
      this._snackService.open({ type: done ? 'WARNING' : 'ERROR', msg: message });
  }
}
