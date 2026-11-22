import { emptyKrDraft } from './project-okr-draft.util';
import { parseKeyResultQuickAdd } from './project-okr-quick-add.util';

describe('parseKeyResultQuickAdd', () => {
  it('reads "from … to …" as a numeric result, direction from the numbers', () => {
    expect(parseKeyResultQuickAdd('Cut checkout errors from 4% to 1%')).toEqual({
      ...emptyKrDraft(),
      title: 'Cut checkout errors',
      type: 'number',
      baseline: 4,
      target: 1,
      unit: '%',
      comparison: 'lte',
    });
    expect(parseKeyResultQuickAdd('Grow weekly users from 120 to 300')).toEqual(
      jasmine.objectContaining({
        baseline: 120,
        target: 300,
        unit: '',
        comparison: 'gte',
      }),
    );
  });

  it('honours an explicit comparison and a spaced unit', () => {
    expect(parseKeyResultQuickAdd('Keep p95 latency from 1400 ms to <= 800 ms')).toEqual(
      jasmine.objectContaining({
        title: 'Keep p95 latency',
        baseline: 1400,
        target: 800,
        unit: 'ms',
        comparison: 'lte',
      }),
    );
    expect(parseKeyResultQuickAdd('Hold uptime from 99 % to >= 99 %')).toEqual(
      jasmine.objectContaining({ comparison: 'gte', unit: '%' }),
    );
  });

  it('reads any other line as an acceptance result', () => {
    expect(parseKeyResultQuickAdd('  Restore   drill passes ')).toEqual({
      ...emptyKrDraft(),
      type: 'acceptance',
      title: 'Restore drill passes',
    });
    // No title before "from": not numeric.
    expect(parseKeyResultQuickAdd('from 1 to 2')?.type).toBe('acceptance');
  });

  it('ignores blank input', () => {
    expect(parseKeyResultQuickAdd('   ')).toBeNull();
  });
});
