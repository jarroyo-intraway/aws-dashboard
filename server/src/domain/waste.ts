import type { ElasticIp, Volume, Instance, Snapshot, LoadBalancer, IdleItem, Money } from '../sources/types.js';

/** Precios de lista us-east-1 (la Pricing API está denegada): estimaciones mensuales. */
export const PRICES = {
  eipMonthly: 3.6, // US$0,005/h
  lbMonthly: 16.43, // ALB/NLB, US$0,0225/h sin LCU
  snapshotGbMonth: 0.05,
  volumeGbMonth: { gp2: 0.1, gp3: 0.08, io1: 0.125, io2: 0.125, st1: 0.045, sc1: 0.015, standard: 0.05 } as Record<string, number>,
};
const REGION = 'us-east-1';
const STOPPED_DAYS = 30;
const SNAPSHOT_DAYS = 90;

export type WasteKind = 'eip' | 'volume' | 'instance' | 'snapshot' | 'loadBalancer' | 'idle';
export interface WasteFinding {
  kind: WasteKind;
  resourceId: string;
  name: string;
  reason: string;
  monthlyCost: Money;
  command: string;
}

export interface WasteInput {
  eips: ElasticIp[];
  volumes: Volume[];
  instances: Instance[];
  snapshots: Snapshot[];
  loadBalancers: LoadBalancer[];
  idle: IdleItem[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const daysSince = (date: string, now: Date) => (now.getTime() - Date.parse(`${date}T00:00:00Z`)) / 86_400_000;
const volumeCost = (v: Pick<Volume, 'sizeGiB' | 'type'>) => r2(v.sizeGiB * (PRICES.volumeGbMonth[v.type] ?? PRICES.volumeGbMonth.gp3));

const EC2_VOLUME_RM = 'aws ec2 delete-volume';
const EC2_TERMINATE = 'aws ec2 terminate-instances';

function idleCommand(i: IdleItem): string {
  switch (i.resourceType) {
    case 'DynamoDBTable':
      return `aws dynamodb delete-table --table-name ${i.id} --region ${REGION}`;
    case 'EBSVolume':
      return `${EC2_VOLUME_RM} --volume-id ${i.id} --region ${REGION} --dry-run`;
    case 'EC2Instance':
      return `${EC2_TERMINATE} --instance-ids ${i.id} --region ${REGION} --dry-run`;
    default:
      return `# Revisar manualmente: ${i.resourceType} ${i.id}`;
  }
}

/** Recursos que conviene eliminar. La app nunca los borra: solo propone el comando. */
export function findWaste(inv: WasteInput, now: Date): WasteFinding[] {
  const out: WasteFinding[] = [];
  const volById = new Map(inv.volumes.map((v) => [v.id, v]));

  for (const e of inv.eips.filter((x) => !x.associated)) {
    out.push({
      kind: 'eip',
      resourceId: e.allocationId,
      name: e.name || e.publicIp,
      reason: `IP elástica ${e.publicIp} sin asociar: AWS la cobra igual`,
      monthlyCost: PRICES.eipMonthly,
      command: `aws ec2 release-address --allocation-id ${e.allocationId} --region ${REGION} --dry-run`,
    });
  }
  for (const v of inv.volumes.filter((x) => x.state === 'available')) {
    out.push({
      kind: 'volume',
      resourceId: v.id,
      name: v.name || v.id,
      reason: `Volumen ${v.type} de ${v.sizeGiB} GiB sin adjuntar a ninguna instancia`,
      monthlyCost: volumeCost(v),
      command: `${EC2_VOLUME_RM} --volume-id ${v.id} --region ${REGION} --dry-run`,
    });
  }
  for (const i of inv.instances) {
    if (i.state !== 'stopped' || !i.stoppedSince || daysSince(i.stoppedSince, now) <= STOPPED_DAYS) continue;
    const attached = new Set([...i.volumeIds, ...inv.volumes.filter((v) => v.attachedTo === i.id).map((v) => v.id)]);
    const cost = r2([...attached].reduce((s, id) => s + (volById.has(id) ? volumeCost(volById.get(id)!) : 0), 0));
    out.push({
      kind: 'instance',
      resourceId: i.id,
      name: i.name,
      reason: `Instancia ${i.type} detenida desde ${i.stoppedSince}: sus discos se siguen cobrando`,
      monthlyCost: cost,
      command: `${EC2_TERMINATE} --instance-ids ${i.id} --region ${REGION} --dry-run`,
    });
  }
  for (const s of inv.snapshots.filter((x) => daysSince(x.startTime, now) > SNAPSHOT_DAYS)) {
    out.push({
      kind: 'snapshot',
      resourceId: s.id,
      name: s.description || s.id,
      reason: `Snapshot de ${s.sizeGiB} GiB creado el ${s.startTime}`,
      monthlyCost: r2(s.sizeGiB * PRICES.snapshotGbMonth),
      command: `aws ec2 delete-snapshot --snapshot-id ${s.id} --region ${REGION} --dry-run`,
    });
  }
  for (const lb of inv.loadBalancers) {
    if (lb.type !== 'application' && lb.type !== 'network') continue;
    const reason =
      lb.targets === 0 ? 'Load balancer sin destinos registrados' : lb.traffic14d === 0 ? 'Load balancer sin tráfico en los últimos 14 días' : null;
    if (!reason) continue;
    out.push({
      kind: 'loadBalancer',
      resourceId: lb.arn,
      name: lb.name,
      reason,
      monthlyCost: PRICES.lbMonthly,
      command: `aws elbv2 delete-load-balancer --load-balancer-arn ${lb.arn} --region ${REGION}`,
    });
  }
  const seen = new Set(out.map((f) => f.resourceId));
  for (const i of inv.idle.filter((x) => !seen.has(x.id))) {
    out.push({
      kind: 'idle',
      resourceId: i.id,
      name: i.id,
      reason: i.description || `${i.resourceType} ocioso según Compute Optimizer`,
      monthlyCost: r2(i.monthlySavings),
      command: idleCommand(i),
    });
  }
  return out.sort((a, b) => b.monthlyCost - a.monthlyCost);
}

export const KIND_LABEL: Record<WasteKind, string> = {
  eip: 'IP elástica',
  volume: 'Volumen EBS',
  instance: 'Instancia EC2',
  snapshot: 'Snapshot',
  loadBalancer: 'Load balancer',
  idle: 'Recurso ocioso',
};

export function buildCleanupScript(findings: WasteFinding[], now: Date): string {
  const total = r2(findings.reduce((s, f) => s + f.monthlyCost, 0));
  const lines = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    `# Limpieza AWS generada por Consumo AWS el ${now.toISOString().slice(0, 10)} (${REGION})`,
    `# ${findings.length} recursos, ahorro estimado US$${total}/mes.`,
    '# Los comandos con --dry-run solo validan permisos: quita esa opción para ejecutar de verdad.',
    '# Revisa cada recurso antes de borrar. Los load balancers y tablas no admiten --dry-run.',
    '',
  ];
  for (const f of findings) lines.push(`# ${KIND_LABEL[f.kind]} | ${f.name} | ${f.reason} | ~US$${f.monthlyCost}/mes`, f.command, '');
  return lines.join('\n');
}

export function buildClaudePrompt(findings: WasteFinding[], now: Date): string {
  const total = r2(findings.reduce((s, f) => s + f.monthlyCost, 0));
  const list = findings
    .map((f, i) => `${i + 1}. [${KIND_LABEL[f.kind]}] ${f.resourceId} (${f.name}): ${f.reason}. ~US$${f.monthlyCost}/mes.\n   Comando sugerido: ${f.command}`)
    .join('\n');
  return `Eres un ingeniero de nube encargado de limpiar recursos sin uso en la cuenta de AWS de la empresa (región ${REGION}).
El tablero "Consumo AWS" detectó el ${now.toISOString().slice(0, 10)} estos ${findings.length} recursos candidatos a eliminar, con un ahorro estimado de US$${total}/mes:

${list}

Sigue este procedimiento, sin saltarte pasos:
1. Verifica con la AWS CLI que cada recurso sigue existiendo y sigue sin uso (describe-addresses, describe-volumes, describe-instances, describe-target-health y métricas de CloudWatch de los últimos 14 días). Si alguno ya no cumple la condición, sácalo de la lista y explica por qué.
2. Revisa los tags (Environment, Project, Owner, Name). No toques nada de producción ni recursos cuyo dueño no puedas determinar: lístalos aparte para revisión humana.
3. Antes de borrar volúmenes o terminar instancias, crea un snapshot de respaldo de cada volumen y anota su id.
4. Ejecuta primero cada comando con --dry-run cuando AWS lo admita.
5. Muéstrame el plan final (recurso, acción, respaldo, ahorro) y pide mi confirmación explícita antes de ejecutar cualquier borrado real. Ejecuta de a un recurso y verifica el resultado de cada comando.
6. Al terminar, entrega un resumen: qué se eliminó, qué se dejó y por qué, los ids de los snapshots de respaldo y el ahorro mensual logrado.`;
}
