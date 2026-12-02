export type Money = number;
export interface Point { date: string; amount: Money }
export interface Slice { key: string; amount: Money }
export interface Section<T> { data?: T; error?: string }
export interface DateRange { start: string; end: string }
export interface GroupedPoint { date: string; groups: Slice[] }
export type Granularity = 'MONTHLY' | 'DAILY';
export interface GroupKey { type: 'DIMENSION' | 'TAG'; key: string }

export interface Ec2Item {
  id: string; name: string; type: string; state?: string; finding: string;
  cpuMax?: number; memMax?: number; recommendedType?: string; monthlySavings?: Money;
}
export interface EbsItem { id: string; type: string; sizeGiB: number; finding: string; monthlySavings?: Money }
export interface IdleItem { id: string; resourceType: string; finding: string; description: string; monthlySavings: Money }
export interface SavingsPlansInfo { utilizationPct: number; netSavings: Money; coveragePct: number; onDemandCost: Money }
export interface ForecastPoint { date: string; mean: Money; low: Money; high: Money }
export interface RightsizingInfo { count: number; monthlySavings: Money }

export interface DataSource {
  readonly demo: boolean;
  monthly(range: DateRange): Promise<Point[]>;
  daily(range: DateRange): Promise<Point[]>;
  groupBy(range: DateRange, by: GroupKey, granularity?: Granularity): Promise<GroupedPoint[]>;
  environmentCosts(range: DateRange, granularity: Granularity): Promise<GroupedPoint[]>;
  /** Top servicios por ambiente normalizado, sumando todo el rango. */
  environmentServices(range: DateRange): Promise<Record<string, Slice[]>>;
  savingsPlans(range: DateRange): Promise<SavingsPlansInfo>;
  /** Pronóstico mensual de AWS (intervalo 80 %); el primer mes puede ser parcial. */
  forecast(range: DateRange): Promise<ForecastPoint[]>;
  rightsizing(): Promise<RightsizingInfo>;
  ec2(): Promise<Ec2Item[]>;
  ebs(): Promise<EbsItem[]>;
  idle(): Promise<IdleItem[]>;
}

// ---- Inventario directo (EC2, ELBv2, CloudWatch, RDS) ----
export interface ElasticIp { allocationId: string; publicIp: string; name: string; associated: boolean }
export interface Volume { id: string; name: string; sizeGiB: number; type: string; state: string; attachedTo: string | null; createTime: string }
export interface Instance { id: string; name: string; type: string; state: string; launchTime: string; stoppedSince: string | null; environment: string; volumeIds: string[] }
export interface Snapshot { id: string; sizeGiB: number; startTime: string; description: string }
export interface LoadBalancer { arn: string; name: string; type: string; createdTime: string; targets: number; traffic14d: number | null }
export interface RdsInstance { id: string; instanceClass: string; engine: string; status: string }

export interface InventorySource {
  readonly demo: boolean;
  eips(): Promise<ElasticIp[]>;
  volumes(): Promise<Volume[]>;
  instances(): Promise<Instance[]>;
  snapshots(): Promise<Snapshot[]>;
  loadBalancers(): Promise<LoadBalancer[]>;
  rds(): Promise<RdsInstance[]>;
}
