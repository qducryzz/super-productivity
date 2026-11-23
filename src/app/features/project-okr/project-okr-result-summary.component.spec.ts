import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { TranslateModule } from '@ngx-translate/core';
import { SnackService } from '../../core/snack/snack.service';
import { T } from '../../t.const';
import { ProjectOkrActionsService } from './project-okr-actions.service';
import { ProjectOkrPanelService } from './project-okr-panel.service';
import { ProjectOkrResultSummaryComponent } from './project-okr-result-summary.component';
import type { ProjectOkrKeyResult } from './project-okr-view.util';
import { ProjectOkrService } from './project-okr.service';

describe('ProjectOkrResultSummaryComponent', () => {
  const keyResult = {
    krId: 'KR-1',
    definition: {
      type: 'acceptance',
      title: 'Restore works',
      acceptanceCriteria: 'Drill',
    },
    progress: { status: 'met', verifiedAt: '2026-11-01T00:00:00.000Z', evidence: [] },
  } as unknown as ProjectOkrKeyResult;
  let actions: jasmine.SpyObj<ProjectOkrActionsService>;
  let snack: jasmine.SpyObj<SnackService>;
  let panel: ProjectOkrPanelService;
  let fixture: ComponentFixture<ProjectOkrResultSummaryComponent>;

  const setup = (canManage: boolean): HTMLElement => {
    actions = jasmine.createSpyObj('ProjectOkrActionsService', [
      'resetResult',
      'removeKeyResult',
    ]);
    snack = jasmine.createSpyObj('SnackService', ['open']);
    TestBed.configureTestingModule({
      imports: [
        ProjectOkrResultSummaryComponent,
        TranslateModule.forRoot(),
        NoopAnimationsModule,
      ],
      providers: [
        provideMockStore(),
        { provide: ProjectOkrActionsService, useValue: actions },
        { provide: ProjectOkrService, useValue: { canManage } },
        { provide: SnackService, useValue: snack },
      ],
    });
    spyOn(TestBed.inject(MockStore), 'dispatch');
    panel = TestBed.inject(ProjectOkrPanelService);
    fixture = TestBed.createComponent(ProjectOkrResultSummaryComponent);
    fixture.componentRef.setInput('keyResult', keyResult);
    fixture.componentRef.setInput('projectId', 'project');
    fixture.componentRef.setInput('noteId', 'note');
    fixture.detectChanges();
    return fixture.nativeElement;
  };

  const rightClick = (el: HTMLElement): MouseEvent => {
    const ev = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 120,
      clientY: 80,
    });
    el.dispatchEvent(ev);
    fixture.detectChanges();
    return ev;
  };
  const menuItems = (): string[] =>
    Array.from(document.querySelectorAll('.mat-mdc-menu-panel [mat-menu-item]')).map(
      (el) => el.textContent?.trim() ?? '',
    );

  afterEach(() => fixture?.componentInstance['_menuTrigger']()?.closeMenu());

  it('opens the key-result menu at the pointer on a right-click', () => {
    const host = setup(true);
    expect(host.querySelector('button mat-icon')?.textContent).not.toBe('more_vert');
    const ev = rightClick(host);
    expect(ev.defaultPrevented).toBeTrue();
    expect(menuItems().length).toBe(3);
    const anchor = host.querySelector<HTMLElement>('.menu-anchor')!;
    expect(anchor.style.left).toBe('120px');
    expect(anchor.style.top).toBe('80px');
  });

  it('leaves the right-click alone off the designated desktop', () => {
    const host = setup(false);
    expect(host.querySelector('.menu-anchor')).toBeNull();
    expect(rightClick(host).defaultPrevented).toBeFalse();
    expect(menuItems()).toEqual([]);
  });

  it('moves a panel showing the removed key result to the goal', async () => {
    setup(true);
    panel.open({ kind: 'keyResult', projectId: 'project', noteId: 'note', krId: 'KR-1' });
    actions.removeKeyResult.and.callFake(async (_p, _n, _k, afterRemoved) => {
      afterRemoved?.();
      return { done: true };
    });
    await fixture.componentInstance.removeKeyResult();
    expect(actions.removeKeyResult).toHaveBeenCalledWith(
      'project',
      'note',
      'KR-1',
      jasmine.any(Function),
    );
    expect(panel.target()).toEqual({
      kind: 'goal',
      projectId: 'project',
      noteId: 'note',
    });
    expect(snack.open).not.toHaveBeenCalled();
  });

  it('explains a refused reset', async () => {
    setup(true);
    actions.resetResult.and.resolveTo({
      done: false,
      message: T.F.NOTE.OKR.NOTE_CHANGED,
    });
    await fixture.componentInstance.resetResult();
    expect(snack.open).toHaveBeenCalledOnceWith({
      type: 'ERROR',
      msg: T.F.NOTE.OKR.NOTE_CHANGED,
    });
  });
});
