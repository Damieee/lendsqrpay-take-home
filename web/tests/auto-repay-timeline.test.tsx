import { fireEvent, screen, waitFor } from '@testing-library/react';
import { AutoRepayTimeline } from '@/components/organisms/auto-repay-timeline';
import type { AutoRepay, AutoRepayAttempt } from '@/lib/types';
import { json, mockFetch, renderWithClient } from './helpers';

const idle: AutoRepay = { enabled: true, nextAttempt: { at: '2026-01-15T13:00:00.000Z', amount: 6_500 }, ifEnabled: null, inProgress: false };
const partial: AutoRepayAttempt = {
  id: 1, scheduledAt: '2026-01-15T07:00:00.000Z', amountAttempted: 10_500, amountCollected: 4_000, result: 'partial',
  reason: 'Your wallet held less than the amount due',
};
const collected: AutoRepayAttempt = {
  id: 2, scheduledAt: '2026-01-15T13:00:00.000Z', amountAttempted: 6_500, amountCollected: 6_500, result: 'collected', reason: null,
};

function serve(attempts: () => Response | Promise<Response>, status: () => AutoRepay = () => idle) {
  return mockFetch((url) => (url.endsWith('/attempts') ? attempts() : json(200, { data: status() })));
}

describe('AutoRepayTimeline', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows a loading state', () => {
    serve(() => new Promise<Response>(() => undefined));
    renderWithClient(<AutoRepayTimeline loanId={7} />);
    expect(screen.getByRole('status', { name: 'Loading attempts' })).toBeInTheDocument();
  });

  it('shows an empty state', async () => {
    serve(() => json(200, { data: [] }));
    renderWithClient(<AutoRepayTimeline loanId={7} />);
    expect(await screen.findByText('No attempts yet')).toBeInTheDocument();
  });

  it('shows an error state that can be retried', async () => {
    let fail = true;
    serve(() => (fail ? json(500, { error: { code: 'X', message: 'x' } }) : json(200, { data: [partial] })));
    renderWithClient(<AutoRepayTimeline loanId={7} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not load your Auto-repay history.');
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Part collected')).toBeInTheDocument();
  });

  it('shows time, amounts, result and reason, in the order the API gives', async () => {
    serve(() => json(200, { data: [collected, partial] }));
    renderWithClient(<AutoRepayTimeline loanId={7} />);
    const rows = await screen.findAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(/15 Jan.*14:00.*Collected.*6,500\.00.*6,500\.00/);
    expect(rows[1]).toHaveTextContent(/15 Jan.*08:00.*Part collected.*held less than the amount due.*4,000\.00.*10,500\.00/);
  });

  it('polls while an attempt is in progress, and shows its result without a reload', async () => {
    let running = true;
    serve(
      () => json(200, { data: running ? [partial] : [collected, partial] }),
      () => (running ? { ...idle, nextAttempt: null, inProgress: true } : { ...idle, nextAttempt: null }),
    );
    renderWithClient(<AutoRepayTimeline loanId={7} />);
    expect(await screen.findByText(/An attempt is in progress/)).toBeInTheDocument();
    running = false;
    await waitFor(() => expect(screen.getByText('Collected')).toBeInTheDocument(), { timeout: 4_000 });
    expect(screen.queryByText(/An attempt is in progress/)).not.toBeInTheDocument();
  });
});
