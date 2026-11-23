import { MatDialog } from '@angular/material/dialog';

/**
 * Opens the Goals and results dialog, loading it on first use. `noteId` picks
 * the goal it shows first; without it, the project's first goal.
 */
export const openProjectOkrDialog = async (
  matDialog: MatDialog,
  project: { id: string; title: string },
  noteId?: string,
): Promise<void> => {
  const { ProjectOkrDialogComponent } = await import('./project-okr-dialog.component');
  matDialog.open(ProjectOkrDialogComponent, {
    data: { projectId: project.id, title: project.title, noteId },
    width: '44rem',
    maxWidth: 'calc(100vw - 2rem)',
    restoreFocus: true,
  });
};
