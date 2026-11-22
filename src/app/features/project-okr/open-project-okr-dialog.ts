import { MatDialog } from '@angular/material/dialog';

/** Opens the Goals and results dialog, loading it on first use. */
export const openProjectOkrDialog = async (
  matDialog: MatDialog,
  project: { id: string; title: string },
): Promise<void> => {
  const { ProjectOkrDialogComponent } = await import('./project-okr-dialog.component');
  matDialog.open(ProjectOkrDialogComponent, {
    data: { projectId: project.id, title: project.title },
    width: '44rem',
    maxWidth: 'calc(100vw - 2rem)',
    restoreFocus: true,
  });
};
