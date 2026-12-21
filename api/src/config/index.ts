import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  // The dashboard's address, shown to anyone who opens the API's root address in a browser.
  WEB_APP_URL: z.string().url().optional(),
  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_USER: z.string().default('lendsqrpay'),
  DB_PASSWORD: z.string().default('lendsqrpay'),
  DB_NAME: z.string().default('lendsqrpay'),
  // PEM of the authority that signed the database's certificate. Setting it turns TLS on.
  DB_SSL_CA: z.string().optional(),
  DB_POOL_MIN: z.coerce.number().int().nonnegative().default(2),
  DB_POOL_MAX: z.coerce.number().int().positive().default(20),
  REDIS_URL: z.string().default('redis://127.0.0.1:6378'),
  JWT_SECRET: z.string().optional(),
  JWT_EXPIRES_IN: z.string().default('12h'),
  ADJUTOR_BASE_URL: z.string().url().default('https://adjutor.lendsqr.com/v2'),
  ADJUTOR_API_KEY: z.string().default(''),
  // Signup must answer within 5 seconds, and still has a password to hash after this.
  ADJUTOR_TIMEOUT_MS: z.coerce.number().int().positive().max(4000).default(3000),
  PROVIDER_WEBHOOK_SECRET: z.string().default(''),
  TRANSFER_FEE_RATE: z.coerce.number().nonnegative().default(0.005),
  TRANSFER_FEE_MIN: z.coerce.number().nonnegative().default(10),
  TRANSFER_FEE_CAP: z.coerce.number().nonnegative().default(100),
  LOAN_MONTHLY_INTEREST_RATE: z.coerce.number().nonnegative().default(0.05),
  LOAN_MIN_PRINCIPAL: z.coerce.number().positive().default(5000),
  LOAN_MAX_PRINCIPAL: z.coerce.number().positive().default(500000),
  LATE_FEE_DAILY_RATE: z.coerce.number().nonnegative().default(0.005),
  LATE_FEE_CAP_RATE: z.coerce.number().nonnegative().default(0.2),
  LOAN_MAX_TENURE_MONTHS: z.coerce.number().int().positive().default(6),
  AUTO_REPAY_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(1000),
  AUTO_REPAY_CONCURRENCY: z.coerce.number().int().positive().default(10),
  AUTO_REPAY_LEASE_SECONDS: z.coerce.number().int().positive().default(20),
  OVERDUE_SWEEP_INTERVAL_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
});

const env = schema.parse(process.env);

if (env.NODE_ENV === 'production' && !env.JWT_SECRET) {
  // Falling back to a known secret would let anyone sign a token for any wallet.
  throw new Error('JWT_SECRET must be set in production');
}

export const config = {
  env: env.NODE_ENV,
  isProduction: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
  port: env.PORT,
  logLevel: env.LOG_LEVEL,
  corsOrigins: env.CORS_ORIGINS.split(',').map((origin) => origin.trim()),
  webAppUrl: env.WEB_APP_URL ?? null,
  db: {
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    sslCa: env.DB_SSL_CA || undefined,
    pool: { min: env.DB_POOL_MIN, max: env.DB_POOL_MAX },
  },
  redisUrl: env.REDIS_URL,
  auth: {
    jwtSecret: env.JWT_SECRET || 'secret',
    jwtExpiresIn: env.JWT_EXPIRES_IN,
  },
  adjutor: {
    baseUrl: env.ADJUTOR_BASE_URL,
    apiKey: env.ADJUTOR_API_KEY,
    timeoutMs: env.ADJUTOR_TIMEOUT_MS,
  },
  webhooks: {
    providerSecret: env.PROVIDER_WEBHOOK_SECRET,
  },
  transfers: {
    feeRate: env.TRANSFER_FEE_RATE,
    feeMin: env.TRANSFER_FEE_MIN,
    feeCap: env.TRANSFER_FEE_CAP,
  },
  loans: {
    monthlyInterestRate: env.LOAN_MONTHLY_INTEREST_RATE,
    minPrincipal: env.LOAN_MIN_PRINCIPAL,
    maxPrincipal: env.LOAN_MAX_PRINCIPAL,
    maxTenureMonths: env.LOAN_MAX_TENURE_MONTHS,
  },
  lateFees: {
    dailyRate: env.LATE_FEE_DAILY_RATE,
    capRate: env.LATE_FEE_CAP_RATE,
  },
  autoRepay: {
    /** Off unless the variable is exactly "true". */
    get enabled(): boolean {
      return process.env.AUTO_REPAY_ENABLED === 'true';
    },
    pollIntervalMs: env.AUTO_REPAY_POLL_INTERVAL_MS,
    concurrency: env.AUTO_REPAY_CONCURRENCY,
    leaseSeconds: env.AUTO_REPAY_LEASE_SECONDS,
  },
  jobs: {
    overdueSweepIntervalMs: env.OVERDUE_SWEEP_INTERVAL_MS,
  },
} as const;

export type AppConfig = typeof config;
