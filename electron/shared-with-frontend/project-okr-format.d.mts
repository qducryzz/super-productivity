export type KrDefinition =
  | {
      title: string;
      type: 'number';
      unit: string;
      baseline: number;
      comparison: 'gte' | 'lte';
      target: number;
      measurement: string;
    }
  | { title: string; type: 'acceptance'; acceptanceCriteria: string };

export interface KrDefinitionEntry {
  krId: string;
  definition: KrDefinition;
}

export interface KrEvidence {
  label: string;
  ref: string;
}

export interface KrProgress {
  value?: number | null;
  status?: 'met' | 'not_met' | 'unverified';
  previous:
    | { value: number | null }
    | { status: 'met' | 'not_met' | 'unverified' }
    | null;
  verifiedAt: string | null;
  explanation: string | null;
  evidence: KrEvidence[];
}

export interface KrUpdate {
  krId: string;
  observation: { value: number } | { status: 'met' | 'not_met' };
  verifiedAt: string;
  evidence: KrEvidence[];
  explanation: string;
}

interface ReviewSection {
  readonly start: number;
  readonly end: number;
  readonly eol: string;
  readonly body: string;
  readonly fullText: string;
  readonly markerStart: number;
  readonly markerEnd: number;
}

export interface ProjectReview {
  readonly objective: string;
  readonly keyResults: readonly (KrDefinitionEntry & { progress: KrProgress })[];
  readonly humanNotes: string;
  readonly definitionSection: ReviewSection;
  readonly progressSections: ReadonlyMap<string, ReviewSection>;
  readonly metrics: Readonly<Record<string, string>>;
}

export class ReviewError extends Error {
  readonly reason: string;
  constructor(reason: string);
}

export function parseReview(
  content: string,
  options?: { allowDraft: boolean },
): ProjectReview;
export function saveReviewDefinition(
  content: string | null,
  objective: string,
  keyResults: readonly KrDefinitionEntry[],
): string;
export function readReviewRemarks(content: string, review: ProjectReview): string;
export function saveReviewRemarks(
  content: string,
  review: ProjectReview,
  remarks: string,
): string;
export function saveManualProgress(
  content: string,
  review: ProjectReview,
  krId: string,
  entry: KrUpdate | null,
): string;
export function resetReviewProgress(content: string, review: ProjectReview): string;
