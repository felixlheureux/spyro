import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { FireSimulationBanner } from '../FireSimulationBanner';

describe('FireSimulationBanner', () => {
  it('marks the affected territory percentage unavailable without grid data', () => {
    render(
      <FireSimulationBanner
        status="active"
        counts={{ burning: 1, burned: 0, total: 1, affectedPercentage: null }}
      />,
    );

    const banner = screen.getByRole('region', { name: 'Simulation status' });
    const details = within(banner).getByRole('button', { name: 'Simulation details' });
    expect(details).toHaveAttribute('aria-expanded', 'false');
    expect(within(banner).queryByText('N/A')).not.toBeInTheDocument();
    fireEvent.click(details);
    expect(details).toHaveAttribute('aria-expanded', 'true');
    expect(within(banner).getByText('N/A')).toHaveAttribute(
      'aria-label',
      'Affected territory unavailable',
    );
    fireEvent.click(details);
    expect(details).toHaveAttribute('aria-expanded', 'false');
  });
});
