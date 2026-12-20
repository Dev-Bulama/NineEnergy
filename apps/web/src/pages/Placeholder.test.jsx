import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import Placeholder from './Placeholder.jsx';

afterEach(() => vi.unstubAllGlobals());

describe('Placeholder page', () => {
  it('renders brand headline and shows API ok status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ json: () => Promise.resolve({ status: 'ok' }) }),
    );
    render(<Placeholder />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Powering Your Life');
    expect(screen.getByLabelText('The Nine Energy')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('api-status')).toHaveTextContent('API: ok'));
  });

  it('shows offline when API is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    render(<Placeholder />);
    await waitFor(() => expect(screen.getByTestId('api-status')).toHaveTextContent('API: offline'));
  });
});
