import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { ProjectOkrAddBarComponent } from './project-okr-add-bar.component';
import { ProjectOkrPanelService } from './project-okr-panel.service';
import { ProjectOkrService } from './project-okr.service';

describe('ProjectOkrAddBarComponent', () => {
  let open: jasmine.Spy;

  const render = (
    canManage = true,
  ): { host: HTMLElement; component: ProjectOkrAddBarComponent } => {
    open = jasmine.createSpy('open');
    TestBed.configureTestingModule({
      imports: [ProjectOkrAddBarComponent, TranslateModule.forRoot()],
      providers: [
        { provide: ProjectOkrPanelService, useValue: { open } },
        { provide: ProjectOkrService, useValue: { canManage } },
      ],
    });
    const fixture = TestBed.createComponent(ProjectOkrAddBarComponent);
    fixture.componentRef.setInput('projectId', 'project');
    fixture.componentRef.setInput('noteId', 'note');
    fixture.detectChanges();
    return { host: fixture.nativeElement, component: fixture.componentInstance };
  };

  it('shows what the line means and what the panel will still ask for', () => {
    const { component } = render();
    component.line.set('Cut checkout errors from 4% to 1%');
    expect(component.draft()?.type).toBe('number');
    expect(component.stillNeeded()).toEqual(['measurement']);
    component.line.set('Grow users from 120 to 300');
    expect(component.stillNeeded()).toEqual(['unit', 'measurement']);
  });

  it('opens the draft in the detail panel and clears the line', () => {
    const { host, component } = render();
    component.line.set('Restore drill passes');
    host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(open).toHaveBeenCalledOnceWith({
      kind: 'draft',
      projectId: 'project',
      noteId: 'note',
      draft: jasmine.objectContaining({
        type: 'acceptance',
        title: 'Restore drill passes',
      }),
    });
    expect(component.line()).toBe('');
  });

  it('tells its host when it was used, or left empty', () => {
    const { host, component } = render();
    const closed = jasmine.createSpy('closed');
    component.closed.subscribe(closed);
    const form = host.querySelector('form')!;
    component.line.set('Restore drill passes');
    form.dispatchEvent(new FocusEvent('focusout'));
    expect(closed).not.toHaveBeenCalled();
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(closed).toHaveBeenCalledTimes(1);
    form.dispatchEvent(new FocusEvent('focusout'));
    expect(closed).toHaveBeenCalledTimes(2);
  });

  it('does nothing for an empty line', () => {
    const { host } = render();
    host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(open).not.toHaveBeenCalled();
  });

  it('is absent without the designated desktop', () => {
    expect(render(false).host.querySelector('form')).toBeNull();
  });
});
