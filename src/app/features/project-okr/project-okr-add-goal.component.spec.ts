import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { SnackService } from '../../core/snack/snack.service';
import { T } from '../../t.const';
import { ProjectOkrAddGoalComponent } from './project-okr-add-goal.component';
import { ProjectOkrEditorService } from './project-okr-editor.service';
import { ProjectOkrPanelService } from './project-okr-panel.service';
import { ProjectOkrService } from './project-okr.service';

describe('ProjectOkrAddGoalComponent', () => {
  let addGoal: jasmine.Spy;
  let open: jasmine.Spy;
  let snack: jasmine.Spy;

  const render = (
    canManage = true,
    isAlwaysOpen = false,
  ): {
    host: HTMLElement;
    component: ProjectOkrAddGoalComponent;
    detectChanges: () => void;
  } => {
    addGoal = jasmine.createSpy('addGoal');
    open = jasmine.createSpy('open');
    snack = jasmine.createSpy('snack');
    TestBed.configureTestingModule({
      imports: [ProjectOkrAddGoalComponent, TranslateModule.forRoot()],
      providers: [
        { provide: ProjectOkrService, useValue: { canManage } },
        { provide: ProjectOkrEditorService, useValue: { addGoal } },
        { provide: ProjectOkrPanelService, useValue: { open } },
        { provide: SnackService, useValue: { open: snack } },
      ],
    });
    const fixture = TestBed.createComponent(ProjectOkrAddGoalComponent);
    fixture.componentRef.setInput('projectId', 'project');
    fixture.componentRef.setInput('isAlwaysOpen', isAlwaysOpen);
    fixture.detectChanges();
    return {
      host: fixture.nativeElement,
      component: fixture.componentInstance,
      detectChanges: () => fixture.detectChanges(),
    };
  };

  it('is a small entry until used, then a focused line that folds back when left empty', () => {
    const { host, detectChanges } = render();
    expect(host.querySelector('form')).toBeNull();
    host.querySelector<HTMLElement>('.open-btn')!.click();
    detectChanges();
    const form = host.querySelector('form')!;
    expect(document.activeElement).toBe(form.querySelector('input'));
    form.dispatchEvent(new FocusEvent('focusout'));
    detectChanges();
    expect(host.querySelector('form')).toBeNull();
    expect(host.querySelector('.open-btn')).not.toBeNull();
  });

  it('keeps a line with text open', () => {
    const { host, component, detectChanges } = render();
    component.isOpen.set(true);
    component.title.set('Grow the community');
    detectChanges();
    host.querySelector('form')!.dispatchEvent(new FocusEvent('focusout'));
    detectChanges();
    expect(host.querySelector('form')).not.toBeNull();
  });

  it('shows the line from the start in a project without a goal', () => {
    const { host } = render(true, true);
    expect(host.querySelector('form')).not.toBeNull();
    expect(host.querySelector('.open-btn')).toBeNull();
  });

  it('adds the goal and opens it in the detail panel', async () => {
    const { component } = render();
    addGoal.and.resolveTo({ noteId: 'new-note' });
    component.title.set('Grow the community');
    await component.submit(new Event('submit'));
    expect(addGoal).toHaveBeenCalledOnceWith('project', 'Grow the community');
    expect(open).toHaveBeenCalledOnceWith({
      kind: 'goal',
      projectId: 'project',
      noteId: 'new-note',
    });
    expect(component.title()).toBe('');
  });

  it('keeps the line and says why when the goal is refused', async () => {
    const { component } = render();
    addGoal.and.resolveTo({ reason: 'note_conflict' });
    component.title.set('Grow the community');
    await component.submit(new Event('submit'));
    expect(open).not.toHaveBeenCalled();
    expect(component.title()).toBe('Grow the community');
    expect(snack).toHaveBeenCalledOnceWith({
      type: 'ERROR',
      msg: T.F.NOTE.OKR.NOTE_CHANGED,
    });
  });

  it('is absent off the designated desktop', () => {
    const { host } = render(false, true);
    expect(host.querySelector('form')).toBeNull();
    expect(host.querySelector('.open-btn')).toBeNull();
  });
});
