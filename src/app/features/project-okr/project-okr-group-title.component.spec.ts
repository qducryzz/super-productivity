import { TestBed } from '@angular/core/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { EMPTY } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';
import {
  parseReview,
  saveReviewDefinition,
} from '../../../../electron/shared-with-frontend/project-okr-format.mjs';
import { SnackService } from '../../core/snack/snack.service';
import { Note } from '../note/note.model';
import { selectAllNotes } from '../note/store/note.reducer';
import { MentionConfigService } from '../tasks/mention-config.service';
import { ProjectOkrEditorService } from './project-okr-editor.service';
import { ProjectOkrGroupTitleComponent } from './project-okr-group-title.component';
import { ProjectOkrService } from './project-okr.service';

describe('ProjectOkrGroupTitleComponent', () => {
  const note: Note = {
    id: 'note',
    projectId: 'project',
    content: saveReviewDefinition(null, 'Goal', [
      {
        krId: 'KR-1',
        definition: {
          type: 'acceptance',
          title: 'Restore works',
          acceptanceCriteria: 'Drill',
        },
      },
    ]),
    created: 1,
    modified: 1,
    isPinnedToToday: false,
  };
  const [keyResult] = parseReview(note.content).keyResults;
  let saveKeyResult: jasmine.Spy;
  let snackOpen: jasmine.Spy;

  const render = (canManage: boolean): ProjectOkrGroupTitleComponent => {
    saveKeyResult = jasmine.createSpy('saveKeyResult').and.resolveTo(undefined);
    snackOpen = jasmine.createSpy('open');
    TestBed.configureTestingModule({
      imports: [ProjectOkrGroupTitleComponent, TranslateModule.forRoot()],
      providers: [
        provideMockStore({ selectors: [{ selector: selectAllNotes, value: [note] }] }),
        { provide: ProjectOkrEditorService, useValue: { saveKeyResult } },
        { provide: ProjectOkrService, useValue: { canManage } },
        { provide: SnackService, useValue: { open: snackOpen } },
        { provide: MentionConfigService, useValue: { mentionConfig$: EMPTY } },
      ],
    });
    const fixture = TestBed.createComponent(ProjectOkrGroupTitleComponent);
    fixture.componentRef.setInput('keyResult', keyResult);
    fixture.componentRef.setInput('projectId', 'project');
    fixture.detectChanges();
    return fixture.componentInstance;
  };

  it('saves a rename as a definition change', async () => {
    const component = render(true);
    await component.rename('Restore passes', true);
    expect(saveKeyResult).toHaveBeenCalledOnceWith(note, 'KR-1', {
      title: 'Restore passes',
      type: 'acceptance',
      acceptanceCriteria: 'Drill',
    });
  });

  it('ignores an unchanged or empty title', async () => {
    const component = render(true);
    await component.rename('Restore works', false);
    await component.rename('   ', true);
    expect(saveKeyResult).not.toHaveBeenCalled();
  });

  it('reports a refused rename', async () => {
    const component = render(true);
    saveKeyResult.and.resolveTo('note_conflict');
    await component.rename('Restore passes', true);
    expect(snackOpen).toHaveBeenCalledTimes(1);
  });

  it('keeps header clicks folding the group when read-only', () => {
    const component = render(false);
    const click = new MouseEvent('click', { cancelable: true });
    component.onClick(click);
    expect(click.defaultPrevented).toBeFalse();
  });
});
