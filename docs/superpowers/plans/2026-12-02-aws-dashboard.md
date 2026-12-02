# AWS Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dashboard web con login que muestra gasto y recursos AWS por ambiente, usando solo Cost Explorer y Compute Optimizer, desplegado en Railway.

**Architecture:** Monorepo npm workspaces: `server/` (Hono + AWS SDK v3, auth JWT, caché en memoria, sirve el SPA compilado) y `web/` (React + Vite). Un solo servicio Railway construido con Dockerfile. El backend expone `/api/*` JSON ya agregado; el frontend solo pinta.

**Tech Stack:** Node 22, TypeScript, Hono, @hono/node-server, @aws-sdk/client-cost-explorer, @aws-sdk/client-compute-optimizer, bcryptjs, jose, Vitest; React 18, Vite, Tailwind CSS, Radix UI, Recharts, Framer Motion, TanStack Query, React Router, lucide-react; Playwright para verificación.

**Spec:** `docs/superpowers/specs/2026-12-02-aws-dashboard-design.md`

## Global Constraints

- UI en español.
- Credenciales AWS solo en `server/`; ninguna respuesta de la API las incluye.
- Métrica: `UnblendedCost`. Región `us-east-1`.
- Caché: Cost Explorer TTL 6 h, Compute Optimizer TTL 12 h; refresco forzado mínimo cada 10 min.
- Tope Cost Explorer: 300 llamadas/día; al superarlo se sirve caché y `meta.budgetExceeded=true`.
- Auth: `AUTH_USERS="user:bcryptHash,..."`, `JWT_SECRET`, cookie `session` httpOnly, Secure (en producción), SameSite=Lax, 8 h. Login: máx 5 intentos fallidos / 15 min por IP.
- Sin credenciales AWS → modo demo con fixtures y `meta.demo=true`.
- Tags del explorador: `Environment`, `environment`, `Project`, `Owner`, `Name`.
- Mapeo de ambiente: `dev|DEV|Development` → `Desarrollo`; `QA|qa|iw-qa-*` → `QA`; `Production|prod` → `Producción`; vacío → `Sin etiqueta`; otro → tal cual. Preferir `Environment`, si vacío `environment`.
- Proyección de cierre: acumulado del mes + promedio diario de los últimos 7 días completos × días restantes; rotulada "Estimación".

## Review Focus

- Mes recién iniciado (día 1–2, menos de 7 días de datos) → la proyección usa los días disponibles, nunca NaN/Infinity. (Task 4)
- Cost Explorer devuelve grupos vacíos o montos "0"/ausentes → ceros y listas vacías, no crash. (Task 5)
- Una fuente falla (AccessDenied en Compute Optimizer) → esa sección responde `{error}` y el resto de la página carga. (Task 6)
- Cookie expirada/manipulada → API 401 y el frontend redirige a `/login` conservando la ruta. (Tasks 2, 8)
- Clic repetido en "Actualizar" o tope diario agotado → se sirve caché con aviso, sin nuevas llamadas facturables. (Task 3)

---

## File Structure

```
package.json                     workspaces, scripts dev/build/test/start
Dockerfile, railway.json, .dockerignore, .gitignore, README.md
server/
  package.json, tsconfig.json, vitest.config.ts
  src/index.ts                   arranque node-server, sirve web/dist
  src/app.ts                     createApp(deps) -> Hono (rutas montadas)
  src/config.ts                  loadConfig(env) -> Config
  src/auth/users.ts              parseUsers, verifyUser
  src/auth/session.ts            signSession, verifySession, requireAuth middleware
  src/auth/rateLimit.ts          createLoginLimiter
  src/auth/routes.ts             /api/auth/login|logout|me
  src/cache/cache.ts             createCache (TTL, inflight dedupe)
  src/cache/budget.ts            createBudget (300/día)
  src/domain/environments.ts     normalizeEnvironment, resolveEnvironment
  src/domain/projection.ts       projectMonthEnd
  src/domain/dates.ts            ranges (mes actual, previo, 12m, 30d)
  src/sources/types.ts           DataSource interface + DTOs
  src/sources/aws.ts             createAwsSource(clients, budget)
  src/sources/demo.ts            createDemoSource()
  src/api/routes.ts              /api/overview|environments|inventory|optimization|explorer|meta|refresh
  src/api/settle.ts              settle(promise) -> {data}|{error}
  test/*.test.ts
web/
  package.json, vite.config.ts, tailwind.config.ts, index.html, tsconfig.json
  src/main.tsx, src/App.tsx (router), src/styles.css (tokens)
  src/lib/api.ts, src/lib/format.ts, src/lib/auth.tsx
  src/components/  AppShell, Sidebar, ThemeToggle, KpiCard, ChartCard, DataTable, Section, StatusBadge, UtilBar, DataFreshness, ErrorState, Skeleton
  src/pages/       Login, Overview, Environments, Inventory, Optimization, Explorer
  test/format.test.ts
e2e/smoke.spec.ts
```

## Shared DTOs (`server/src/sources/types.ts`, re-exportados a `web/src/lib/types.ts` por copia)

```ts
type Money = number; // USD
interface Point { date: string; amount: Money }               // YYYY-MM-DD o YYYY-MM
interface Slice { key: string; amount: Money }
interface Section<T> { data?: T; error?: string }
interface Ec2Item { id: string; name: string; type: string; finding: string; cpuMax?: number; memMax?: number; recommendedType?: string; monthlySavings?: Money }
interface EbsItem { id: string; type: string; sizeGiB: number; finding: string; monthlySavings?: Money }
interface IdleItem { id: string; resourceType: string; finding: string; description: string; monthlySavings: Money }
interface DataSource {
  monthly(months: number): Promise<Point[]>;
  daily(days: number): Promise<Point[]>;
  groupBy(range: {start: string; end: string}, by: {type: 'DIMENSION'|'TAG'; key: string}, granularity?: 'MONTHLY'|'DAILY'): Promise<{date: string; groups: Slice[]}[]>;
  environmentCosts(range: {start: string; end: string}, granularity: 'MONTHLY'|'DAILY'): Promise<{date: string; groups: Slice[]}[]>; // ya normalizado
  savingsPlans(range): Promise<{utilizationPct: number; netSavings: Money; coveragePct: number}>;
  rightsizing(): Promise<{count: number; monthlySavings: Money}>;
  ec2(): Promise<Ec2Item[]>; ebs(): Promise<EbsItem[]>; idle(): Promise<IdleItem[]>;
}
```

---

### Task 1: Monorepo + servidor base

**Files:** Create `package.json`, `.gitignore`, `server/package.json`, `server/tsconfig.json`, `server/vitest.config.ts`, `server/src/config.ts`, `server/src/app.ts`, `server/src/index.ts`; Test `server/test/app.test.ts`

**Interfaces:** Produces `loadConfig(env: NodeJS.ProcessEnv): Config` con `{ port, jwtSecret, users: string, awsConfigured: boolean, region, isProd, webDist }`; `createApp(deps: AppDeps): Hono` donde `AppDeps = { config: Config; source: DataSource; now?: () => Date }`.

- [ ] Test: `GET /api/health` → 200 `{ok:true}`; `loadConfig({})` → `awsConfigured=false`, `port=3000`; con `AWS_ACCESS_KEY_ID`+`AWS_SECRET_ACCESS_KEY` → `true`; `isProd` si `NODE_ENV=production`. Si `isProd` y falta `JWT_SECRET` → throw.
- [ ] Run `npm test -w server` → FAIL.
- [ ] Implementar; `index.ts` usa `serve()` y `serveStatic` de `webDist` con fallback a `index.html` para rutas no-`/api`.
- [ ] Run → PASS. Commit `feat(server): scaffold monorepo and Hono app`.

### Task 2: Autenticación

**Files:** Create `server/src/auth/{users,session,rateLimit,routes}.ts`; Test `server/test/auth.test.ts`

**Interfaces:** `parseUsers(s: string): Map<string,string>`; `verifyUser(users, u, p): Promise<boolean>`; `signSession(user: string, secret: string): Promise<string>`; `verifySession(token, secret): Promise<string|null>`; `requireAuth(secret)` middleware que pone `c.get('user')`; `createLoginLimiter({max:5, windowMs:900000, now})` con `hit(ip): boolean` (true = bloqueado) y `reset(ip)`. Script `server/scripts/hash-password.ts` (npm `hash-password -w server`) que lee la contraseña por stdin e imprime el hash bcrypt (coste 10).

- [ ] Tests: login correcto → 200 + `Set-Cookie: session=...; HttpOnly; SameSite=Lax`; incorrecto → 401 `{error:'Credenciales inválidas'}`; 6º intento fallido desde misma IP → 429; `/api/overview` sin cookie → 401; con cookie manipulada → 401; con token expirado (jose `exp` en el pasado) → 401; `/api/auth/me` → `{user}`; logout borra cookie.
- [ ] Run → FAIL. Implementar (bcryptjs, jose HS256, exp 8 h; IP de `x-forwarded-for` primer valor o remote). Run → PASS. Commit `feat(server): session auth with rate-limited login`.

### Task 3: Caché y presupuesto de Cost Explorer

**Files:** Create `server/src/cache/{cache,budget}.ts`; Test `server/test/cache.test.ts`

**Interfaces:** `createCache({ now })` → `{ get<T>(key, ttlMs, loader: () => Promise<T>, opts?: {force?: boolean}): Promise<{value: T; fetchedAt: number}>; lastForcedAt(): number; markForced(): void; oldestFetchedAt(): number|null }`. `createBudget({ limit: 300, now })` → `{ take(): boolean; used(): number; exceeded(): boolean }` (reinicia por día UTC).

- [ ] Tests: dos `get` concurrentes misma key → loader llamado 1 vez; dentro de TTL → cache hit; tras TTL → recarga; loader que lanza → no se cachea el error; `force` recarga; budget: 300 `take()` true, 301º false, al cambiar de día UTC vuelve a true.
- [ ] Run → FAIL. Implementar. Run → PASS. Commit `feat(server): ttl cache and cost explorer call budget`.

### Task 4: Dominio — ambientes, proyección, fechas

**Files:** Create `server/src/domain/{environments,projection,dates}.ts`; Test `server/test/domain.test.ts`

**Interfaces:** `normalizeEnvironment(raw: string): string`; `resolveEnvironment(upper: string, lower: string): string` (valores ya sin el prefijo `Key$`); `projectMonthEnd(daily: Point[], today: Date): { mtd: Money; projected: Money; daysUsed: number }`; `ranges(today: Date)` → `{ mtd, prevMonth, last12Months, last30Days }` cada uno `{start,end}` (end exclusivo, formato CE).

- [ ] Tests: `normalizeEnvironment('DEV')==='Desarrollo'`, `'Development'`→`Desarrollo`, `'qa'`→`QA`, `'iw-qa-0'`→`QA`, `'Production'`→`Producción`, `''`→`Sin etiqueta`, `'Project1'`→`'Project1'`; `resolveEnvironment('', 'qa')==='QA'`, `resolveEnvironment('dev','qa')==='Desarrollo'`. Proyección: diciembre (31 días), hoy 2026-12-10, daily del 1 al 9 = 100 c/u → mtd 900, promedio últimos 7 = 100, projected = 900 + 100×22 = 3100. Hoy 2026-12-02 con un día de datos (50) → projected = 50 + 50×30 = 1550, `daysUsed=1`. Hoy 2026-12-01 sin datos → `{mtd:0, projected:0, daysUsed:0}`. `ranges(2026-12-01)` → mtd `{start:'2026-12-01', end:'2026-12-02'}` (CE exige start<end).
- [ ] Run → FAIL. Implementar (el día actual se excluye del promedio: incompleto). Run → PASS. Commit `feat(server): environment normalization and month-end projection`.

### Task 5: Fuentes de datos (AWS + demo)

**Files:** Create `server/src/sources/{types,aws,demo}.ts`; Test `server/test/sources.test.ts`

**Interfaces:** `createAwsSource({ ce, co, budget, cache })` y `createDemoSource()` implementan `DataSource`. Cada llamada CE pasa por `budget.take()`; si false → lanza `BudgetExceededError`. Todas las llamadas envueltas en `cache.get` con key = método+args, TTL según fuente. `environmentCosts` hace GroupBy `[TAG Environment, TAG environment]` y agrega por `resolveEnvironment`. Paginación con `NextPageToken`/`nextToken` hasta agotar.

- [ ] Tests (clientes mockeados con objetos `{send: vi.fn()}`, aserción por tipo de comando): respuesta CE con grupos `Environment$dev|environment$` y `Environment$|environment$qa` → `[{key:'Desarrollo'},{key:'QA'}]` sumando montos; `Amount` ausente → 0; `ResultsByTime` vacío → `[]`; paginación de 2 páginas concatena; CO `instanceRecommendations` mapea `cpuMax` desde `utilizationMetrics` CPU MAXIMUM y `recommendedType` desde la primera opción; idle mapea `savingsOpportunity.estimatedMonthlySavings.value`; budget agotado → rechaza con `BudgetExceededError` sin llamar `send`. Demo: cada método devuelve datos no vacíos con la forma del DTO.
- [ ] Run → FAIL. Implementar; fixtures demo plausibles (12 meses 2.3k–4.9k, ambientes, 5 EC2, ~20 EBS, ~10 idle). Run → PASS. Commit `feat(server): cost explorer and compute optimizer data sources`.

### Task 6: Rutas API

**Files:** Create `server/src/api/{routes,settle}.ts`; Modify `server/src/app.ts`; Test `server/test/api.test.ts`

**Interfaces (respuestas JSON, todas bajo `requireAuth`):**
- `GET /api/meta` → `{ demo, fetchedAt: number|null, budgetUsed, budgetExceeded, canRefreshAt: number }`
- `POST /api/refresh` → 202 si pasaron ≥10 min desde el último forzado, si no 429 `{retryAt}`
- `GET /api/overview` → `{ kpis: Section<{mtd, prevMonth, deltaPct, projected, spSavings, idleSavings}>, monthly: Section<Point[]>, daily: Section<Point[]>, topServices: Section<Slice[]> }`
- `GET /api/environments` → `{ current: Section<Slice[]>, trend: Section<{date; groups: Slice[]}[]>, byProject: Section<Slice[]>, byOwner: Section<Slice[]>, servicesByEnv: Section<Record<string, Slice[]>> }`
- `GET /api/inventory` → `{ ec2: Section<Ec2Item[]>, ebs: Section<EbsItem[]>, instanceTypes: Section<Slice[]> }`
- `GET /api/optimization` → `{ idle: Section<IdleItem[]>, rightsizing: Section<…>, savingsPlans: Section<…>, tagging: Section<{untaggedPct: number; untagged: Money; total: Money}> }`
- `GET /api/explorer?by=SERVICE|USAGE_TYPE|INSTANCE_TYPE|REGION|TAG:<key>&start&end&granularity` → `{ series: {date; groups: Slice[]}[], totals: Slice[] }`; valida `by` contra lista blanca y tags del Global Constraints, rango ≤ 13 meses, start<end → si no 400.

- [ ] Tests (con `createDemoSource` y un source falso que lanza en `ec2()`): overview 200 con todas las secciones `data`; inventory con `ec2.error` y `ebs.data` presentes; explorer `by=TAG:Secret` → 400; `start>=end` → 400; refresh dos veces seguidas → 202 luego 429; `deltaPct` con prevMonth 0 → `null`.
- [ ] Run → FAIL. Implementar `settle` y rutas. Run → PASS. Commit `feat(server): dashboard api endpoints`.

### Task 7: Frontend base y sistema visual

**Files:** Create `web/*` config, `web/src/{main.tsx,App.tsx,styles.css}`, `web/src/lib/{api.ts,format.ts,auth.tsx,types.ts}`, `web/src/components/*`; Test `web/test/format.test.ts`

**Interfaces:** `api<T>(path, init?)` lanza `UnauthorizedError` en 401; `formatUSD(n, {compact?})`, `formatPct(n|null)` (`null` → `'—'`), `relativeTime(ms, now)` en español; `AuthProvider`/`useAuth()` → `{user, login(u,p), logout()}`; `<RequireAuth>` redirige a `/login?next=<ruta>`. Dev proxy Vite `/api` → `localhost:3000`.

- [ ] Usar la skill frontend-design para fijar dirección estética (tokens de color/tipografía en `styles.css`, dark-first con toggle claro persistido en localStorage). AppShell: sidebar con las 6 secciones, cabecera con `DataFreshness` (hace X, insignia Demo, botón Actualizar, aviso de tope), usuario y logout.
- [ ] Tests: `formatUSD(2807.88)==='US$2.807,88'` (locale es-AR) y compact `'US$2,8 mil'`; `formatPct(null)==='—'`; `relativeTime` de 5 min → `'hace 5 min'`. Run `npm test -w web` FAIL → implementar → PASS.
- [ ] `npm run build -w web` sin errores. Commit `feat(web): app shell, design system and api client`.

### Task 8: Login

**Files:** Create `web/src/pages/Login.tsx`
- [ ] Pantalla con identidad propia (frontend-design), errores en español (401 "Usuario o contraseña incorrectos", 429 "Demasiados intentos, espera unos minutos"), estado de carga, redirección a `next`. Verificar a mano con servidor en modo demo y `AUTH_USERS` de prueba. Commit `feat(web): login page`.

### Task 9: Resumen

**Files:** Create `web/src/pages/Overview.tsx`
- [ ] 6 KpiCard (mes en curso, mes anterior, variación, proyección "Estimación", ahorro SP, ahorro potencial), área 12 meses, barras diarias 30 días, top 8 servicios. Cada sección con Skeleton/ErrorState propio. Commit `feat(web): overview page`.

### Task 10: Ambientes

**Files:** Create `web/src/pages/Environments.tsx`
- [ ] Tarjeta por ambiente (monto mes, % del total, sparkline), barras apiladas por mes por ambiente, top servicios del ambiente seleccionado, rankings Project y Owner. "Sin etiqueta" destacado como deuda de etiquetado. Commit `feat(web): environments page`.

### Task 11: Inventario

**Files:** Create `web/src/pages/Inventory.tsx`
- [ ] Pestañas EC2 / EBS / Tipos en uso; DataTable con búsqueda y filtro por estado; UtilBar para CPU/memoria; StatusBadge para finding. Commit `feat(web): inventory page`.

### Task 12: Optimización

**Files:** Create `web/src/pages/Optimization.tsx`
- [ ] Total ahorro potencial, lista de ociosos ordenada por ahorro, gauges SP (utilización, cobertura), rightsizing, salud de etiquetado. Commit `feat(web): optimization page`.

### Task 13: Explorador

**Files:** Create `web/src/pages/Explorer.tsx`
- [ ] Selector de dimensión (lista blanca), rango (presets 30d/3m/6m/12m), granularidad; gráfico apilado top 8 + "Otros" y tabla de totales; estado en query string. Commit `feat(web): cost explorer page`.

### Task 14: Producción, verificación y despliegue

**Files:** Create `Dockerfile`, `.dockerignore`, `railway.json`, `README.md`, `e2e/smoke.spec.ts`
- [ ] Dockerfile multi-stage (node:22-slim): build web + server, runtime `node server/dist/index.js`, `PORT` de Railway.
- [ ] e2e Playwright contra build de producción en modo demo: login inválido muestra error; login válido → Resumen con KPIs; navegar a las 6 páginas sin errores de consola; ruta protegida sin sesión → `/login?next=`. Capturas en el scratchpad. Run → PASS.
- [ ] Verificar con credenciales reales: total noviembre ≈ US$2.807,88.
- [ ] README: arquitectura, variables, generar hash (`npm run hash-password -w server`), dev local, deploy.
- [ ] Deploy Railway (CLI con `RAILWAY_TOKEN`): proyecto nuevo, variables `AWS_*`, `JWT_SECRET` generado, `AUTH_USERS` con admin; dominio público; comprobar login en la URL. Commit `chore: docker, e2e smoke and railway deploy`.
