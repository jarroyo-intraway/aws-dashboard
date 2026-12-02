const LOCALE = 'es-AR';
const usd = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compactFmt = new Intl.NumberFormat(LOCALE, { notation: 'compact', maximumFractionDigits: 1 });
const pct = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function formatUSD(n: number, opts: { compact?: boolean } = {}): string {
  const body = opts.compact && Math.abs(n) >= 1000 ? compactFmt.format(n) : opts.compact ? Math.round(n).toString() : usd.format(n);
  return `US$ ${body}`;
}

export function formatPct(n: number | null | undefined, opts: { signed?: boolean } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const sign = opts.signed ? (n > 0 ? '+' : n < 0 ? '−' : '') : n < 0 ? '−' : '';
  return `${sign}${pct.format(Math.abs(n))} %`;
}

export function relativeTime(ms: number, now = Date.now()): string {
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 60) return 'hace instantes';
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  return `hace ${Math.floor(s / 86400)} d`;
}

export function monthLabel(date: string, opts: { long?: boolean } = {}): string {
  const d = new Date(`${date.slice(0, 7)}-01T12:00:00Z`);
  if (opts.long) return new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
  const m = new Intl.DateTimeFormat(LOCALE, { month: 'short', timeZone: 'UTC' }).format(d).replace('.', '');
  return `${m} ${d.getUTCFullYear()}`;
}

export function dayLabel(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  return new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(d).replace('.', '');
}

/** Nombres de servicio más cortos para gráficos ("Amazon Simple Storage Service" → "Simple Storage Service (S3)"). */
const SERVICE_ALIASES: Record<string, string> = {
  'Amazon Simple Storage Service': 'S3',
  'Amazon Elastic Compute Cloud - Compute': 'EC2 (cómputo)',
  'EC2 - Other': 'EC2 (otros: EBS, NAT, IPs)',
  'Amazon Elastic Load Balancing': 'Load Balancers',
  'Amazon Virtual Private Cloud': 'VPC',
  'Amazon Relational Database Service': 'RDS',
  'Amazon Elastic Container Service for Kubernetes': 'EKS',
  'Savings Plans for AWS Compute usage': 'Savings Plans',
  'Amazon CloudWatch': 'CloudWatch',
  'AWS WAF': 'WAF',
};
export function shortService(name: string): string {
  return SERVICE_ALIASES[name] ?? name.replace(/^(Amazon|AWS)\s+/, '').replace(/\s*\(Amazon Bedrock Edition\)/, ' (Bedrock)');
}

export function formatDateTime(ms: number, timeZone?: string): string {
  const d = new Date(ms);
  const date = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric', timeZone }).format(d).replace('.', '').replace(/ de /g, ' ');
  const time = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone }).format(d);
  return `${date}, ${time}`;
}
