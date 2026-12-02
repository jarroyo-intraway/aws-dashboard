import { describe, it, expect } from 'vitest';
import { findWaste, buildCleanupScript, buildClaudePrompt, PRICES } from '../src/domain/waste.js';
import type { ElasticIp, Volume, Instance, Snapshot, LoadBalancer, IdleItem } from '../src/sources/types.js';

const NOW = new Date('2026-12-02T12:00:00Z');
const inv = {
  eips: [
    { allocationId: 'eipalloc-1', publicIp: '1.1.1.1', name: 'nat', associated: true },
    { allocationId: 'eipalloc-2', publicIp: '2.2.2.2', name: '', associated: false },
  ] as ElasticIp[],
  volumes: [
    { id: 'vol-a', name: 'old', sizeGiB: 100, type: 'gp2', state: 'available', attachedTo: null, createTime: '2025-01-01' },
    { id: 'vol-b', name: '', sizeGiB: 50, type: 'gp3', state: 'in-use', attachedTo: 'i-stop', createTime: '2025-01-01' },
  ] as Volume[],
  instances: [
    { id: 'i-stop', name: 'bastion', type: 't3.nano', state: 'stopped', launchTime: '2024-01-01', stoppedSince: '2026-09-01', environment: 'QA', volumeIds: ['vol-b'] },
    { id: 'i-recent', name: 'x', type: 't3.nano', state: 'stopped', launchTime: '2024-01-01', stoppedSince: '2026-11-20', environment: 'QA', volumeIds: [] },
    { id: 'i-run', name: 'y', type: 't3.nano', state: 'running', launchTime: '2024-01-01', stoppedSince: null, environment: 'QA', volumeIds: [] },
  ] as Instance[],
  snapshots: [
    { id: 'snap-old', sizeGiB: 20, startTime: '2025-06-01', description: '' },
    { id: 'snap-new', sizeGiB: 20, startTime: '2026-11-01', description: '' },
  ] as Snapshot[],
  loadBalancers: [
    { arn: 'arn:lb/app/empty/1', name: 'empty', type: 'application', createdTime: '2025-01-01', targets: 0, traffic14d: 10 },
    { arn: 'arn:lb/net/quiet/2', name: 'quiet', type: 'network', createdTime: '2025-01-01', targets: 2, traffic14d: 0 },
    { arn: 'arn:lb/app/busy/3', name: 'busy', type: 'application', createdTime: '2025-01-01', targets: 2, traffic14d: 900 },
    { arn: 'arn:lb/app/unknown/4', name: 'unknown', type: 'application', createdTime: '2025-01-01', targets: 2, traffic14d: null },
    { arn: 'arn:lb/gwy/gw/5', name: 'gw', type: 'gateway', createdTime: '2025-01-01', targets: 0, traffic14d: 0 },
  ] as LoadBalancer[],
};
const idle: IdleItem[] = [
  { id: 'vol-a', resourceType: 'EBSVolume', finding: 'Unattached', description: '', monthlySavings: 8 },
  { id: 'tf-locks', resourceType: 'DynamoDBTable', finding: 'Idle', description: 'sin uso', monthlySavings: 0.57 },
];

describe('findWaste', () => {
  const w = findWaste({ ...inv, idle }, NOW);
  const byId = Object.fromEntries(w.map((f) => [f.resourceId, f]));

  it('flags only unassociated elastic ips', () => {
    expect(byId['eipalloc-2']).toMatchObject({ kind: 'eip', monthlyCost: PRICES.eipMonthly, command: 'aws ec2 release-address --allocation-id eipalloc-2 --region us-east-1 --dry-run' });
    expect(byId['eipalloc-1']).toBeUndefined();
  });
  it('flags available volumes with cost by type and dedupes compute optimizer idle', () => {
    expect(byId['vol-a']).toMatchObject({ kind: 'volume', monthlyCost: 10, command: 'aws ec2 delete-volume --volume-id vol-a --region us-east-1 --dry-run' });
    expect(w.filter((f) => f.resourceId === 'vol-a')).toHaveLength(1);
  });
  it('flags instances stopped more than 30 days, costing their volumes', () => {
    expect(byId['i-stop']).toMatchObject({ kind: 'instance', monthlyCost: 4, command: 'aws ec2 terminate-instances --instance-ids i-stop --region us-east-1 --dry-run' });
    expect(byId['i-recent']).toBeUndefined();
    expect(byId['i-run']).toBeUndefined();
  });
  it('flags snapshots older than 90 days', () => {
    expect(byId['snap-old']).toMatchObject({ kind: 'snapshot', monthlyCost: 1 });
    expect(byId['snap-new']).toBeUndefined();
  });
  it('flags ALB/NLB with no targets or no traffic in 14 days, skips unknown traffic and gateway LBs', () => {
    expect(byId['arn:lb/app/empty/1']).toMatchObject({ kind: 'loadBalancer', monthlyCost: PRICES.lbMonthly, command: 'aws elbv2 delete-load-balancer --load-balancer-arn arn:lb/app/empty/1 --region us-east-1' });
    expect(byId['arn:lb/net/quiet/2']?.reason).toMatch(/sin tráfico/);
    expect(byId['arn:lb/app/busy/3']).toBeUndefined();
    expect(byId['arn:lb/app/unknown/4']).toBeUndefined();
    expect(byId['arn:lb/gwy/gw/5']).toBeUndefined();
  });
  it('includes other compute optimizer idle resources with a command', () => {
    expect(byId['tf-locks']).toMatchObject({ kind: 'idle', monthlyCost: 0.57, command: 'aws dynamodb delete-table --table-name tf-locks --region us-east-1' });
  });
  it('is sorted by monthly cost desc', () => {
    const costs = w.map((f) => f.monthlyCost);
    expect(costs).toEqual([...costs].sort((a, b) => b - a));
  });
  it('empty inventory -> []', () => {
    expect(findWaste({ eips: [], volumes: [], instances: [], snapshots: [], loadBalancers: [], idle: [] }, NOW)).toEqual([]);
  });
});

describe('script and prompt', () => {
  const w = findWaste({ ...inv, idle }, NOW);
  it('script is bash with set -e, one commented block per finding', () => {
    const s = buildCleanupScript(w, NOW);
    expect(s.startsWith('#!/usr/bin/env bash\nset -euo pipefail')).toBe(true);
    for (const f of w) expect(s).toContain(f.command);
    expect(s).toContain('--dry-run');
  });
  it('claude prompt lists every resource, demands verification, backups and confirmation', () => {
    const p = buildClaudePrompt(w, NOW);
    for (const f of w) expect(p).toContain(f.resourceId);
    expect(p).toMatch(/verifica/i);
    expect(p).toMatch(/snapshot/i);
    expect(p).toMatch(/confirm/i);
    expect(p).toMatch(/us-east-1/);
  });
});
