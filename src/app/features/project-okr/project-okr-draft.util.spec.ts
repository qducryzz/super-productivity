import {
  definitionFromDraft,
  draftFromDefinition,
  emptyKrDraft,
  missingDraftFields,
  newKeyResultId,
  okrErrorMessage,
  oneLine,
} from './project-okr-draft.util';
import { T } from '../../t.const';

describe('project-okr-draft.util', () => {
  it('lists the required fields a new numeric or acceptance draft still needs', () => {
    expect(missingDraftFields(emptyKrDraft())).toEqual([
      'title',
      'unit',
      'baseline',
      'target',
      'measurement',
    ]);
    expect(missingDraftFields({ ...emptyKrDraft(), type: 'acceptance' })).toEqual([
      'title',
      'acceptanceCriteria',
    ]);
    expect(missingDraftFields({ ...emptyKrDraft(), baseline: 0, target: 0 })).toEqual([
      'title',
      'unit',
      'measurement',
    ]);
  });

  it('turns a complete draft into one-line fields of the right type', () => {
    expect(definitionFromDraft(emptyKrDraft())).toBeUndefined();
    expect(
      definitionFromDraft({
        ...emptyKrDraft(),
        title: ' Cut errors ',
        unit: '%',
        baseline: 4,
        comparison: 'lte',
        target: 1,
        measurement: 'Failed share\nof the suite',
        acceptanceCriteria: 'ignored for numbers',
      }),
    ).toEqual({
      title: 'Cut errors',
      type: 'number',
      unit: '%',
      baseline: 4,
      comparison: 'lte',
      target: 1,
      measurement: 'Failed share of the suite',
    });
    expect(
      definitionFromDraft({
        ...emptyKrDraft(),
        type: 'acceptance',
        title: 'Restore works',
        acceptanceCriteria: 'Drill passes',
      }),
    ).toEqual({
      title: 'Restore works',
      type: 'acceptance',
      acceptanceCriteria: 'Drill passes',
    });
  });

  it('round-trips a stored definition', () => {
    const definition = {
      title: 'Restore works',
      type: 'acceptance' as const,
      acceptanceCriteria: 'Drill passes',
    };
    expect(definitionFromDraft(draftFromDefinition(definition))).toEqual(definition);
  });

  it('collapses whitespace and line breaks without touching letters', () => {
    expect(oneLine('  A safer\n offline   workflow ')).toBe('A safer offline workflow');
  });

  it('creates distinct key-result ids', () => {
    const first = newKeyResultId();
    expect(first).toMatch(/^KR-\d+$/);
    expect(newKeyResultId()).not.toBe(first);
  });

  it('words refusals like the dialog', () => {
    expect(okrErrorMessage('note_conflict')).toBe(T.F.NOTE.OKR.NOTE_CHANGED);
    expect(okrErrorMessage('invalid_fields')).toBe(T.F.NOTE.OKR.INVALID_FIELDS);
    expect(okrErrorMessage('something_else')).toBe(T.F.NOTE.OKR.ACTION_FAILED);
  });
});
