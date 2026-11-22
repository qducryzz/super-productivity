import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { TranslateModule } from '@ngx-translate/core';
import {
  parseReview,
  saveManualProgress,
  saveReviewDefinition,
} from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import { ProjectService } from '../project/project.service';
import { ProjectOkrService } from './project-okr.service';
import { ProjectOkrViewHeaderComponent } from './project-okr-view-header.component';
import { type ProjectOkrView } from './project-okr-view.util';

describe('ProjectOkrViewHeaderComponent', () => {
  const definition = saveReviewDefinition(null, 'Reliable core flow', [
    {
      krId: 'KR-1',
      definition: { type: 'acceptance', title: 'A', acceptanceCriteria: 'a' },
    },
    {
      krId: 'KR-2',
      definition: { type: 'acceptance', title: 'B', acceptanceCriteria: 'b' },
    },
  ]);
  const content = saveManualProgress(
    definition,
    parseReview(definition, { allowDraft: true }),
    'KR-1',
    {
      krId: 'KR-1',
      observation: { status: 'met' },
      verifiedAt: '2026-11-20T10:00:00+08:00',
      evidence: [{ label: 'Drill', ref: 'run:1' }],
      explanation: 'Passed.',
    },
  );
  const view: ProjectOkrView = {
    projectId: 'project',
    noteId: 'note',
    objective: 'Reliable core flow',
    keyResults: parseReview(content, { allowDraft: true }).keyResults,
  };
  let dialogOpen: jasmine.Spy;

  const render = (): {
    host: HTMLElement;
    component: ProjectOkrViewHeaderComponent;
  } => {
    TestBed.configureTestingModule({
      imports: [ProjectOkrViewHeaderComponent, TranslateModule.forRoot()],
      providers: [
        { provide: MatDialog, useValue: { open: dialogOpen } },
        {
          provide: ProjectService,
          useValue: { list: () => [{ id: 'project', title: 'Core flow' }] },
        },
        { provide: ProjectOkrService, useValue: { canManage: true } },
      ],
    });
    const fixture = TestBed.createComponent(ProjectOkrViewHeaderComponent);
    fixture.componentRef.setInput('view', view);
    fixture.componentRef.setInput('projectId', 'project');
    fixture.detectChanges();
    return { host: fixture.nativeElement, component: fixture.componentInstance };
  };

  beforeEach(() => {
    dialogOpen = jasmine.createSpy('open');
  });

  it('shows the goal and counts only verified, met key results', () => {
    const { host, component } = render();
    expect(host.querySelector('.goal-text')?.textContent).toContain('Reliable core flow');
    expect(component.metCount()).toBe(1);
  });

  it('opens the goals and results dialog for the project', async () => {
    await render().component.openDialog();
    expect(dialogOpen).toHaveBeenCalledOnceWith(
      jasmine.anything(),
      jasmine.objectContaining({ data: { projectId: 'project', title: 'Core flow' } }),
    );
  });
});
