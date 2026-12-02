import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_PREFERENCES, PANEL_WIDTH, usePreferencesStore } from '@/store/preferences-store';
import { SidePanel } from '../SidePanel';

const panel = () => screen.getByRole('complementary', { name: 'Monitoring panel' });
const handle = () => screen.getByRole('separator', { name: 'Resize panel' });

describe('SidePanel', () => {
  beforeEach(() => {
    localStorage.clear();
    usePreferencesStore.setState(DEFAULT_PREFERENCES);
  });

  it('uses the saved width regardless of its content', () => {
    usePreferencesStore.setState({ panelWidth: 420 });

    render(
      <SidePanel label="Monitoring panel">
        <p>content</p>
      </SidePanel>,
    );

    expect(panel()).toHaveStyle({ width: '420px' });
    expect(handle()).toHaveAttribute('aria-valuenow', '420');
  });

  it('resizes by dragging and saves the width on release', () => {
    render(<SidePanel label="Monitoring panel">content</SidePanel>);

    fireEvent.pointerDown(handle(), { clientX: 340, pointerId: 1 });
    fireEvent.pointerMove(handle(), { clientX: 500, pointerId: 1 });

    expect(panel()).toHaveStyle({ width: '500px' });
    expect(usePreferencesStore.getState().panelWidth).toBe(PANEL_WIDTH.default);

    fireEvent.pointerUp(handle(), { clientX: 500, pointerId: 1 });

    expect(usePreferencesStore.getState().panelWidth).toBe(500);
  });

  it('keeps a dragged width within bounds', () => {
    render(<SidePanel label="Monitoring panel">content</SidePanel>);

    fireEvent.pointerDown(handle(), { clientX: 340, pointerId: 1 });
    fireEvent.pointerMove(handle(), { clientX: 50, pointerId: 1 });
    fireEvent.pointerUp(handle(), { clientX: 50, pointerId: 1 });

    expect(usePreferencesStore.getState().panelWidth).toBe(PANEL_WIDTH.min);
  });

  it('resizes with the keyboard and resets on double-click', async () => {
    const user = userEvent.setup();
    render(<SidePanel label="Monitoring panel">content</SidePanel>);

    handle().focus();
    await user.keyboard('{ArrowRight}');
    expect(usePreferencesStore.getState().panelWidth).toBe(PANEL_WIDTH.default + 16);

    await user.keyboard('{End}');
    expect(usePreferencesStore.getState().panelWidth).toBe(PANEL_WIDTH.max);

    await user.dblClick(handle());
    expect(usePreferencesStore.getState().panelWidth).toBe(PANEL_WIDTH.default);
  });
});
