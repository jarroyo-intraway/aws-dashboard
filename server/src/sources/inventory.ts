import { EC2Client, DescribeAddressesCommand, DescribeVolumesCommand, DescribeInstancesCommand, DescribeSnapshotsCommand, type Tag } from '@aws-sdk/client-ec2';
import { ElasticLoadBalancingV2Client, DescribeLoadBalancersCommand, DescribeTargetGroupsCommand, DescribeTargetHealthCommand } from '@aws-sdk/client-elastic-load-balancing-v2';
import { CloudWatchClient, GetMetricStatisticsCommand } from '@aws-sdk/client-cloudwatch';
import { RDSClient, DescribeDBInstancesCommand } from '@aws-sdk/client-rds';
import type { Cache } from '../cache/cache.js';
import { normalizeEnvironment } from '../domain/environments.js';
import type { InventorySource, ElasticIp, Volume, Instance, Snapshot, LoadBalancer, RdsInstance } from './types.js';

export const INVENTORY_TTL = 3_600_000;
type Sender = { send: (cmd: never) => Promise<unknown> };

const tag = (tags: Tag[] | undefined, key: string) => tags?.find((t) => t.Key?.toLowerCase() === key.toLowerCase())?.Value ?? '';
const day = (d?: Date | string) => (d ? new Date(d).toISOString().slice(0, 10) : '');

/** "User initiated (2026-09-01 10:00:00 GMT)" → "2026-09-01" */
export function parseStoppedSince(reason: string | undefined): string | null {
  return /\((\d{4}-\d{2}-\d{2})/.exec(reason ?? '')?.[1] ?? null;
}

export interface AwsInventoryDeps {
  ec2: Pick<EC2Client, 'send'>;
  elb: Pick<ElasticLoadBalancingV2Client, 'send'>;
  cw: Pick<CloudWatchClient, 'send'>;
  rds: Pick<RDSClient, 'send'>;
  cache: Cache;
  now?: () => Date;
}

export function createAwsInventory(deps: AwsInventoryDeps): InventorySource {
  const now = deps.now ?? (() => new Date());
  const send = <T>(c: Pick<Sender, 'send'> | object, cmd: object) => (c as { send: (x: object) => Promise<unknown> }).send(cmd) as Promise<T>;
  const cached = <T>(key: string, loader: () => Promise<T>) =>
    deps.cache.get(key, INVENTORY_TTL, loader, { staleOnError: () => true }).then((r) => r.value);

  async function paginate<T, R>(fetch: (token?: string) => Promise<R>, items: (r: R) => T[] | undefined, next: (r: R) => string | undefined): Promise<T[]> {
    const out: T[] = [];
    let token: string | undefined;
    do {
      const r = await fetch(token);
      out.push(...(items(r) ?? []));
      token = next(r);
    } while (token);
    return out;
  }

  async function traffic(lb: { arn: string; type: string }): Promise<number | null> {
    const dim = lb.arn.split(':loadbalancer/')[1];
    const ns = lb.type === 'application' ? 'AWS/ApplicationELB' : 'AWS/NetworkELB';
    const metric = lb.type === 'application' ? 'RequestCount' : 'NewFlowCount';
    try {
      const end = now();
      const start = new Date(end.getTime() - 14 * 86_400_000);
      const r = await send<{ Datapoints?: { Sum?: number }[] }>(deps.cw, new GetMetricStatisticsCommand({
        Namespace: ns, MetricName: metric, Dimensions: [{ Name: 'LoadBalancer', Value: dim }],
        StartTime: start, EndTime: end, Period: 14 * 86_400, Statistics: ['Sum'],
      }));
      return (r.Datapoints ?? []).reduce((s, d) => s + (d.Sum ?? 0), 0);
    } catch {
      return null;
    }
  }

  return {
    demo: false,
    eips: () => cached('inv:eips', async (): Promise<ElasticIp[]> => {
      const r = await send<{ Addresses?: any[] }>(deps.ec2, new DescribeAddressesCommand({}));
      return (r.Addresses ?? []).map((a) => ({ allocationId: a.AllocationId ?? '', publicIp: a.PublicIp ?? '', name: tag(a.Tags, 'Name'), associated: Boolean(a.AssociationId) }));
    }),
    volumes: () => cached('inv:volumes', async (): Promise<Volume[]> => {
      const vols = await paginate((NextToken) => send<any>(deps.ec2, new DescribeVolumesCommand({ NextToken })), (r) => r.Volumes, (r) => r.NextToken);
      return vols.map((v: any) => ({ id: v.VolumeId, name: tag(v.Tags, 'Name'), sizeGiB: v.Size ?? 0, type: v.VolumeType ?? '', state: v.State ?? '', attachedTo: v.Attachments?.[0]?.InstanceId ?? null, createTime: day(v.CreateTime) }));
    }),
    instances: () => cached('inv:instances', async (): Promise<Instance[]> => {
      const res = await paginate((NextToken) => send<any>(deps.ec2, new DescribeInstancesCommand({ NextToken })), (r) => r.Reservations, (r) => r.NextToken);
      return res.flatMap((r: any) => r.Instances ?? []).map((i: any) => ({
        id: i.InstanceId,
        name: tag(i.Tags, 'Name') || i.InstanceId,
        type: i.InstanceType ?? '',
        state: i.State?.Name ?? '',
        launchTime: day(i.LaunchTime),
        stoppedSince: i.State?.Name === 'stopped' ? parseStoppedSince(i.StateTransitionReason) : null,
        environment: normalizeEnvironment(tag(i.Tags, 'Environment')),
        volumeIds: (i.BlockDeviceMappings ?? []).map((b: any) => b.Ebs?.VolumeId).filter(Boolean),
      }));
    }),
    snapshots: () => cached('inv:snapshots', async (): Promise<Snapshot[]> => {
      const snaps = await paginate((NextToken) => send<any>(deps.ec2, new DescribeSnapshotsCommand({ OwnerIds: ['self'], NextToken })), (r) => r.Snapshots, (r) => r.NextToken);
      return snaps.map((s: any) => ({ id: s.SnapshotId, sizeGiB: s.VolumeSize ?? 0, startTime: day(s.StartTime), description: s.Description ?? '' }));
    }),
    loadBalancers: () => cached('inv:lbs', async (): Promise<LoadBalancer[]> => {
      const lbs = await paginate((Marker) => send<any>(deps.elb, new DescribeLoadBalancersCommand({ Marker })), (r) => r.LoadBalancers, (r) => r.NextMarker);
      return Promise.all(lbs.map(async (l: any) => {
        const base = { arn: l.LoadBalancerArn as string, name: l.LoadBalancerName as string, type: l.Type as string, createdTime: day(l.CreatedTime) };
        const tgs = await send<any>(deps.elb, new DescribeTargetGroupsCommand({ LoadBalancerArn: base.arn }));
        let targets = 0;
        for (const tg of tgs.TargetGroups ?? []) {
          const h = await send<any>(deps.elb, new DescribeTargetHealthCommand({ TargetGroupArn: tg.TargetGroupArn }));
          targets += (h.TargetHealthDescriptions ?? []).length;
        }
        return { ...base, targets, traffic14d: await traffic(base) };
      }));
    }),
    rds: () => cached('inv:rds', async (): Promise<RdsInstance[]> => {
      const dbs = await paginate((Marker) => send<any>(deps.rds, new DescribeDBInstancesCommand({ Marker })), (r) => r.DBInstances, (r) => r.Marker);
      return dbs.map((d: any) => ({ id: d.DBInstanceIdentifier, instanceClass: d.DBInstanceClass ?? '', engine: d.Engine ?? '', status: d.DBInstanceStatus ?? '' }));
    }),
  };
}
