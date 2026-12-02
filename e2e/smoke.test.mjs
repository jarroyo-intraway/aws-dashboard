// Prueba de humo de punta a punta contra el build de producción en modo demo.
// Uso: npm run build && npm run e2e   (requiere el paquete `playwright` con Chromium)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import bcrypt from 'bcryptjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const PORT = 3310;
const BASE = `http://localhost:${PORT}`;
let server;
let browser;

before(async () => {
  const env = { ...process.env, NODE_ENV: 'production', PORT: String(PORT), JWT_SECRET: 'e2e-secret-0123456789-0123456789', AUTH_USERS: `admin:${bcrypt.hashSync('demo1234', 4)}` };
  delete env.AWS_ACCESS_KEY_ID;
  delete env.AWS_SECRET_ACCESS_KEY;
  server = spawn('node', ['server/dist/index.js'], { env, stdio: 'pipe' });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (d) => String(d).includes('escuchando') && resolve());
    server.on('exit', (c) => reject(new Error(`server exit ${c}`)));
  });
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server?.kill();
});

async function newPage() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/status of (401|503)/.test(m.text()) && errors.push(m.text()));
  return { page, errors };
}
async function login(page, password = 'demo1234') {
  await page.fill('input[autocomplete=username]', 'admin');
  await page.fill('input[type=password]', password);
  await page.click('button[type=submit]');
}

test('ruta protegida sin sesión redirige al login conservando la ruta', async () => {
  const { page } = await newPage();
  await page.goto(`${BASE}/inventario`);
  await page.waitForURL(/\/login\?next=%2Finventario/);
  await page.close();
});

test('login inválido muestra el error', async () => {
  const { page } = await newPage();
  await page.goto(`${BASE}/login`);
  await login(page, 'incorrecta');
  await page.getByRole('alert').filter({ hasText: 'Usuario o contraseña incorrectos' }).waitFor();
  await page.close();
});

test('login válido y navegación por las seis secciones sin errores', async () => {
  const { page, errors } = await newPage();
  await page.goto(`${BASE}/inventario`);
  await page.waitForURL(/login/);
  await login(page);
  await page.waitForURL(`${BASE}/inventario`);
  await page.getByText('Instancias EC2').first().waitFor();

  const checks = [
    ['/', 'hasta hoy'],
    ['/ambientes', 'Reparto por ambiente'],
    ['/inventario', 'Volúmenes EBS'],
    ['/optimizacion', 'Recursos ociosos'],
    ['/explorador', 'Detalle'],
    ['/limpieza', 'Copiar prompt para Claude'],
    ['/gerencia', 'Plan de ahorro'],
  ];
  for (const [path, text] of checks) {
    await page.goto(BASE + path);
    await page.getByText(text).first().waitFor({ timeout: 10_000 });
    assert.equal(await page.getByRole('alert').count(), 0, `alertas en ${path}`);
  }
  await page.getByText('Demo', { exact: true }).waitFor();
  assert.equal(await page.locator('select[title^="Cada cuánto"]').inputValue(), String(12 * 3_600_000), 'actualización por defecto cada 12 h');

  // Sin clave de IA el chat avisa qué falta, sin romper la página.
  await page.getByRole('button', { name: 'Preguntar a la IA' }).click();
  await page.getByRole('button', { name: /eliminar hoy/ }).click();
  await page.getByRole('alert').filter({ hasText: 'GROQ_API_KEY' }).waitFor();
  await page.getByRole('button', { name: 'Cerrar asistente' }).click();

  await page.getByRole('button', { name: 'Cerrar sesión' }).first().click();
  await page.waitForURL(/\/login/);
  assert.deepEqual(errors, []);
  await page.close();
});
