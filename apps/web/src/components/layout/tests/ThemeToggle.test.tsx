import { beforeEach, describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithClient } from '@/test/test-utils';
import { DEFAULT_PREFERENCES, usePreferencesStore } from '@/store/preferences-store';
import { ThemeToggle } from '../ThemeToggle';

describe('ThemeToggle', () => {
  beforeEach(() => {
    localStorage.clear();
    usePreferencesStore.setState(DEFAULT_PREFERENCES);
  });

  it('switches between dark and light themes', async () => {
    const user = userEvent.setup();
    renderWithClient(<ThemeToggle />);

    await user.click(screen.getByRole('button', { name: 'Switch to light theme' }));

    expect(usePreferencesStore.getState().theme).toBe('light');

    await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }));

    expect(usePreferencesStore.getState().theme).toBe('dark');
  });
});
