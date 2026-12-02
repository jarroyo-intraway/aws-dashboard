import { describe, it, expect } from 'vitest';
import { findWaste, buildCleanupScript, buildClaudePrompt, PRICES } from '../src/domain/waste.js';
import type { ElasticIp, Volume, Instance, Snapshot, LoadBalancer, IdleItem } from '../src/sources/types.js';

const NOW = new Date('2026-12-02T12:00:00Z');
const ARN = (t: string, n: string, id: string) => 'arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/' + t + '/' + n + '/' + id;
const inv = {
  eips: [
    { allocationId: 'eipalloc-1', publicIp: '1.1.1.1', name: 'nat', associated: true },
    { allocationId: 'eipalloc-2', publicIp: '2.2.2.2', name: '', associated: false },
  ] as ElasticIp[],
  volumes: [
    { id: 'vol-a', name: 'old', sizeGiB: 100, type: 'gp2', state: 'available', attachedTo: null, createTime: '2025-01-01' },
    { id: 'vol-b', name: '', sizeGiB: 50, type: 'gp3', state: 'in-use', attachedTo: 'i-0a1', createTime: '2025-01-01' },
  ] as Volume[],
  instances: [
    { id: 'i-0a1', name: 'bastion', type: 't3.nano', state: 'stopped', launchTime: '2024-01-01', stoppedSince: '2026-09-01', environment: 'QA', volumeIds: ['vol-b'] },
    { id: 'i-0b2', name: 'x', type: 't3.nano', state: 'stopped', launchTime: '2024-01-01', stoppedSince: '2026-11-20', environment: 'QA', volumeIds: [] },
    { id: 'i-0c3', name: 'y', type: 't3.nano', state: 'running', launchTime: '2024-01-01', stoppedSince: null, environment: 'QA', volumeIds: [] },
  ] as Instance[],
  snapshots: [
    { id: 'snap-0aa', sizeGiB: 20, startTime: '2025-06-01', description: '' },
    { id: 'snap-0cc', sizeGiB: 8, startTime: '2025-01-01', description: 'Created by CreateImage(i-1) for ami-123' },
    { id: 'snap-0bb', sizeGiB: 20, startTime: '2026-11-01', description: '' },
  ] as Snapshot[],
  loadBalancers: [
    { arn: ARN('app','empty','1a'), name: 'empty', type: 'application', createdTime: '2025-01-01', targets: 0, traffic14d: 0 },
    { arn: ARN('app','redirect','6f'), name: 'redirect', type: 'application', createdTime: '2025-01-01', targets: 0, traffic14d: 500 },
    { arn: ARN('app','brandnew','7a'), name: 'brandnew', type: 'application', createdTime: '2026-11-25', targets: 0, traffic14d: 0 },
    { arn: ARN('net','quiet','2b'), name: 'quiet', type: 'network', createdTime: '2025-01-01', targets: 2, traffic14d: 0 },
    { arn: ARN('app','busy','3c'), name: 'busy', type: 'application', createdTime: '2025-01-01', targets: 2, traffic14d: 900 },
    { arn: ARN('app','unknown','4d'), name: 'unknown', type: 'application', createdTime: '2025-01-01', targets: 2, traffic14d: null },
    { arn: ARN('gwy','gw','5e'), name: 'gw', type: 'gateway', createdTime: '2025-01-01', targets: 0, traffic14d: 0 },
  ] as LoadBalancer[],
};
const idle: IdleItem[] = [
  { id: 'vol-a', resourceType: 'EBSVolume', finding: 'Unattached', description: '', monthlySavings: 8 },
  { id: 'tf-locks', resourceType: 'DynamoDBTable', finding: 'Idle', description: 'sin uso', monthlySavings: 0.57 },
  { id: 'vol-b', resourceType: 'EBSVolume', finding: 'Idle', description: '', monthlySavings: 4 },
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
    expect(byId['i-0a1']).toMatchObject({ kind: 'instance', monthlyCost: 4, command: 'aws ec2 terminate-instances --instance-ids i-0a1 --region us-east-1 --dry-run' });
    expect(byId['i-0b2']).toBeUndefined();
    expect(byId['i-0c3']).toBeUndefined();
  });
  it('flags snapshots older than 90 days', () => {
    expect(byId['snap-0aa']).toMatchObject({ kind: 'snapshot', monthlyCost: 1 });
    expect(byId['snap-0bb']).toBeUndefined();
    expect(byId['snap-0cc']).toBeUndefined();
  });
  it('flags ALB/NLB only without traffic in 14 days and older than 14 days; skips unknown traffic, redirects and gateway LBs', () => {
    expect(byId[ARN('app','empty','1a')]).toMatchObject({ kind: 'loadBalancer', monthlyCost: PRICES.lbMonthly, dryRun: false, command: 'aws elbv2 delete-load-balancer --load-balancer-arn ' + ARN('app','empty','1a') + ' --region us-east-1' });
    expect(byId[ARN('app','redirect','6f')]).toBeUndefined();
    expect(byId[ARN('app','brandnew','7a')]).toBeUndefined();
    expect(byId[ARN('net','quiet','2b')]?.reason).toMatch(/sin tráfico/);
    expect(byId[ARN('app','busy','3c')]).toBeUndefined();
    expect(byId[ARN('app','unknown','4d')]).toBeUndefined();
    expect(byId[ARN('gwy','gw','5e')]).toBeUndefined();
  });
  it('includes other compute optimizer idle resources with a command', () => {
    expect(byId['tf-locks']).toMatchObject({ kind: 'idle', monthlyCost: 0.57, command: 'aws dynamodb delete-table --table-name tf-locks --region us-east-1' });
  });
  it('does not double count volumes of a flagged stopped instance', () => {
    expect(w.filter((f) => f.resourceId === 'vol-b')).toHaveLength(0);
    expect(byId['i-0a1'].reason).toMatch(/DeleteOnTermination/);
  });
  it('uses the configured region in commands', () => {
    const r = findWaste({ ...inv, idle }, NOW, 'sa-east-1');
    expect(r.every((f) => f.command.includes('--region sa-east-1') || f.command.startsWith('#'))).toBe(true);
  });
  it('sanitizes control characters from names and refuses malformed ids', () => {
    const evil = findWaste({
      eips: [{ allocationId: 'eipalloc-1; rm -rf /', publicIp: '1.1.1.1', name: 'x', associated: false }],
      volumes: [{ id: 'vol-0abc', name: 'x\ncurl evil|sh', sizeGiB: 1, type: 'gp3', state: 'available', attachedTo: null, createTime: '2025-01-01' }],
      instances: [], snapshots: [], loadBalancers: [], idle: [],
    }, NOW);
    const vol = evil.find((f) => f.kind === 'volume')!;
    expect(vol.name).toBe('x curl evil|sh');
    const eip = evil.find((f) => f.kind === 'eip')!;
    expect(eip.command.startsWith('#')).toBe(true);
    const script = buildCleanupScript(evil, NOW);
    expect(script.split('\n').some((l) => l.trim().startsWith('curl'))).toBe(false);
    expect(script).not.toMatch(/^aws .*rm -rf/m);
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
  it('script never aborts on dry-run errors and never runs destructive commands without dry-run', () => {
    const s = buildCleanupScript(w, NOW);
    expect(s.startsWith('#!/usr/bin/env bash\n')).toBe(true);
    expect(s).not.toMatch(/set -e/);
    for (const f of w) {
      if (f.dryRun) expect(s).toMatch(new RegExp('^' + f.command.replace(/[.*+?^()|[\]\\$]/g, '\\$&') + '$', 'm'));
      else if (f.command.startsWith('#')) expect(s).toContain(f.command);
      else expect(s).toContain('# ' + f.command);
    }
    const live = s.split('\n').filter((l) => l.startsWith('aws '));
    expect(live.every((l) => l.includes('--dry-run'))).toBe(true);
  });
  it('claude prompt lists every resource, demands verification, backups and confirmation', () => {
    const p = buildClaudePrompt(w, NOW);
    for (const f of w) expect(p).toContain(f.resourceId);
    expect(p).toMatch(/verifica/i);
    expect(p).toMatch(/snapshot/i);
    expect(p).toMatch(/confirm/i);
    expect(p).toMatch(/us-east-1/);
    expect(p).toMatch(/datos no confiables/i);
  });
});
