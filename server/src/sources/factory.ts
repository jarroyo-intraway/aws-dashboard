import { CostExplorerClient } from '@aws-sdk/client-cost-explorer';
import { ComputeOptimizerClient } from '@aws-sdk/client-compute-optimizer';
import type { Config } from '../config.js';
import { EC2Client } from '@aws-sdk/client-ec2';
import { ElasticLoadBalancingV2Client } from '@aws-sdk/client-elastic-load-balancing-v2';
import { CloudWatchClient } from '@aws-sdk/client-cloudwatch';
import { RDSClient } from '@aws-sdk/client-rds';
import type { DataSource, InventorySource } from './types.js';
import { createAwsInventory } from './inventory.js';
import { createDemoInventory } from './demoInventory.js';
import { createDemoSource } from './demo.js';
import { createAwsSource } from './aws.js';
import { createCache, type Cache } from '../cache/cache.js';
import { createBudget, type Budget } from '../cache/budget.js';

export const DAILY_CE_LIMIT = 300;

export interface Runtime { source: DataSource; inventory: InventorySource; cache: Cache; budget: Budget }

export function createRuntime(config: Config): Runtime {
  const cache = createCache();
  const budget = createBudget({ limit: DAILY_CE_LIMIT });
  if (!config.awsConfigured) return { source: createDemoSource(), inventory: createDemoInventory(), cache, budget };
  // Cost Explorer es un endpoint global servido desde us-east-1.
  const ce = new CostExplorerClient({ region: 'us-east-1' });
  const co = new ComputeOptimizerClient({ region: config.region });
  const region = config.region;
  const inventory = createAwsInventory({
    ec2: new EC2Client({ region }),
    elb: new ElasticLoadBalancingV2Client({ region }),
    cw: new CloudWatchClient({ region }),
    rds: new RDSClient({ region }),
    cache,
  });
  return { source: createAwsSource({ ce, co, cache, budget }), inventory, cache, budget };
}
