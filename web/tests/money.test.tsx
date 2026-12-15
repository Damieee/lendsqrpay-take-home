import { render, screen } from '@testing-library/react';
import { Money } from '@/components/atoms/money';
import { formatNaira } from '@/lib/format';

describe('Money', () => {
  it('formats naira with two decimals', () => {
    render(<Money amount={1234.5} />);
    expect(screen.getByTestId('money')).toHaveTextContent(formatNaira(1234.5));
    expect(formatNaira(1234.5)).toContain('1,234.50');
  });

  it('prefixes credits and debits', () => {
    render(
      <>
        <Money amount={500} sign="credit" />
        <Money amount={200} sign="debit" />
      </>,
    );
    const [credit, debit] = screen.getAllByTestId('money');
    expect(credit).toHaveTextContent(/^\+/);
    expect(debit).toHaveTextContent(/^−/);
  });
});
