import type { KrDefinition } from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import { T } from '../../t.const';

/**
 * A key result's definition while it is being edited: every field present,
 * numbers possibly missing. A new key result stays a draft like this until the
 * fields the note format requires are filled.
 */
export interface KrDraft {
  title: string;
  type: KrDefinition['type'];
  unit: string;
  baseline: number | null;
  comparison: 'gte' | 'lte';
  target: number | null;
  measurement: string;
  acceptanceCriteria: string;
}

export type KrDraftField =
  | 'title'
  | 'unit'
  | 'baseline'
  | 'target'
  | 'measurement'
  | 'acceptanceCriteria';

export const emptyKrDraft = (): KrDraft => ({
  title: '',
  type: 'number',
  unit: '',
  baseline: null,
  comparison: 'gte',
  target: null,
  measurement: '',
  acceptanceCriteria: '',
});

export const draftFromDefinition = (definition: KrDefinition): KrDraft => ({
  ...emptyKrDraft(),
  ...definition,
});

// Note lines hold one value each, so line breaks typed into a field become spaces.
export const oneLine = (value: string): string => value.replace(/\s+/g, ' ').trim();

/** Required fields still empty, in the order the panel asks for them. */
export const missingDraftFields = (draft: KrDraft): KrDraftField[] => {
  const missing: KrDraftField[] = [];
  if (!oneLine(draft.title)) missing.push('title');
  if (draft.type === 'acceptance') {
    if (!oneLine(draft.acceptanceCriteria)) missing.push('acceptanceCriteria');
    return missing;
  }
  if (!oneLine(draft.unit)) missing.push('unit');
  if (draft.baseline === null || !Number.isFinite(draft.baseline))
    missing.push('baseline');
  if (draft.target === null || !Number.isFinite(draft.target)) missing.push('target');
  if (!oneLine(draft.measurement)) missing.push('measurement');
  return missing;
};

/** The definition the note stores, or `undefined` while a required field is empty. */
export const definitionFromDraft = (draft: KrDraft): KrDefinition | undefined => {
  if (missingDraftFields(draft).length) return undefined;
  const title = oneLine(draft.title);
  if (draft.type === 'acceptance') {
    return {
      title,
      type: 'acceptance',
      acceptanceCriteria: oneLine(draft.acceptanceCriteria),
    };
  }
  return {
    title,
    type: 'number',
    unit: oneLine(draft.unit),
    baseline: draft.baseline!,
    comparison: draft.comparison,
    target: draft.target!,
    measurement: oneLine(draft.measurement),
  };
};

/** A fresh, never-reused key-result id, as the dialog creates them. */
export const newKeyResultId = (): string =>
  `KR-${BigInt(`0x${crypto.randomUUID().replaceAll('-', '')}`) + 1n}`;

/** The message for a refused review write, as the dialog words it. */
export const okrErrorMessage = (reason: string | undefined): string => {
  switch (reason) {
    case 'note_conflict':
      return T.F.NOTE.OKR.NOTE_CHANGED;
    case 'reset_required':
      return T.F.NOTE.OKR.RESET_REQUIRED;
    case 'outcome_unknown':
      return T.F.NOTE.OKR.PENDING_RESULT;
    case 'binding_busy':
      return T.F.NOTE.OKR.MAINTENANCE_BUSY;
    case 'upgrade_required':
      return T.F.NOTE.OKR.UPGRADE_DESKTOP;
    case 'invalid_fields':
      return T.F.NOTE.OKR.INVALID_FIELDS;
    default:
      return T.F.NOTE.OKR.ACTION_FAILED;
  }
};
