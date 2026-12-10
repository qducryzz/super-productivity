import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { ProjectOkrAddTaskTargetService } from './project-okr-add-task-target.service';
import { ProjectOkrAddTaskComponent } from './project-okr-add-task.component';

describe('ProjectOkrAddTaskComponent', () => {
  it('opens the regular add-task bar for its goal and key result', () => {
    const target = jasmine.createSpyObj<ProjectOkrAddTaskTargetService>(
      'ProjectOkrAddTaskTargetService',
      ['open'],
    );
    TestBed.configureTestingModule({
      imports: [ProjectOkrAddTaskComponent, TranslateModule.forRoot()],
      providers: [{ provide: ProjectOkrAddTaskTargetService, useValue: target }],
    });
    const fixture = TestBed.createComponent(ProjectOkrAddTaskComponent);
    fixture.componentRef.setInput('projectId', 'project');
    fixture.componentRef.setInput('noteId', 'note');
    fixture.componentRef.setInput('keyResultId', 'KR-2');
    fixture.detectChanges();

    (fixture.nativeElement as HTMLElement).querySelector('button')!.click();
    expect(target.open).toHaveBeenCalledOnceWith({
      projectId: 'project',
      noteId: 'note',
      krId: 'KR-2',
    });
  });
});

describe('ProjectOkrAddTaskComponent (compact)', () => {
  it('is a labelled + that does not toggle the heading it sits in', () => {
    const target = jasmine.createSpyObj<ProjectOkrAddTaskTargetService>(
      'ProjectOkrAddTaskTargetService',
      ['open'],
    );
    TestBed.configureTestingModule({
      imports: [ProjectOkrAddTaskComponent, TranslateModule.forRoot()],
      providers: [{ provide: ProjectOkrAddTaskTargetService, useValue: target }],
    });
    const fixture = TestBed.createComponent(ProjectOkrAddTaskComponent);
    fixture.componentRef.setInput('projectId', 'project');
    fixture.componentRef.setInput('noteId', 'note');
    fixture.componentRef.setInput('keyResultId', 'KR-1');
    fixture.componentRef.setInput('isCompact', true);
    fixture.detectChanges();

    const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
    expect(button.getAttribute('aria-label')).toBeTruthy();
    expect(button.textContent!.trim()).toBe('add');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    button.dispatchEvent(click);
    expect(click.defaultPrevented).toBeTrue();
    expect(target.open).toHaveBeenCalledOnceWith({
      projectId: 'project',
      noteId: 'note',
      krId: 'KR-1',
    });
  });
});
