import type { InventorySource, ElasticIp, Volume, Instance, Snapshot, LoadBalancer, RdsInstance } from './types.js';

/** Inventario de ejemplo con casos de desperdicio de cada tipo (modo demo). */
const EIPS: ElasticIp[] = Array.from({ length: 12 }, (_, i) => ({
  allocationId: `eipalloc-0${(0xa1b2c3 + i * 7919).toString(16)}`,
  publicIp: `54.${80 + i}.${(i * 37) % 255}.${(i * 91) % 255}`,
  name: i < 4 ? `nat-bu-iway-qa-0-${i}` : i < 7 ? `lab-dev7-${i}` : '',
  associated: i < 5,
}));
const VOLUMES: Volume[] = [
  { id: 'vol-0f1e2d3c4b5a69788', name: 'mysql-data-old', sizeGiB: 100, type: 'gp2', state: 'available', attachedTo: null, createTime: '2025-03-14' },
  { id: 'vol-0e2d3c4b5a6978891', name: '', sizeGiB: 50, type: 'gp3', state: 'available', attachedTo: null, createTime: '2025-08-02' },
  { id: 'vol-0b5a697889a0b1c24', name: 'pvc-redis-test', sizeGiB: 5, type: 'gp3', state: 'available', attachedTo: null, createTime: '2026-02-20' },
  { id: 'vol-0c6b7a8990a1b2c35', name: 'bastion-root', sizeGiB: 8, type: 'gp2', state: 'in-use', attachedTo: 'i-0d45c6f5cc3e7d404', createTime: '2024-11-02' },
  { id: 'vol-0d7c8b9aa1b2c3d46', name: 'karpenter-root', sizeGiB: 20, type: 'gp3', state: 'in-use', attachedTo: 'i-0a18f3c2fcf4d6e01', createTime: '2026-11-20' },
];
const INSTANCES: Instance[] = [
  { id: 'i-0a18f3c2fcf4d6e01', name: 'bu-iway-qa-0-karpenter', type: 'm6i.large', state: 'running', launchTime: '2026-11-20', stoppedSince: null, environment: 'QA', volumeIds: ['vol-0d7c8b9aa1b2c3d46'] },
  { id: 'i-0d45c6f5cc3e7d404', name: 'bastion_host_ssm_bu_iway_qa_0', type: 't3.nano', state: 'stopped', launchTime: '2024-11-02', stoppedSince: '2026-07-15', environment: 'QA', volumeIds: ['vol-0c6b7a8990a1b2c35'] },
  { id: 'i-0f99aa11bb22cc334', name: 'alex-test-instance', type: 't3.large', state: 'stopped', launchTime: '2025-02-10', stoppedSince: '2025-10-01', environment: 'Desarrollo', volumeIds: [] },
];
const SNAPSHOTS: Snapshot[] = [
  { id: 'snap-0aa11bb22cc33dd44', sizeGiB: 100, startTime: '2025-04-01', description: 'Respaldo manual antes de migrar MySQL' },
  { id: 'snap-0bb22cc33dd44ee55', sizeGiB: 30, startTime: '2026-11-25', description: 'Respaldo semanal' },
];
const LBS: LoadBalancer[] = [
  { arn: 'arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/app/bu-iway-qa-0-ingress/1a2b3c', name: 'bu-iway-qa-0-ingress', type: 'application', createdTime: '2025-06-01', targets: 3, traffic14d: 182_340 },
  { arn: 'arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/app/dev7-lab-1-old/4d5e6f', name: 'dev7-lab-1-old', type: 'application', createdTime: '2025-01-12', targets: 0, traffic14d: 0 },
  { arn: 'arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/net/csr-qa-0-nlb/7a8b9c', name: 'csr-qa-0-nlb', type: 'network', createdTime: '2025-09-30', targets: 2, traffic14d: 0 },
  { arn: 'arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/app/ai-metrics/0d1e2f', name: 'ai-metrics', type: 'application', createdTime: '2026-03-03', targets: 1, traffic14d: 4_210 },
];
const RDS: RdsInstance[] = [
  { id: 'bu-iway-qa-0-postgres', instanceClass: 'db.m7g.large', engine: 'postgres', status: 'available' },
  { id: 'dev7-lab-1-mysql', instanceClass: 'db.t4g.medium', engine: 'mysql', status: 'available' },
];

export function createDemoInventory(): InventorySource {
  return {
    demo: true,
    eips: async () => EIPS,
    volumes: async () => VOLUMES,
    instances: async () => INSTANCES,
    snapshots: async () => SNAPSHOTS,
    loadBalancers: async () => LBS,
    rds: async () => RDS,
  };
}
