# AWS Dashboard — Diseño

Fecha: 2026-12-02 · Estado: borrador para aprobación

## Intención y el porqué

Una app web con login para que el equipo vea **qué recursos de AWS hay en uso en cada
ambiente (dev, QA, …) y cuánto cuestan**. Se presenta en una **workshop**: el objetivo
explícito es impresionar al equipo con la estructura y el alcance, sacando el máximo de
un usuario IAM con permisos limitados.

## Restricciones (verificadas contra la cuenta 949023025453, usuario `Lenadro_Prueba`)

| API | Acceso | Qué aporta |
|-----|--------|-----------|
| Cost Explorer `GetCostAndUsage` (MONTHLY / DAILY, GroupBy DIMENSION y TAG) | ✅ | Historial 12 meses, diario, por servicio, usage type, instance type, región, tags |
| `GetDimensionValues` | ✅ | Tipos de instancia en uso |
| Savings Plans utilization / coverage, RI coverage | ✅ | Ahorro y cobertura |
| `GetRightsizingRecommendation` | ✅ | Recomendaciones EC2 |
| Anomalies / monitors | ✅ (vacío hoy) | Se muestra si hay datos |
| Compute Optimizer: EC2, EBS, ASG, idle, summaries | ✅ | **Inventario real**: 5 EC2 con CPU/memoria, 69 volúmenes EBS, 23 recursos ociosos con ahorro |
| Forecast, GetTags, cost categories, cost-with-resources, hourly | ❌ | — |
| EC2/RDS/S3/EKS/ECS/Lambda describe, CloudWatch, Pricing, Organizations | ❌ | — |

- Cada llamada a Cost Explorer cuesta **US$0,01** → caché obligatoria en el backend.
- Credenciales de AWS **solo en el servidor**, nunca en el navegador.
- Región `us-east-1` (concentra ~100% del gasto). Una sola cuenta.
- Tags de ambiente inconsistentes: claves `Environment` y `environment`; valores `dev`,
  `DEV`, `Development`, `QA`, `qa`, `iw-qa-0`, `Production`, vacío. ~50% del gasto sin tag.

## Objetivos

1. **Login** con sesión segura.
2. **Resumen**: KPIs (gasto mes en curso, mes anterior, variación, proyección propia de
   cierre de mes, ahorro Savings Plans, ahorro potencial por recursos ociosos), tendencia
   12 meses, gasto diario 30 días, top servicios.
3. **Ambientes**: gasto por ambiente normalizado (Desarrollo, QA, Producción, Sin etiqueta),
   tendencia y top servicios por ambiente; desglose por `Project` y `Owner` (equipos).
4. **Inventario**: instancias EC2 y volúmenes EBS (Compute Optimizer) con tipo, uso de
   CPU/memoria, estado de optimización; filtros y búsqueda. Tipos de instancia/BD en uso
   (Cost Explorer).
5. **Optimización**: recursos ociosos y su ahorro, rightsizing, cobertura/uso de Savings
   Plans, "salud de etiquetado" (% del gasto sin tag de ambiente).
6. **Explorador**: agrupar el costo por dimensión (servicio, usage type, tipo de instancia,
   región, tag) y rango de fechas.
7. Desplegado en **Railway** desde este repo.

## No-objetivos

- Modificar recursos de AWS (la app es solo lectura).
- Multi-cuenta, multi-región, alertas por email/Slack.
- Gestión de usuarios desde la UI (alta/baja vía variable de entorno).

## Anti-objetivos (fracaso aunque "funcione")

- Que se vea como una plantilla genérica de admin.
- Exponer credenciales de AWS o permitir acceso sin login.
- Generar costo descontrolado en Cost Explorer (sin caché o sin límite al refresco).
- Mostrar cifras que no cuadren con la consola de AWS.

## Enfoques considerados

1. **React (Vite + TS) + backend Node en un solo servicio Railway** — **elegido por el usuario.**
   Backend con credenciales, login y caché; UI con Tailwind + componentes estilo
   shadcn/ui (Radix), Recharts, Framer Motion. Diseño propio a costa de más armado.
2. Misma arquitectura con Mantine/Ant Design: más rápido, aspecto más genérico.
3. Snapshot estático a JSON: barato y sin credenciales vivas, pero sin datos en vivo.

## Lo decidido

- Frontend: React + Vite + TypeScript, Tailwind, Radix/shadcn-style, Recharts,
  Framer Motion, TanStack Query, React Router. UI en español.
- Backend: Node 22 + TypeScript, AWS SDK v3. Un solo servicio que sirve la API (`/api/*`)
  y el SPA compilado.
- Deploy: Railway, con las variables de entorno existentes.

## Decisiones del builder (mis llamadas, marcadas para revisión)

- **Framework HTTP**: Hono sobre `@hono/node-server`. Monorepo simple: `server/` y `web/`,
  un `package.json` raíz con workspaces.
- **Auth**: usuarios en `AUTH_USERS` (`usuario:hashBcrypt` separados por coma), JWT firmado
  con `JWT_SECRET` en cookie `httpOnly; Secure; SameSite=Lax`, 8 h. Límite de intentos de
  login por IP. Usuario inicial `admin` con contraseña generada que se entrega en privado.
- **Caché**: en memoria con TTL (Cost Explorer 6 h, Compute Optimizer 12 h), deduplicación
  de peticiones simultáneas. Botón "Actualizar" que fuerza refresco con un mínimo de
  10 min entre refrescos. La UI muestra "datos de hace X".
- **Normalización de ambiente**: GroupBy con ambas claves (`Environment`, `environment`);
  por fila se prefiere `Environment` y si está vacío se usa `environment`. Mapeo:
  `dev|DEV|Development` → Desarrollo; `QA|qa|iw-qa-*` → QA; `Production|prod` → Producción;
  vacío → Sin etiqueta; otro → se muestra tal cual. El mapeo vive en un archivo de config.
- **Proyección de cierre de mes**: promedio diario de los últimos 7 días completos ×
  días restantes + gasto acumulado (el forecast de AWS está denegado). Se rotula como
  estimación.
- **Costo**: `UnblendedCost` como métrica principal, igual que la vista por defecto de
  Cost Explorer en la consola (incluye créditos/impuestos tal como los devuelve CE). Es la
  referencia contra la que deben cuadrar las cifras; se indica en un tooltip.
- **Tags disponibles** (verificados por GroupBy, `GetTags` está denegado): `Environment`,
  `environment`, `Project` (p. ej. `bu-iway-qa-0`, `dev7-lab-1`), `Owner` (p. ej.
  `equipo-dev7`, `equipo-technology`), `Name`. El explorador ofrece solo estas claves.
- **Presupuesto de llamadas a Cost Explorer**: contador en memoria con tope diario de 300
  llamadas (~US$3/día); al superarlo se sirve la caché y se avisa en la UI. El explorador
  cachea por combinación (dimensión, rango) 6 h.
- **Variables de entorno**: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`,
  `AWS_DEFAULT_REGION` (ya existen en el entorno de trabajo), más `JWT_SECRET` y
  `AUTH_USERS` nuevas. Se crea un proyecto/servicio nuevo en Railway con `RAILWAY_TOKEN`;
  no se reemplaza nada existente. Durante el desarrollo se usan las credenciales reales
  (con caché) para validar cifras.
- **Modo demo**: sin credenciales AWS el backend sirve datos de ejemplo (para desarrollo
  local, tests y si AWS falla durante la demo), con una insignia visible "Demo".
- **Errores parciales**: si una fuente falla (p. ej. Compute Optimizer), esa sección muestra
  un estado de error y el resto sigue funcionando.
- **Estética**: dark-first con toggle claro, dirección visual definida con la skill
  frontend-design al implementar.
- **Pruebas**: Vitest en backend (normalización, proyección, auth, caché) y en utilidades
  del frontend; verificación final con Playwright (login + navegación + capturas).

## Lo que queda al builder

Dirección estética concreta, layout de cada página, componentes, nombres internos,
estructura exacta de endpoints.
