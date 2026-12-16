import { fireEvent, screen, waitFor } from '@testing-library/react';
import { TransferForm } from '@/components/organisms/transfer-form';
import { json, mockFetch, renderWithClient } from './helpers';

const receipt = {
  reference: 'TRF-1', amount: 1000, fee: 10, totalDebited: 1010, recipient: { accountNumber: '9000000002' },
  narration: null, balanceAfter: 500, createdAt: '2026-01-01T00:00:00Z',
};

function fillAndSend() {
  fireEvent.change(screen.getByLabelText('Recipient account number'), { target: { value: '9000000002' } });
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '1000' } });
  fireEvent.click(screen.getByRole('button', { name: /send money/i }));
}

const sentKeys = (mock: ReturnType<typeof mockFetch>) =>
  mock.mock.calls
    .filter(([url]) => String(url).endsWith('/wallet/transfers'))
    .map(([, init]) => (init?.headers as Record<string, string>)['Idempotency-Key']);

const wallet = { data: { id: 1, balance: 5000, accountNumber: '9000000001', accountName: 'A', currency: 'NGN', status: 'active' } };

describe('LP-102: transfer form', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('cannot be submitted again while a transfer is in flight', async () => {
    mockFetch((url) => (url.endsWith('/wallet') ? json(200, wallet) : new Promise<Response>(() => undefined)));
    renderWithClient(<TransferForm />);
    fillAndSend();
    await waitFor(() => expect(screen.getByRole('button', { name: /send money/i })).toBeDisabled());
  });

  it('uses a new key after a definitive refusal, so a retry after a top-up is a new request', async () => {
    const mock = mockFetch((url) =>
      url.endsWith('/wallet') ? json(200, wallet) : json(422, { error: { code: 'INSUFFICIENT_FUNDS', message: 'Too low' } }),
    );
    renderWithClient(<TransferForm />);
    fillAndSend();
    await waitFor(() => expect(sentKeys(mock)).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole('button', { name: /send money/i })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: /send money/i }));
    await waitFor(() => expect(sentKeys(mock)).toHaveLength(2));
    expect(sentKeys(mock)[1]).not.toBe(sentKeys(mock)[0]);
  });

  it('waits and repeats with the same key while the first request is still being processed', async () => {
    let calls = 0;
    const mock = mockFetch((url) => {
      if (url.endsWith('/wallet')) return json(200, wallet);
      calls += 1;
      return calls === 1
        ? json(409, { error: { code: 'IDEMPOTENCY_REQUEST_IN_PROGRESS', message: 'Still processing' } })
        : json(201, { data: receipt });
    });
    renderWithClient(<TransferForm />);
    fillAndSend();
    await waitFor(() => expect(screen.getByText(/Last transfer TRF-1/)).toBeInTheDocument(), { timeout: 3000 });
    expect(new Set(sentKeys(mock)).size).toBe(1);
  });
});
