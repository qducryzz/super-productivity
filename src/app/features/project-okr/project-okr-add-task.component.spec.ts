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
