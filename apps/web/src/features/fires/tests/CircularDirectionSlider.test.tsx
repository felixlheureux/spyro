import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CircularDirectionSlider } from '../CircularDirectionSlider';

describe('CircularDirectionSlider', () => {
  it('converts pointer positions to compass directions while dragging', () => {
    const onChange = vi.fn();
    render(<CircularDirectionSlider value={0} disabled={false} onChange={onChange} />);
    const slider = screen.getByRole('slider', { name: 'Wind direction (degrees from north)' });
    Object.defineProperty(slider, 'getBoundingClientRect', {
      value: () => new DOMRect(10, 20, 128, 128),
    });

    fireEvent.pointerDown(slider, { clientX: 138, clientY: 84, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith(90);

    fireEvent.pointerMove(slider, { clientX: 74, clientY: 20, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith(0);

    fireEvent.pointerUp(slider, { pointerId: 1 });
  });

  it('wraps keyboard changes around the compass', () => {
    const onChange = vi.fn();
    render(<CircularDirectionSlider value={0} disabled={false} onChange={onChange} />);
    const slider = screen.getByRole('slider', { name: 'Wind direction (degrees from north)' });

    fireEvent.keyDown(slider, { key: 'ArrowLeft' });

    expect(onChange).toHaveBeenCalledWith(359);
  });
});
