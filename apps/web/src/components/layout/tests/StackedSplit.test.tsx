import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  DEFAULT_PREFERENCES,
  SENSOR_LIST_HEIGHT,
  usePreferencesStore,
} from '@/store/preferences-store';
import { StackedSplit } from '../StackedSplit';

const handle = () => screen.getByRole('separator', { name: 'Resize sensor list' });
const height = () => usePreferencesStore.getState().sensorListHeight;

describe('StackedSplit', () => {
  beforeEach(() => {
    localStorage.clear();
    usePreferencesStore.setState(DEFAULT_PREFERENCES);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives the whole height to the list when nothing is shown below', () => {
    render(<StackedSplit top={<p>list</p>} bottom={null} />);

    expect(screen.getByText('list')).toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('uses the saved height, about 7 rows by default', () => {
    render(<StackedSplit top={<p>list</p>} bottom={<p>details</p>} />);

    expect(handle()).toHaveAttribute('aria-valuenow', String(SENSOR_LIST_HEIGHT.default));
  });

  it('resizes by dragging and saves the height on release, within bounds', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 100, 300, 1000),
    );
    render(<StackedSplit top={<p>list</p>} bottom={<p>details</p>} />);

    fireEvent.pointerDown(handle(), { clientY: 400, pointerId: 1 });
    fireEvent.pointerMove(handle(), { clientY: 500, pointerId: 1 });
    expect(handle()).toHaveAttribute('aria-valuenow', '400');
    expect(height()).toBe(SENSOR_LIST_HEIGHT.default);

    fireEvent.pointerUp(handle(), { clientY: 500, pointerId: 1 });
    expect(height()).toBe(400);

    fireEvent.pointerDown(handle(), { clientY: 500, pointerId: 1 });
    fireEvent.pointerMove(handle(), { clientY: 120, pointerId: 1 });
    fireEvent.pointerUp(handle(), { clientY: 120, pointerId: 1 });
    expect(height()).toBe(SENSOR_LIST_HEIGHT.min);
  });

  it('resizes with the keyboard and resets on double-click', async () => {
    const user = userEvent.setup();
    render(<StackedSplit top={<p>list</p>} bottom={<p>details</p>} />);

    handle().focus();
    await user.keyboard('{ArrowDown}');
    expect(height()).toBe(SENSOR_LIST_HEIGHT.default + 28);

    await user.keyboard('{Home}');
    expect(height()).toBe(SENSOR_LIST_HEIGHT.min);

    await user.dblClick(handle());
    expect(height()).toBe(SENSOR_LIST_HEIGHT.default);
  });
});
