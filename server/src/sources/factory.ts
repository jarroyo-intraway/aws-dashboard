import { CostExplorerClient } from '@aws-sdk/client-cost-explorer';
import { ComputeOptimizerClient } from '@aws-sdk/client-compute-optimizer';
import type { Config } from '../config.js';
import type { DataSource } from './types.js';
import { createDemoSource } from './demo.js';
import { createAwsSource } from './aws.js';
import { createCache, type Cache } from '../cache/cache.js';
import { createBudget, type Budget } from '../cache/budget.js';

export const DAILY_CE_LIMIT = 300;

export interface Runtime { source: DataSource; cache: Cache; budget: Budget }

export function createRuntime(config: Config): Runtime {
  const cache = createCache();
  const budget = createBudget({ limit: DAILY_CE_LIMIT });
  if (!config.awsConfigured) return { source: createDemoSource(), cache, budget };
  // Cost Explorer es un endpoint global servido desde us-east-1.
  const ce = new CostExplorerClient({ region: 'us-east-1' });
  const co = new ComputeOptimizerClient({ region: config.region });
  return { source: createAwsSource({ ce, co, cache, budget }), cache, budget };
}
