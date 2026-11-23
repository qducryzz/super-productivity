import { inject, Injectable } from '@angular/core';
import {
  parseReview,
  saveManualProgress,
  saveReviewDefinition,
  saveReviewRemarks,
  type KrDefinition,
  type KrDefinitionEntry,
  type KrUpdate,
} from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import { Note } from '../note/note.model';
import { ProjectOkrService } from './project-okr.service';
import { oneLine } from './project-okr-draft.util';

/**
 * One field at a time, for the goals-and-results panel. Each method rewrites
 * the note from `baseline` (the note as it was when editing started) and makes
 * one conditional save through `ProjectOkrService.saveReview`, with the same
 * pause rules as the dialog: definition and result changes pause automatic
 * maintenance first, review notes do not. Resolves to the refusal reason, or
 * `undefined` when saved or nothing changed.
 */
@Injectable({ providedIn: 'root' })
export class ProjectOkrEditorService {
  private readonly _okr = inject(ProjectOkrService);

  /**
   * Adds a goal to the project: a new review note with the objective and no
   * key results yet. Resolves to its note id, or the refusal reason.
   */
  async addGoal(
    projectId: string,
    objective: string,
  ): Promise<{ noteId?: string; reason?: string }> {
    const title = oneLine(objective);
    let content: string;
    try {
      content = saveReviewDefinition(null, title, []);
    } catch {
      return { reason: 'invalid_fields' };
    }
    const before = new Set(this._okr.reviewNotes(projectId).map(({ id }) => id));
    const reason = await this._okr.saveReview(projectId, undefined, content, false);
    if (reason) return { reason };
    const added = this._okr.reviewNotes(projectId).find(({ id }) => !before.has(id));
    return added ? { noteId: added.id } : { reason: 'note_conflict' };
  }

  renameGoal(baseline: Note, objective: string): Promise<string | undefined> {
    return this._saveDefinitions(baseline, (_, entries) => ({
      objective: oneLine(objective),
      entries,
    }));
  }

  /** Replaces the key result with this id, or appends it as a new one. */
  saveKeyResult(
    baseline: Note,
    krId: string,
    definition: KrDefinition,
  ): Promise<string | undefined> {
    return this._saveDefinitions(baseline, (objective, entries) => ({
      objective,
      entries: entries.some((entry) => entry.krId === krId)
        ? entries.map((entry) => (entry.krId === krId ? { krId, definition } : entry))
        : [...entries, { krId, definition }],
    }));
  }

  /**
   * Saves the key results in this order. Only the definition list moves; each
   * result stays with its id. Ids missing from `krIds` keep their place after
   * the listed ones, so a stale list never drops a key result.
   */
  reorderKeyResults(
    baseline: Note,
    krIds: readonly string[],
  ): Promise<string | undefined> {
    const rank = new Map(krIds.map((krId, index) => [krId, index]));
    return this._saveDefinitions(baseline, (objective, entries) => ({
      objective,
      entries: entries
        .map((entry, index) => ({ entry, index }))
        .sort(
          (a, b) =>
            (rank.get(a.entry.krId) ?? krIds.length + a.index) -
            (rank.get(b.entry.krId) ?? krIds.length + b.index),
        )
        .map(({ entry }) => entry),
    }));
  }

  removeKeyResult(baseline: Note, krId: string): Promise<string | undefined> {
    return this._saveDefinitions(baseline, (objective, entries) => ({
      objective,
      entries: entries.filter((entry) => entry.krId !== krId),
    }));
  }

  /** Records a verified result with its evidence, or resets it (`null`). */
  async recordResult(
    baseline: Note,
    krId: string,
    update: KrUpdate | null,
  ): Promise<string | undefined> {
    let candidate: string;
    try {
      candidate = saveManualProgress(
        baseline.content,
        parseReview(baseline.content),
        krId,
        update,
      );
    } catch {
      return 'invalid_fields';
    }
    return this._save(baseline, candidate, true);
  }

  async saveRemarks(baseline: Note, remarks: string): Promise<string | undefined> {
    let candidate: string;
    try {
      candidate = saveReviewRemarks(
        baseline.content,
        parseReview(baseline.content, { allowDraft: true }),
        remarks,
      );
    } catch {
      return 'invalid_fields';
    }
    return this._save(baseline, candidate, false);
  }

  private async _saveDefinitions(
    baseline: Note,
    change: (
      objective: string,
      entries: KrDefinitionEntry[],
    ) => { objective: string; entries: KrDefinitionEntry[] },
  ): Promise<string | undefined> {
    let candidate: string;
    try {
      const review = parseReview(baseline.content, { allowDraft: true });
      const next = change(
        review.objective,
        review.keyResults.map(({ krId, definition }) => ({ krId, definition })),
      );
      candidate = saveReviewDefinition(baseline.content, next.objective, next.entries);
    } catch {
      return 'invalid_fields';
    }
    return this._save(baseline, candidate, true);
  }

  private async _save(
    baseline: Note,
    candidate: string,
    pause: boolean,
  ): Promise<string | undefined> {
    if (candidate === baseline.content) return undefined;
    if (!baseline.projectId) return 'invalid_fields';
    return this._okr.saveReview(baseline.projectId, baseline, candidate, pause);
  }
}
