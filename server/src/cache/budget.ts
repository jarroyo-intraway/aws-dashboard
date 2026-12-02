export interface Budget {
  take(): boolean;
  used(): number;
  exceeded(): boolean;
  readonly limit: number;
}

export class BudgetExceededError extends Error {
  constructor() {
    super('Se alcanzó el tope diario de consultas a Cost Explorer');
    this.name = 'BudgetExceededError';
  }
}

/** Contador diario (UTC) de llamadas facturables a Cost Explorer. */
export function createBudget(opts: { limit: number; now?: () => number }): Budget {
  const now = opts.now ?? Date.now;
  let day = '';
  let count = 0;
  const roll = () => {
    const d = new Date(now()).toISOString().slice(0, 10);
    if (d !== day) {
      day = d;
      count = 0;
    }
  };
  return {
    limit: opts.limit,
    take() {
      roll();
      if (count >= opts.limit) return false;
      count++;
      return true;
    },
    used: () => (roll(), count),
    exceeded: () => (roll(), count >= opts.limit),
  };
}
