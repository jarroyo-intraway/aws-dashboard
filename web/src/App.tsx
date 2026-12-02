import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/query';
import { AuthProvider, RequireAuth } from './lib/auth';
import { AppShell } from './components/AppShell';
import { Skeleton } from './components/ui';

const Login = lazy(() => import('./pages/Login'));
const Overview = lazy(() => import('./pages/Overview'));
const Environments = lazy(() => import('./pages/Environments'));
const Inventory = lazy(() => import('./pages/Inventory'));
const Optimization = lazy(() => import('./pages/Optimization'));
const Explorer = lazy(() => import('./pages/Explorer'));
const Cleanup = lazy(() => import('./pages/Cleanup'));
const Management = lazy(() => import('./pages/Management'));

const Fallback = () => <Skeleton className="h-96" />;

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <Suspense fallback={<Fallback />}>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route element={<RequireAuth><AppShell /></RequireAuth>}>
                <Route index element={<Overview />} />
                <Route path="ambientes" element={<Environments />} />
                <Route path="inventario" element={<Inventory />} />
                <Route path="optimizacion" element={<Optimization />} />
                <Route path="explorador" element={<Explorer />} />
                <Route path="limpieza" element={<Cleanup />} />
                <Route path="gerencia" element={<Management />} />
              </Route>
            </Routes>
          </Suspense>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
