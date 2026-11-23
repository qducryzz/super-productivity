import { inject, Injectable, signal } from '@angular/core';
import { Store } from '@ngrx/store';
import {
  hideNonTaskSidePanelContent,
  showOkrPanel,
} from '../../core-ui/layout/store/layout.actions';
import type { KrDraft } from './project-okr-draft.util';

/** Which part of a key result's panel opens in edit mode. */
export type OkrPanelEdit = 'definition' | 'result';

/** Every target names its goal: the review note it lives in. */
export type OkrPanelTarget =
  | { kind: 'goal'; projectId: string; noteId: string }
  | {
      kind: 'keyResult';
      projectId: string;
      noteId: string;
      krId: string;
      edit?: OkrPanelEdit;
    }
  | { kind: 'draft'; projectId: string; noteId: string; draft: KrDraft };

/**
 * What the goals-and-results panel shows. The right panel's own open state is
 * the layout flag `isShowOkrPanel`; this keeps the target, which is in memory
 * only and never synced. Selecting a task, opening Notes or closing the panel
 * hides it through `hideNonTaskSidePanelContent`, as with the other contents.
 */
@Injectable({ providedIn: 'root' })
export class ProjectOkrPanelService {
  private readonly _store = inject(Store);
  private readonly _target = signal<OkrPanelTarget | null>(null);
  readonly target = this._target.asReadonly();

  open(target: OkrPanelTarget): void {
    this._target.set(target);
    this._store.dispatch(showOkrPanel());
  }

  /** Swaps the target without re-opening, e.g. a saved draft becoming its key result. */
  show(target: OkrPanelTarget): void {
    this._target.set(target);
  }

  close(): void {
    this._store.dispatch(hideNonTaskSidePanelContent());
  }
}
