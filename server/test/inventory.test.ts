import { describe, it, expect, vi } from 'vitest';
import { createAwsInventory } from '../src/sources/inventory.js';
import { createDemoInventory } from '../src/sources/demoInventory.js';
import { createCache } from '../src/cache/cache.js';

type Handler = (input: any) => any;
const client = (handlers: Record<string, Handler>) => ({
  send: vi.fn(async (cmd: any) => {
    const h = handlers[cmd.constructor.name];
    if (!h) throw new Error(`unexpected ${cmd.constructor.name}`);
    return h(cmd.input);
  }),
});
const NOW = new Date('2026-12-02T12:00:00Z');

function mk(over: { ec2?: Record<string, Handler>; elb?: Record<string, Handler>; cw?: Record<string, Handler>; rds?: Record<string, Handler> } = {}) {
  const ec2 = client({
    DescribeAddressesCommand: () => ({ Addresses: [
      { AllocationId: 'eipalloc-1', PublicIp: '1.2.3.4', Tags: [{ Key: 'Name', Value: 'nat' }], AssociationId: 'a-1' },
      { AllocationId: 'eipalloc-2', PublicIp: '5.6.7.8' },
    ] }),
    DescribeVolumesCommand: (i: any) => i.NextToken
      ? { Volumes: [{ VolumeId: 'vol-2', Size: 50, VolumeType: 'gp2', State: 'in-use', Attachments: [{ InstanceId: 'i-1' }], CreateTime: new Date('2025-01-01') }] }
      : { NextToken: 't', Volumes: [{ VolumeId: 'vol-1', Size: 100, VolumeType: 'gp3', State: 'available', Attachments: [], CreateTime: new Date('2026-01-01'), Tags: [{ Key: 'Name', Value: 'old-data' }] }] },
    DescribeInstancesCommand: () => ({ Reservations: [{ Instances: [
      { InstanceId: 'i-1', InstanceType: 't3.large', State: { Name: 'stopped' }, StateTransitionReason: 'User initiated (2026-09-01 10:00:00 GMT)', LaunchTime: new Date('2025-05-01'), Tags: [{ Key: 'Name', Value: 'bastion' }, { Key: 'Environment', Value: 'qa' }] },
      { InstanceId: 'i-2', InstanceType: 'm6i.large', State: { Name: 'running' }, StateTransitionReason: '', LaunchTime: new Date('2026-11-01') },
    ] }] }),
    DescribeSnapshotsCommand: () => ({ Snapshots: [{ SnapshotId: 'snap-1', VolumeSize: 20, StartTime: new Date('2025-06-01'), Description: 'backup' }] }),
    ...over.ec2,
  });
  const elb = client({
    DescribeLoadBalancersCommand: () => ({ LoadBalancers: [
      { LoadBalancerArn: 'arn:aws:elasticloadbalancing:us-east-1:1:loadbalancer/app/web/abc', LoadBalancerName: 'web', Type: 'application', CreatedTime: new Date('2025-01-01') },
      { LoadBalancerArn: 'arn:aws:elasticloadbalancing:us-east-1:1:loadbalancer/net/nlb/def', LoadBalancerName: 'nlb', Type: 'network', CreatedTime: new Date('2025-01-01') },
    ] }),
    DescribeTargetGroupsCommand: (i: any) => ({ TargetGroups: i.LoadBalancerArn.includes('/app/') ? [{ TargetGroupArn: 'tg-1' }] : [] }),
    DescribeTargetHealthCommand: () => ({ TargetHealthDescriptions: [{}, {}] }),
    ...over.elb,
  });
  const cw = client({
    GetMetricStatisticsCommand: (i: any) => ({ Datapoints: i.Namespace === 'AWS/ApplicationELB' ? [{ Sum: 1500 }] : [] }),
    ...over.cw,
  });
  const rds = client({
    DescribeDBInstancesCommand: () => ({ DBInstances: [{ DBInstanceIdentifier: 'db-1', DBInstanceClass: 'db.m7g.large', Engine: 'postgres', DBInstanceStatus: 'available' }] }),
    ...over.rds,
  });
  return createAwsInventory({ ec2: ec2 as any, elb: elb as any, cw: cw as any, rds: rds as any, cache: createCache(), now: () => NOW });
}

describe('aws inventory', () => {
  it('maps elastic ips with association and name', async () => {
    expect(await mk().eips()).toEqual([
      { allocationId: 'eipalloc-1', publicIp: '1.2.3.4', name: 'nat', associated: true },
      { allocationId: 'eipalloc-2', publicIp: '5.6.7.8', name: '', associated: false },
    ]);
  });
  it('paginates volumes and maps attachment', async () => {
    const v = await mk().volumes();
    expect(v.map((x) => [x.id, x.state, x.attachedTo, x.name])).toEqual([['vol-1', 'available', null, 'old-data'], ['vol-2', 'in-use', 'i-1', '']]);
    expect(v[1]).toMatchObject({ sizeGiB: 50, type: 'gp2' });
  });
  it('parses stoppedSince from StateTransitionReason and env tag', async () => {
    const [stopped, running] = await mk().instances();
    expect(stopped).toMatchObject({ id: 'i-1', name: 'bastion', state: 'stopped', stoppedSince: '2026-09-01', environment: 'QA', volumeIds: [] });
    expect(running.stoppedSince).toBeNull();
  });
  it('load balancers include registered targets and 14-day traffic', async () => {
    const lbs = await mk().loadBalancers();
    expect(lbs).toEqual([
      expect.objectContaining({ name: 'web', type: 'application', targets: 2, traffic14d: 1500 }),
      expect.objectContaining({ name: 'nlb', type: 'network', targets: 0, traffic14d: 0 }),
    ]);
  });
  it('a CloudWatch failure leaves traffic as null instead of failing', async () => {
    const lbs = await mk({ cw: { GetMetricStatisticsCommand: () => { throw new Error('AccessDenied'); } } }).loadBalancers();
    expect(lbs[0].traffic14d).toBeNull();
  });
  it('snapshots and rds map', async () => {
    const inv = mk();
    expect(await inv.snapshots()).toEqual([{ id: 'snap-1', sizeGiB: 20, startTime: '2025-06-01', description: 'backup' }]);
    expect(await inv.rds()).toEqual([{ id: 'db-1', instanceClass: 'db.m7g.large', engine: 'postgres', status: 'available' }]);
  });
});

describe('demo inventory', () => {
  it('has waste-worthy examples of every kind', async () => {
    const d = createDemoInventory();
    expect((await d.eips()).some((e) => !e.associated)).toBe(true);
    expect((await d.volumes()).some((v) => v.state === 'available')).toBe(true);
    expect((await d.instances()).some((i) => i.stoppedSince)).toBe(true);
    expect((await d.loadBalancers()).some((l) => l.targets === 0)).toBe(true);
    expect((await d.snapshots()).length).toBeGreaterThan(0);
    expect((await d.rds()).length).toBeGreaterThan(0);
  });
});
