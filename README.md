# Consumo AWS

Tablero web con login para ver **qué recursos de AWS están en uso, en qué ambiente y cuánto cuestan**.
Funciona con un usuario IAM que solo puede leer **Cost Explorer** y **Compute Optimizer**.

| Sección | Qué muestra | Fuente |
|---|---|---|
| Resumen | Gasto del mes por ambiente, cierre estimado, 12 meses, gasto diario, top servicios | Cost Explorer |
| Ambientes | Reparto y evolución por ambiente, servicios por ambiente, proyectos (`Project`) y equipos (`Owner`) | Cost Explorer (tags) |
| Inventario | Instancias EC2 con CPU/memoria, volúmenes EBS, tipos de instancia en uso | Compute Optimizer + Cost Explorer |
| Optimización | Recursos ociosos con ahorro, Savings Plans, salud del etiquetado, rightsizing | Compute Optimizer + Cost Explorer |
| Explorador | Gasto agrupado por servicio, tag, tipo de uso, región… | Cost Explorer |

## Arquitectura

```
web/     React 19 + Vite + Tailwind 4 + Recharts (SPA)
server/  Node 22 + Hono + AWS SDK v3: login, caché y API /api/*; sirve el SPA compilado
```

- Las credenciales de AWS **solo viven en el servidor**.
- Cada consulta a Cost Explorer cuesta US$0,01: se cachea 6 h (Compute Optimizer 12 h), el botón
  «Actualizar datos» se permite cada 10 min y hay un tope de **300 consultas/día**; al superarlo se sirven los datos guardados.
- Ambientes: se combinan los tags `Environment` y `environment` y se unifican valores
  (`dev|DEV|Development` → Desarrollo, `qa|QA|iw-qa-*` → QA, `Production|prod` → Producción, vacío → Sin etiqueta).
  Reglas en `server/src/domain/environments.ts`.
- El cierre de mes es una estimación propia (AWS Forecast no está permitido): acumulado + promedio de los últimos 7 días completos × días restantes.
- Sin credenciales AWS el servidor arranca en **modo demo** con datos de ejemplo.

## Variables de entorno

| Variable | Descripción |
|---|---|
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Usuario IAM de solo lectura (sin ellas: modo demo) |
| `AWS_DEFAULT_REGION` | Región de Compute Optimizer (por defecto `us-east-1`) |
| `JWT_SECRET` | Secreto para firmar la sesión (obligatorio en producción, 32+ caracteres) |
| `AUTH_USERS` | Usuarios: `usuario:hashBcrypt,otro:hash` |
| `PORT` | Puerto HTTP (Railway lo define solo) |

Generar el hash de una contraseña:

```bash
echo 'mi-contraseña' | npm run -s hash-password -w server
```

## Desarrollo

```bash
npm install
npm run dev -w server   # API en :3000 (usa AWS si hay credenciales)
npm run dev -w web      # SPA en :5173 con proxy a /api
npm test                # pruebas de servidor y frontend
npm run build && npm run e2e   # prueba de punta a punta (requiere Playwright + Chromium)
```

## Despliegue (Railway)

El repo incluye `Dockerfile` y `railway.json` (healthcheck en `/api/health`).
Crear el servicio desde el repo y definir las variables de la tabla anterior.

Para ver inventario completo (EC2, RDS, S3, EKS…) habría que dar al usuario IAM la política administrada `ViewOnlyAccess`.
