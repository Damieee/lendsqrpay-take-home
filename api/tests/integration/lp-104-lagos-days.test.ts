import request from 'supertest';
import { createApp } from '../../src/app';
import { db } from '../../src/db/knex';
import { markOverdueLoans } from '../../src/jobs/mark-overdue-loans';
import { clock } from '../../src/lib/clock';
import { isPastDue } from '../../src/lib/dates';
import { closeConnections, resetDatabase } from '../helpers/factories';
import { createFundedUser } from '../helpers/ledger';
import { insertLoan, instalment } from '../helpers/loans';

vi.mock('../../src/integrations/adjutor/karma.client', () => ({
  checkKarma: vi.fn(async (identity: string) => ({ identity, blacklisted: false, reason: null, checkedAt: '' })),
}));

const app = createApp();
const statusOf = async (id: number) => (await db('loans').where({ id }).first('status')).status;

// Lagos is UTC+1: 10 June there runs from 23:00Z on the 9th to 23:00Z on the 10th.
const DUE = '2025-06-10';
const LAST_MOMENT = new Date('2025-06-10T22:59:59.999Z');
const NEXT_DAY = new Date('2025-06-10T23:00:00.000Z');

describe('LP-104: a loan is overdue only once its due date has ended in Lagos', () => {
  beforeEach(resetDatabase);
  afterEach(() => clock.unfreeze());
  afterAll(closeConnections);

  it('compares calendar days, not instants', () => {
    expect(isPastDue(DUE, new Date('2025-06-10T00:00:01.000Z'))).toBe(false);
    expect(isPastDue(DUE, LAST_MOMENT)).toBe(false);
    expect(isPastDue(DUE, NEXT_DAY)).toBe(true);
  });

  it('marks the loan at midnight in Lagos, by the business clock', async () => {
    const borrower = await createFundedUser(0);
    const loanId = await insertLoan(borrower.user, [instalment(1, DUE, 10_000, 500)]);

    clock.freeze(LAST_MOMENT);
    await markOverdueLoans();
    expect(await statusOf(loanId)).toBe('active');

    clock.freeze(NEXT_DAY);
    await markOverdueLoans();
    expect(await statusOf(loanId)).toBe('overdue');
  });

  it('restores loans that were marked too early', async () => {
    const borrower = await createFundedUser(0);
    const loanId = await insertLoan(borrower.user, [instalment(1, DUE, 10_000, 500)], { status: 'overdue' });

    clock.freeze(LAST_MOMENT);
    await markOverdueLoans();

    expect(await statusOf(loanId)).toBe('active');
  });

  it('clears the overdue status when arrears are paid and the next instalment is due today', async () => {
    const borrower = await createFundedUser(50_000);
    const loanId = await insertLoan(
      borrower.user,
      [instalment(1, '2025-05-10', 10_000, 500), instalment(2, DUE, 10_000, 500)],
      { status: 'overdue' },
    );
    clock.freeze(new Date('2025-06-10T08:00:00.000Z'));
    const auth = ['Authorization', `Bearer ${borrower.token}`] as const;
    const [arrears] = (await request(app).get(`/loans/${loanId}`).set(...auth)).body.data.schedule;

    const res = await request(app)
      .post(`/loans/${loanId}/repayments`)
      .set(...auth)
      .send({ amount: arrears.amount + arrears.lateFee });

    expect(res.body.data.loan.status).toBe('active');
  });

  it('counts due dates from the Lagos day of disbursement, and stamps rows with the business clock', async () => {
    const borrower = await createFundedUser(0);
    clock.freeze(new Date('2025-06-30T23:30:00.000Z')); // 00:30 on 1 July in Lagos

    const loan = await request(app)
      .post('/loans')
      .set('Authorization', `Bearer ${borrower.token}`)
      .send({ principal: 10_000, tenureMonths: 1 });
    const entry = await db('ledger_entries').where({ category: 'loan_disbursement' }).first('created_at');

    expect(loan.body.data.schedule[0].dueDate).toBe('2025-08-01');
    expect(entry.created_at).toEqual(clock.now());
  });
});
