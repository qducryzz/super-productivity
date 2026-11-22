import { TestBed } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { BehaviorSubject, of } from 'rxjs';
import {
  INITIAL_LAYOUT_STATE,
  LayoutState,
  selectLayoutFeatureState,
} from '../../core-ui/layout/store/layout.reducer';
import { TaskService } from '../tasks/task.service';
import { PanelContentService } from './panel-content.service';

describe('PanelContentService', () => {
  let selectedTask$: BehaviorSubject<{ id: string } | null>;
  let setLayout: (patch: Partial<LayoutState>) => void;
  let service: PanelContentService;

  beforeEach(() => {
    selectedTask$ = new BehaviorSubject<{ id: string } | null>(null);
    TestBed.configureTestingModule({
      providers: [
        provideMockStore(),
        {
          provide: TaskService,
          useValue: { selectedTask$, taskDetailPanelTargetPanel$: of(null) },
        },
      ],
    });
    const store = TestBed.inject(MockStore);
    const selector = store.overrideSelector(
      selectLayoutFeatureState,
      INITIAL_LAYOUT_STATE,
    );
    setLayout = (patch) => {
      selector.setResult({ ...INITIAL_LAYOUT_STATE, ...patch });
      store.refreshState();
    };
    service = TestBed.inject(PanelContentService);
  });

  it('shows the goals-and-results panel ahead of a selected task', () => {
    selectedTask$.next({ id: 'task' });
    expect(service.panelType()).toBe('TASK');
    setLayout({ isShowOkrPanel: true });
    expect(service.panelType()).toBe('OKR');
    expect(service.hasContent()).toBeTrue();
  });

  it('has content for the OKR panel alone', () => {
    expect(service.hasContent()).toBeFalse();
    setLayout({ isShowOkrPanel: true });
    expect(service.hasContent()).toBeTrue();
  });
});
