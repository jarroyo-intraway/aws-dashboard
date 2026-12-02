import type { Config } from '../config.js';
import type { DataSource } from './types.js';
import { createDemoSource } from './demo.js';

export function createSource(config: Config): DataSource {
  void config;
  return createDemoSource();
}
