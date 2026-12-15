const bootedAt = Date.now();
const configuredStart = process.env.CLOCK_START ? Date.parse(process.env.CLOCK_START) : Number.NaN;

let frozenAt: number | null = null;

export const clock = {
  now(): Date {
    if (frozenAt !== null) {
      return new Date(frozenAt);
    }
    if (!Number.isNaN(configuredStart)) {
      return new Date(configuredStart + (Date.now() - bootedAt));
    }
    return new Date();
  },

  freeze(at: Date): void {
    frozenAt = at.getTime();
  },

  unfreeze(): void {
    frozenAt = null;
  },
};
