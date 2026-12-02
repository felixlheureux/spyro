import { describe, expect, it } from 'vitest';
import { cn } from '../lib/utils';

describe('Frontend cn() utility', () => {
  it('merges class names correctly', () => {
    const isHidden = false;
    const result = cn('font-bold', 'text-red-500', isHidden && 'hidden', undefined, null, 'p-4');
    expect(result).toBe('font-bold text-red-500 p-4');
  });

  it('resolves conflicting tailwind classes', () => {
    const result = cn('p-2', 'p-4');
    expect(result).toBe('p-4');
  });
});
