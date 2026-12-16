import { fireEvent, screen, waitFor } from '@testing-library/react';
import { AutoRepayToggle } from '@/components/organisms/auto-repay-toggle';
import type { AutoRepay } from '@/lib/types';
import { json, mockFetch, renderWithClient } from './helpers';

const planned = { at: '2026-01-15T07:00:00.000Z', amount: 10_500 };
const off: AutoRepay = { enabled: false, nextAttempt: null, ifEnabled: planned, inProgress: false };
const on: AutoRepay = { enabled: true, nextAttempt: planned, ifEnabled: null, inProgress: false };

function serve(initial: AutoRepay, put?: () => Response) {
  let state = initial;
  return mockFetch((_url, init) => {
    if (init.method !== 'PUT') return json(200, { data: state });
    if (put) return put();
    state = JSON.parse(String(init.body)).enabled ? on : off;
    return json(200, { data: { enabled: state.enabled, nextAttempt: state.nextAttempt } });
  });
}
const puts = (mock: ReturnType<typeof mockFetch>) =>
  mock.mock.calls.filter(([, init]) => init?.method === 'PUT').map(([url, init]) => [url, init?.body]);
const toggle = () => screen.findByRole('switch', { name: 'Auto-repay' });

describe('AutoRepayToggle', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the date, time and amount of the next attempt before anything is switched on', async () => {
    const mock = serve(off);
    renderWithClient(<AutoRepayToggle loanId={7} />);
    fireEvent.click(await toggle());

    const dialog = screen.getByRole('alertdialog', { name: 'Turn on Auto-repay?' });
    expect(dialog).toHaveTextContent(/Thursday.*15 January.*08:00/); // 07:00Z is 08:00 in Lagos
    expect(dialog).toHaveTextContent('10,500.00');
    expect(puts(mock)).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    await waitFor(async () => expect(await toggle()).toHaveAttribute('aria-checked', 'true'));
    expect(puts(mock)).toEqual([['/api/backend/loans/7/auto-repay', '{"enabled":true}']]);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('changes nothing when the borrower cancels', async () => {
    const mock = serve(off);
    renderWithClient(<AutoRepayToggle loanId={7} />);
    fireEvent.click(await toggle());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(puts(mock)).toEqual([]);
    expect(await toggle()).toHaveAttribute('aria-checked', 'false');
  });

  it('says that a running attempt still finishes when switching off', async () => {
    const mock = serve({ ...on, inProgress: true, nextAttempt: null });
    renderWithClient(<AutoRepayToggle loanId={7} />);
    fireEvent.click(await toggle());
    expect(screen.getByRole('alertdialog')).toHaveTextContent('The attempt running now will finish');
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(puts(mock)).toEqual([['/api/backend/loans/7/auto-repay', '{"enabled":false}']]));
  });

  it('stays off and keeps the confirmation open when saving fails', async () => {
    serve(off, () => json(500, { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } }));
    renderWithClient(<AutoRepayToggle loanId={7} />);
    fireEvent.click(await toggle());
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Turn on' })).toBeEnabled());
    expect(await toggle()).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('is left out when the feature is off', async () => {
    const mock = mockFetch(() => json(404, { error: { code: 'FEATURE_DISABLED', message: 'Off' } }));
    const { container } = renderWithClient(<AutoRepayToggle loanId={7} />);
    await waitFor(() => expect(mock).toHaveBeenCalled());
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});
