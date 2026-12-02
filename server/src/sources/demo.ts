import { addDays } from '../domain/dates.js';
import type { DataSource, DateRange, Granularity, GroupKey, GroupedPoint, Point, Slice, Ec2Item, EbsItem, IdleItem } from './types.js';

/** Datos de ejemplo deterministas: desarrollo local, tests y respaldo si AWS falla en la demo. */

const round2 = (n: number) => Math.round(n * 100) / 100;
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10_000) / 10_000;
}

const MONTHLY_BASE = [4702, 4868, 3987, 4782, 3824, 3631, 3382, 2288, 2802, 2950, 2807, 2760];

const SHARES: Record<string, Array<[string, number]>> = {
  SERVICE: [
    ['Amazon Elastic Load Balancing', 0.17], ['EC2 - Other', 0.145], ['Savings Plans for AWS Compute usage', 0.12],
    ['Amazon Simple Storage Service', 0.115], ['Amazon Bedrock', 0.135], ['Amazon Virtual Private Cloud', 0.1],
    ['Amazon Relational Database Service', 0.09], ['Amazon Elastic Compute Cloud - Compute', 0.075],
    ['Amazon Elastic Container Service for Kubernetes', 0.026], ['AWS WAF', 0.013], ['AWS Cost Explorer', 0.004],
  ],
  USAGE_TYPE: [
    ['LoadBalancerUsage', 0.17], ['USE1-MP:USE1_InputTokenCount-Units', 0.13], ['EC2SP:m6i.3yrNoUpfront', 0.12],
    ['DataTransfer-Out-Bytes', 0.11], ['USE1-PublicIPv4:InUseAddress', 0.1], ['DataTransfer-Regional-Bytes', 0.075],
    ['BoxUsage:m6i.large', 0.074], ['EBS:VolumeUsage.gp3', 0.048], ['InstanceUsage:db.m7g.large', 0.043],
  ],
  INSTANCE_TYPE: [['m6i.large', 0.5], ['db.m7g.large', 0.25], ['db.t4g.medium', 0.1], ['m7i.xlarge', 0.08], ['t3.large', 0.05], ['t3.nano', 0.02]],
  REGION: [['us-east-1', 0.998], ['global', 0.002]],
  'TAG:Environment': [['Sin etiqueta', 0.49], ['QA', 0.39], ['dev', 0.09], ['iw-qa-0', 0.02], ['DEV', 0.01]],
  'TAG:environment': [['Sin etiqueta', 0.76], ['qa', 0.115], ['iw-qa-0', 0.105], ['dev', 0.02]],
  'TAG:Project': [['Sin etiqueta', 0.52], ['bu-iway-qa-0', 0.23], ['dev7-lab-1', 0.12], ['ai-metrics', 0.05], ['dev3-lab-0', 0.04], ['csr-qa-0', 0.04]],
  'TAG:Owner': [['Sin etiqueta', 0.5], ['equipo-technology', 0.24], ['equipo-dev7', 0.14], ['dev', 0.09], ['equipo-dev3', 0.02], ['equipo-wifi', 0.01]],
  'TAG:Name': [['Sin etiqueta', 0.33], ['bu-iway-qa-0-karpenter', 0.3], ['bastion_host_ssm_bu_iway_qa_0', 0.05], ['alex-test-instance', 0.02]],
  ENV: [['Sin etiqueta', 0.45], ['QA', 0.42], ['Desarrollo', 0.12], ['Producción', 0.01]],
};

const monthStarts = (r: DateRange) => {
  const out: string[] = [];
  const d = new Date(`${r.start.slice(0, 7)}-01T00:00:00Z`);
  while (d.toISOString().slice(0, 10) < r.end) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
};
const daysIn = (r: DateRange) => {
  const out: string[] = [];
  for (let d = r.start; d < r.end; d = addDays(d, 1)) out.push(d);
  return out;
};
const monthAmount = (date: string) => {
  // MONTHLY_BASE[0] = dic 2025; meses posteriores al último valor repiten el último.
  const since = (Number(date.slice(0, 4)) - 2025) * 12 + Number(date.slice(5, 7)) - 12;
  const idx = Math.min(MONTHLY_BASE.length - 1, Math.max(0, since));
  return MONTHLY_BASE[idx] * (0.97 + hash(date) * 0.06);
};
const dayAmount = (date: string) => (monthAmount(date.slice(0, 7) + '-01') / 30) * (0.85 + hash(date) * 0.3);

/** Fracción del mes cubierta por el rango (el mes en curso es parcial). */
function coverage(monthStart: string, r: DateRange): number {
  const next = new Date(`${monthStart}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const end = next.toISOString().slice(0, 10) < r.end ? next.toISOString().slice(0, 10) : r.end;
  const start = monthStart > r.start ? monthStart : r.start;
  const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
  return days(start, end) / days(monthStart, next.toISOString().slice(0, 10));
}

function points(r: DateRange, g: Granularity): Point[] {
  return g === 'MONTHLY'
    ? monthStarts(r).map((date) => ({ date, amount: round2(monthAmount(date) * coverage(date, r)) }))
    : daysIn(r).map((date) => ({ date, amount: round2(dayAmount(date)) }));
}

function split(total: number, shares: Array<[string, number]>, seed: string): Slice[] {
  return shares
    .map(([key, s]) => ({ key, amount: round2(total * s * (0.9 + hash(seed + key) * 0.2)) }))
    .sort((a, b) => b.amount - a.amount);
}

const grouped = (r: DateRange, g: Granularity, shares: Array<[string, number]>): GroupedPoint[] =>
  points(r, g).map((p) => ({ date: p.date, groups: split(p.amount, shares, p.date) }));

const EC2: Ec2Item[] = [
  { id: 'i-0a18f3c2fcf4d6e01', name: 'bu-iway-qa-0-karpenter', type: 'm6i.large', state: 'running', finding: 'OPTIMIZED', cpuMax: 76.55, recommendedType: 'm7i-flex.large', monthlySavings: 0.12 },
  { id: 'i-0b27e4d3aa1c9f202', name: 'bu-iway-qa-0-karpenter', type: 'm6i.large', state: 'running', finding: 'OPTIMIZED', cpuMax: 68.2, recommendedType: 'm7i-flex.large', monthlySavings: 0.12 },
  { id: 'i-0c36d5e4bb2d8e303', name: 'bu-iway-qa-0-karpenter', type: 'm6i.large', state: 'running', finding: 'OPTIMIZED', cpuMax: 59.8 },
  { id: 'i-0d45c6f5cc3e7d404', name: 'bastion_host_ssm_bu_iway_qa_0', type: 't3.nano', state: 'stopped', finding: 'OPTIMIZED', cpuMax: 3.1 },
  { id: 'i-0e54b7a6dd4f6c505', name: 'i-0e54b7a6dd4f6c505', type: 't3.large', state: 'running', finding: 'OVER_PROVISIONED', cpuMax: 9.4, memMax: 5.42, recommendedType: 't3.small', monthlySavings: 45.26 },
];

const EBS: EbsItem[] = Array.from({ length: 24 }, (_, i) => {
  const h = hash(`vol${i}`);
  return {
    id: `vol-0${(1e15 + Math.floor(h * 1e15)).toString(16).slice(0, 16)}`,
    type: h > 0.8 ? 'gp2' : 'gp3',
    sizeGiB: [5, 8, 20, 30, 50, 100][Math.floor(h * 6)],
    finding: h > 0.8 ? 'NotOptimized' : 'Optimized',
    ...(h > 0.8 ? { monthlySavings: round2(h * 2) } : {}),
  };
});

const IDLE: IdleItem[] = [
  { id: 'vol-0f1e2d3c4b5a69788', resourceType: 'EBSVolume', finding: 'Unattached', description: 'Volumen EBS sin adjuntar a ninguna instancia.', monthlySavings: 8 },
  { id: 'vol-0e2d3c4b5a6978891', resourceType: 'EBSVolume', finding: 'Unattached', description: 'Volumen EBS sin adjuntar a ninguna instancia.', monthlySavings: 4 },
  { id: 'vol-0d3c4b5a697889a02', resourceType: 'EBSVolume', finding: 'Idle', description: 'Sin operaciones de lectura/escritura en el periodo.', monthlySavings: 2.4 },
  { id: 'vol-0c4b5a697889a0b13', resourceType: 'EBSVolume', finding: 'Idle', description: 'Sin operaciones de lectura/escritura en el periodo.', monthlySavings: 1.6 },
  { id: 'intraway-iw-dev-terraform-tfstates', resourceType: 'DynamoDBTable', finding: 'Idle', description: 'Tabla sin lecturas ni escrituras en el periodo.', monthlySavings: 0.57 },
  { id: 'vol-0b5a697889a0b1c24', resourceType: 'EBSVolume', finding: 'Unattached', description: 'Volumen EBS sin adjuntar a ninguna instancia.', monthlySavings: 0.4 },
  { id: 'vol-0a697889a0b1c2d35', resourceType: 'EBSVolume', finding: 'Idle', description: 'Sin operaciones de lectura/escritura en el periodo.', monthlySavings: 0.4 },
  { id: 'terraform-locks-dev7', resourceType: 'DynamoDBTable', finding: 'Idle', description: 'Tabla sin lecturas ni escrituras en el periodo.', monthlySavings: 0.3 },
];

export function createDemoSource(): DataSource {
  return {
    demo: true,
    monthly: async (r) => points(r, 'MONTHLY'),
    daily: async (r) => points(r, 'DAILY'),
    groupBy: async (r, by: GroupKey, g: Granularity = 'MONTHLY') =>
      grouped(r, g, SHARES[by.type === 'TAG' ? `TAG:${by.key}` : by.key] ?? [['Otros', 1]]),
    environmentCosts: async (r, g) => grouped(r, g, SHARES.ENV),
    environmentServices: async (r) => {
      const total = points(r, 'MONTHLY').reduce((s, p) => s + p.amount, 0);
      return Object.fromEntries(
        split(total, SHARES.ENV, 'env').map((e) => [e.key, split(e.amount, SHARES.SERVICE, e.key).slice(0, 8)]),
      );
    },
    savingsPlans: async () => ({ utilizationPct: 100, netSavings: 414.58, coveragePct: 80.89, onDemandCost: 328.84 }),
    forecast: async (r) =>
      monthStarts(r).map((date) => {
        const mean = round2(monthAmount(date) * coverage(date, r));
        return { date, mean, low: round2(mean * 0.92), high: round2(mean * 1.08) };
      }),
    rightsizing: async () => ({ count: 2, monthlySavings: 45.26 }),
    ec2: async () => EC2,
    ebs: async () => EBS,
    idle: async () => IDLE,
  };
}
