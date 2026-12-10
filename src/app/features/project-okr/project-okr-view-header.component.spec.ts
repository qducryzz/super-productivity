import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import {
  parseReview,
  saveManualProgress,
  saveReviewDefinition,
} from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import { TaskViewCustomizerService } from '../task-view-customizer/task-view-customizer.service';
import { ProjectOkrPanelService } from './project-okr-panel.service';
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
  let panelOpen: jasmine.Spy;
  let collapsed: ReturnType<typeof signal<string[]>>;
  let setGroupsExpanded: jasmine.Spy;

  const render = (): {
    host: HTMLElement;
    component: ProjectOkrViewHeaderComponent;
  } => {
    TestBed.configureTestingModule({
      imports: [ProjectOkrViewHeaderComponent, TranslateModule.forRoot()],
      providers: [
        { provide: ProjectOkrPanelService, useValue: { open: panelOpen } },
        { provide: ProjectOkrService, useValue: { canManage: true } },
        {
          provide: TaskViewCustomizerService,
          useValue: { collapsedGroupIds: collapsed, setGroupsExpanded },
        },
      ],
    });
    const fixture = TestBed.createComponent(ProjectOkrViewHeaderComponent);
    fixture.componentRef.setInput('view', view);
    fixture.componentRef.setInput('projectId', 'project');
    fixture.detectChanges();
    return { host: fixture.nativeElement, component: fixture.componentInstance };
  };

  beforeEach(() => {
    panelOpen = jasmine.createSpy('open');
    collapsed = signal<string[]>([]);
    setGroupsExpanded = jasmine.createSpy('setGroupsExpanded');
  });

  it('shows the goal and counts only verified, met key results', () => {
    const { host, component } = render();
    expect(host.querySelector('.goal-text')?.textContent).toContain('Reliable core flow');
    expect(component.metCount()).toBe(1);
  });

  it('opens the goal in the detail panel', () => {
    render().host.querySelector<HTMLElement>('button[mat-button]')!.click();
    expect(panelOpen).toHaveBeenCalledOnceWith({
      kind: 'goal',
      projectId: 'project',
      noteId: 'note',
    });
  });

  it('folds all of its key results when any is open, without opening the goal', () => {
    const { host } = render();
    host.querySelector<HTMLElement>('.fold-btn')!.click();
    expect(setGroupsExpanded).toHaveBeenCalledOnceWith(['note:KR-1', 'note:KR-2'], false);
    expect(panelOpen).not.toHaveBeenCalled();
  });

  it('asks for the add-key-result line from its +, without opening the goal', () => {
    const { host, component } = render();
    const asked = jasmine.createSpy('addKeyResult');
    component.addKeyResult.subscribe(asked);
    host.querySelector<HTMLElement>('.add-kr-btn')!.click();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(panelOpen).not.toHaveBeenCalled();
  });

  it('unfolds them when all are folded', () => {
    collapsed.set(['note:KR-1', 'note:KR-2']);
    render().host.querySelector<HTMLElement>('.fold-btn')!.click();
    expect(setGroupsExpanded).toHaveBeenCalledOnceWith(['note:KR-1', 'note:KR-2'], true);
  });
});
