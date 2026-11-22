import {
  hideNonTaskSidePanelContent,
  showOkrPanel,
  toggleShowNotes,
} from './layout.actions';
import { INITIAL_LAYOUT_STATE, layoutReducer } from './layout.reducer';

describe('layoutReducer: goals-and-results panel', () => {
  it('shows the OKR panel in place of the other side-panel contents', () => {
    const withNotes = layoutReducer(INITIAL_LAYOUT_STATE, toggleShowNotes());
    const state = layoutReducer(withNotes, showOkrPanel());
    expect(state.isShowOkrPanel).toBeTrue();
    expect(state.isShowNotes).toBeFalse();
  });

  it('hides it with the other non-task contents, and when Notes opens', () => {
    const open = layoutReducer(INITIAL_LAYOUT_STATE, showOkrPanel());
    expect(layoutReducer(open, hideNonTaskSidePanelContent()).isShowOkrPanel).toBeFalse();
    expect(layoutReducer(open, toggleShowNotes()).isShowOkrPanel).toBeFalse();
  });
});
