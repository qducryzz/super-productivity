export interface ReviewBinding {
  readonly projectId: string;
  readonly noteId: string;
}

export type ProjectOkrMaintenanceRequest = ReviewBinding &
  (
    | { readonly action: 'inspect' | 'pause' }
    | {
        readonly action: 'approve';
        readonly expectedContent: string;
        readonly expectedPendingId?: string;
      }
  );

export interface ProjectOkrMaintenanceResult {
  readonly status:
    | 'ready'
    | 'paused'
    | 'unregistered'
    | 'approved'
    | 'blocked'
    | 'outcome_unknown';
  readonly reason?: string;
  readonly pendingId?: string;
}
