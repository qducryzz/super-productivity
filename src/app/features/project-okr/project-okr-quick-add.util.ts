import { emptyKrDraft, type KrDraft } from './project-okr-draft.util';

// "<title> from <baseline>[unit] to [<=|>=]<target>[unit]"; a unit starts with
// a non-digit, so "4%" and "1400 ms" both read.
const NUMERIC =
  /^(.*?)\s+from\s+(-?\d+(?:\.\d+)?)\s*([^\s\d][^\s]*)?\s+to\s+(<=|>=|≤|≥)?\s*(-?\d+(?:\.\d+)?)\s*([^\s\d][^\s]*)?\s*$/i;

/**
 * Reads one line typed into the add-key-result bar as a draft:
 * `Cut checkout errors from 4% to 1%` is numeric (baseline 4, target 1, unit %,
 * "at most" because the target is lower, unless `<=` or `>=` says otherwise);
 * any other text is an acceptance result titled with it. `null` for blank
 * input. The fields the line cannot give stay empty for the panel to ask.
 */
export const parseKeyResultQuickAdd = (text: string): KrDraft | null => {
  const line = text.replace(/\s+/g, ' ').trim();
  if (!line) return null;
  const match = NUMERIC.exec(line);
  if (match && match[1].trim()) {
    const baseline = Number(match[2]);
    const target = Number(match[5]);
    const explicit = match[4];
    return {
      ...emptyKrDraft(),
      title: match[1].trim(),
      type: 'number',
      baseline,
      target,
      unit: (match[3] ?? match[6] ?? '').trim(),
      comparison: explicit
        ? /[<≤]/.test(explicit)
          ? 'lte'
          : 'gte'
        : target < baseline
          ? 'lte'
          : 'gte',
    };
  }
  return { ...emptyKrDraft(), type: 'acceptance', title: line };
};
