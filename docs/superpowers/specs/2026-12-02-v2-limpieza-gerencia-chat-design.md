# AWS Dashboard v2 — Limpieza, actualización automática, gerencia y chat IA

Fecha: 2026-12-02 · Estado: aprobado por el usuario ("puedes empezar ya")

## Intención

Ampliar el tablero para la workshop: pasar de *ver* el gasto a *actuar* sobre él (qué borrar y cómo),
anticipar costos para gerencia y conversar con los datos mediante una IA.

## Cambio de contexto (verificado 2026-12-02)

El usuario IAM ganó permisos de lectura: EC2 (instancias, volúmenes, IPs elásticas, snapshots), ELBv2,
RDS, EKS, CloudWatch, `ce:GetCostForecast`, `ce:GetTags`. Hallazgos: 15 instancias, 78 volúmenes,
73 IPs elásticas, 33 load balancers, 4 RDS. Sigue denegado: S3, Lambda, DynamoDB, Bedrock.
Las credenciales quedaron inválidas a las 16:30 UTC (rotación); el código se valida con datos demo
y se verifica en vivo cuando haya claves nuevas.

## Objetivos

1. **Limpieza** (`/limpieza`): recursos que conviene eliminar, con motivo, costo mensual estimado,
   comando AWS CLI exacto (con `--dry-run` cuando AWS lo admite), script completo copiable/descargable
   y un **prompt para Claude Code** que haga la limpieza verificando antes de borrar.
   Reglas:
   - IP elástica sin asociar → `aws ec2 release-address --allocation-id …` · US$3,60/mes
   - Volumen EBS `available` → `aws ec2 delete-volume --volume-id …` · tamaño × precio del tipo
   - Load balancer ALB/NLB sin destinos registrados o sin tráfico en 14 días (CloudWatch) →
     `aws elbv2 delete-load-balancer --load-balancer-arn …` · US$16,43/mes
   - Instancia detenida hace más de 30 días → `aws ec2 terminate-instances --instance-ids …` · costo de sus volúmenes
   - Snapshot de más de 90 días → `aws ec2 delete-snapshot --snapshot-id …` · GiB × US$0,05
   - Ociosos de Compute Optimizer no cubiertos arriba (p. ej. tablas DynamoDB) → comando según tipo
   Precios us-east-1 fijos en código (la Pricing API está denegada), rotulados como estimación.
2. **Actualización automática**: selector en la cabecera (Apagada, 1 h, 6 h, **12 h por defecto**),
   guardado en el navegador; muestra fecha y hora exactas de la última actualización.
3. **Gerencia** (`/gerencia`): pronóstico de AWS (fin de mes + 3 meses, intervalo 80 %) con respaldo
   de regresión lineal propia; servicios que más crecen (últimos 3 meses completos); plan de ahorro
   priorizado (desperdicio, gp2→gp3, Savings Plans, etiquetado) con total potencial y un resumen ejecutivo.
4. **Chat IA**: panel flotante en todas las páginas. Groq (API compatible con OpenAI), modelo
   `openai/gpt-oss-120b` (llama-3.3-70b se apagó en ago-2026). En cada pregunta el servidor adjunta una instantánea compacta del tablero
   (enfoque A). Variables `GROQ_API_KEY` (o `LLM_API_KEY`), `LLM_BASE_URL`, `LLM_MODEL` para cambiar de
   proveedor sin tocar código.

## No-objetivos / anti-objetivos

- La app **nunca ejecuta** borrados ni cambios en AWS (credenciales de solo lectura).
- El chat no inventa cifras: el prompt de sistema le exige usar solo la instantánea y decir cuándo no sabe.
- Sin historial de chat persistente en servidor.

## Enfoques considerados (chat)

- **A. Instantánea en contexto — elegido.** Simple, 1–2 s, sin llamadas extra facturables.
- B. Herramientas (function calling): más flexible, más lento/frágil y cada consulta a CE cuesta.

## Decisiones del builder

- TTL de Cost Explorer pasa de 6 h a **12 h** para alinearse con el refresco por defecto (menos costo).
- Inventario (EC2/ELB/RDS/CloudWatch): TTL 1 h (APIs gratuitas o casi).
- Chat: límite 20 mensajes cada 10 min por usuario; máximo 12 mensajes de historial; respuestas en español.
- Sin clave de IA → `/api/chat` responde 503 con mensaje claro; el resto funciona.

## Plan de implementación (TDD por tarea)

1. `sources/inventory.ts` + demo: EIPs, volúmenes, instancias, snapshots, load balancers (con destinos
   y tráfico 14 d), RDS. Tests con clientes mockeados.
2. `domain/waste.ts`: `findWaste(inv, idle, now)` y `buildCleanupScript` / `buildClaudePrompt`. Tests por regla.
3. `domain/forecast.ts`: `linearForecast(monthly, n)`, `serviceRisers(...)`, `savingsOpportunities(...)`. Tests.
4. Fuente AWS: `forecast(range)` con `GetCostForecast`. Rutas `/api/cleanup`, `/api/insights`; TTL 12 h.
5. `/api/chat` con cliente Groq inyectable, instantánea de contexto, límite por usuario. Tests con fetch falso.
6. Web: selector de actualización + fecha en cabecera (lógica `shouldRefresh` testeada).
7. Web: páginas Limpieza y Gerencia; panel de chat.
8. Verificación: e2e ampliado, capturas, build, push.
