import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { SnackService } from '../../core/snack/snack.service';
import { T } from '../../t.const';
import { ProjectOkrAddTaskComponent } from './project-okr-add-task.component';
import { ProjectOkrService } from './project-okr.service';

describe('ProjectOkrAddTaskComponent', () => {
  let addTaskToKeyResult: jasmine.Spy;
  let snackOpen: jasmine.Spy;

  const render = (
    canManage: boolean,
  ): { host: HTMLElement; component: ProjectOkrAddTaskComponent } => {
    TestBed.configureTestingModule({
      imports: [ProjectOkrAddTaskComponent, TranslateModule.forRoot()],
      providers: [
        { provide: ProjectOkrService, useValue: { canManage, addTaskToKeyResult } },
        { provide: SnackService, useValue: { open: snackOpen } },
      ],
    });
    const fixture = TestBed.createComponent(ProjectOkrAddTaskComponent);
    fixture.componentRef.setInput('projectId', 'project');
    fixture.componentRef.setInput('keyResultId', 'KR-1');
    fixture.detectChanges();
    return { host: fixture.nativeElement, component: fixture.componentInstance };
  };
  const submit = (host: HTMLElement, title: string): void => {
    const input = host.querySelector('input')!;
    input.value = title;
    input.dispatchEvent(new Event('input'));
    host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  };

  beforeEach(() => {
    addTaskToKeyResult = jasmine.createSpy('addTaskToKeyResult');
    snackOpen = jasmine.createSpy('open');
  });

  it('creates a linked task and clears the field', () => {
    addTaskToKeyResult.and.returnValue(true);
    const { host, component } = render(true);
    submit(host, '  Profile sync writes ');
    expect(addTaskToKeyResult).toHaveBeenCalledOnceWith(
      'project',
      'KR-1',
      'Profile sync writes',
    );
    expect(component.title()).toBe('');
    expect(snackOpen).not.toHaveBeenCalled();
  });

  it('keeps the title and explains a refused task', () => {
    addTaskToKeyResult.and.returnValue(false);
    const { host, component } = render(true);
    submit(host, 'Fix it +otherProject');
    expect(component.title()).toBe('Fix it +otherProject');
    expect(snackOpen).toHaveBeenCalledOnceWith({
      type: 'ERROR',
      msg: T.F.NOTE.OKR.TASK_PROJECT_REQUIRED,
    });
  });

  it('ignores an empty title', () => {
    const { host } = render(true);
    submit(host, '   ');
    expect(addTaskToKeyResult).not.toHaveBeenCalled();
  });

  it('puts the caret in the field from a click anywhere on the row', () => {
    const { host } = render(true);
    host.querySelector<HTMLElement>('mat-icon')!.click();
    expect(document.activeElement).toBe(host.querySelector('input'));
  });

  it('offers a submit arrow once there is a title', () => {
    addTaskToKeyResult.and.returnValue(true);
    TestBed.configureTestingModule({
      imports: [ProjectOkrAddTaskComponent, TranslateModule.forRoot()],
      providers: [
        { provide: ProjectOkrService, useValue: { canManage: true, addTaskToKeyResult } },
        { provide: SnackService, useValue: { open: snackOpen } },
      ],
    });
    const fixture = TestBed.createComponent(ProjectOkrAddTaskComponent);
    fixture.componentRef.setInput('projectId', 'project');
    fixture.componentRef.setInput('keyResultId', 'KR-1');
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelector('.submit-btn')).toBeNull();
    const input = host.querySelector('input')!;
    input.value = 'Rig the model';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('.submit-btn')!.click();
    expect(addTaskToKeyResult).toHaveBeenCalledOnceWith(
      'project',
      'KR-1',
      'Rig the model',
    );
  });

  it('renders nothing without the designated desktop', () => {
    expect(render(false).host.querySelector('form')).toBeNull();
  });
});
