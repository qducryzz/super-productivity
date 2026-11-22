import type {
  ProjectOkrMaintenanceResult,
  ReviewBinding,
} from '../../electron/shared-with-frontend/project-okr-maintenance.model';

interface MaintenanceContext {
  directory: string;
  rest: { get: (noteId: string) => Promise<{ status: number; body: unknown }> };
}

export function inspectMaintenance(
  input: ReviewBinding,
  context: MaintenanceContext,
): Promise<ProjectOkrMaintenanceResult>;
export function pauseMaintenance(
  input: ReviewBinding,
  context: MaintenanceContext,
): Promise<ProjectOkrMaintenanceResult>;
export function authorize(
  input: ReviewBinding,
  context: MaintenanceContext,
  confirm: (review: {
    content: string;
    mustReset: string[];
    pending: boolean;
    pendingId?: string;
  }) => boolean,
): Promise<ProjectOkrMaintenanceResult>;
