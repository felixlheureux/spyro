import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_PREFERENCES, usePreferencesStore } from '@/store/preferences-store';
import { MapLegend } from '../MapLegend';

const counts = { normal: 3, inactive: 1, info: 1, warning: 0, critical: 2 };

function renderLegend(props: Partial<Parameters<typeof MapLegend>[0]> = {}) {
  const allProps = {
    activeSensorCount: 6,
    sensorCount: 7,
    stateCounts: counts,
    isSensorsLoading: false,
    hasFire: false,
    hasIgnitionCell: false,
    ...props,
  };
  const view = render(<MapLegend {...allProps} />);
  return {
    ...view,
    update: (next: Partial<typeof allProps>) =>
      view.rerender(<MapLegend {...allProps} {...next} />),
  };
}

describe('MapLegend', () => {
  beforeEach(() => {
    localStorage.clear();
    usePreferencesStore.setState(DEFAULT_PREFERENCES);
  });

  it('shows how many sensors each marker colour covers', () => {
    renderLegend();

    const legend = screen.getByRole('group', { name: 'Map layers' });
    expect(within(legend).getByText('6/7 active')).toBeInTheDocument();
    expect(within(legend).getByText('Normal (3)')).toBeInTheDocument();
    expect(within(legend).getByText('Inactive (1)')).toBeInTheDocument();
    expect(within(legend).getByText('Info (1)')).toBeInTheDocument();
    expect(within(legend).getByText('Warning (0)')).toBeInTheDocument();
    expect(within(legend).getByText('Critical (2)')).toBeInTheDocument();
    expect(within(legend).getByText('[-74.53, 46.18] to [-74.47, 46.22]')).toBeInTheDocument();
  });

  it('shows fire entries only while a fire is displayed', () => {
    const { update } = renderLegend();
    expect(screen.queryByRole('group', { name: 'Fire legend' })).not.toBeInTheDocument();

    update({ hasFire: true, hasIgnitionCell: true });

    const fire = screen.getByRole('group', { name: 'Fire legend' });
    expect(within(fire).getByText('Burning')).toBeInTheDocument();
    expect(within(fire).getByText('Ignition cell')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Fire' })).toBeChecked();
  });

  it('toggles layers and remembers them', async () => {
    const user = userEvent.setup();
    renderLegend({ hasFire: true });

    await user.click(screen.getByRole('checkbox', { name: 'Fire' }));

    expect(usePreferencesStore.getState().layers).toEqual({
      sensors: true,
      fire: false,
      zone: true,
    });
    expect(screen.getByRole('checkbox', { name: 'Fire' })).not.toBeChecked();
  });

  it('collapses to a chip and draws attention when a fire appears meanwhile', async () => {
    const user = userEvent.setup();
    const { update } = renderLegend();

    await user.click(screen.getByRole('button', { name: 'Collapse layers' }));
    const chip = screen.getByRole('button', { name: /layers/i });
    expect(chip).toHaveAttribute('aria-expanded', 'false');
    expect(chip).not.toHaveAttribute('data-attention');

    update({ hasFire: true });
    expect(screen.getByRole('button', { name: /layers/i })).toHaveAttribute('data-attention');

    await user.click(screen.getByRole('button', { name: /layers/i }));
    expect(screen.getByRole('group', { name: 'Fire legend' })).toBeInTheDocument();
    expect(usePreferencesStore.getState().legendOpen).toBe(true);
  });
});
