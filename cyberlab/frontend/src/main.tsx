import { lazy, StrictMode, Suspense } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import './index.css'
import { Consola } from './components/Consola'
import { MODULOS } from './lib/modulos'
import { INICIO_DE, ProveedorSesion, useSesion } from './lib/sesion'
import type { Rol } from './lib/api'
import { Login } from './pages/Login'

// Cada módulo en su propio fragmento: el 3D (three), los mapas (leaflet) y las
// gráficas (recharts) solo se descargan al abrir la página que los usa.
const Admin = lazy(() => import('./pages/Admin').then((m) => ({ default: m.Admin })))
const Cuenta = lazy(() => import('./pages/Cuenta').then((m) => ({ default: m.Cuenta })))
const MissionControl = lazy(() => import('./pages/MissionControl').then((m) => ({ default: m.MissionControl })))
const Telemetria = lazy(() => import('./pages/Telemetria').then((m) => ({ default: m.Telemetria })))
const Ciencia = lazy(() => import('./pages/Ciencia').then((m) => ({ default: m.Ciencia })))
const Ataque = lazy(() => import('./pages/Ataque').then((m) => ({ default: m.Ataque })))
const Soc = lazy(() => import('./pages/Soc').then((m) => ({ default: m.Soc })))

function Cargando() {
  return <div className="grid min-h-svh place-items-center font-mono text-xs tracking-[0.14em] text-tenue">ESTABLECIENDO ENLACE…</div>
}

/** Exige sesión y, si se indica, uno de los perfiles. Sin permiso, al inicio del perfil. */
function Protegida({ roles, children }: { roles?: Rol[]; children: ReactNode }) {
  const { yo, cargando } = useSesion()
  if (cargando) return <Cargando />
  if (!yo) return <Navigate to="/login" replace />
  if (roles && !roles.includes(yo.usuario.rol)) return <Navigate to={INICIO_DE[yo.usuario.rol]} replace />
  return <>{children}</>
}

function Raiz() {
  const { yo, cargando } = useSesion()
  if (cargando) return <Cargando />
  return <Navigate to={yo ? INICIO_DE[yo.usuario.rol] : '/login'} replace />
}

function PaginaLogin() {
  const { yo, cargando } = useSesion()
  if (cargando) return <Cargando />
  return yo ? <Navigate to={INICIO_DE[yo.usuario.rol]} replace /> : <Login />
}

const PAGINAS: Record<string, ReactNode> = {
  '/admin': <Admin />, '/cuenta': <Cuenta />, '/mision': <MissionControl />, '/telemetria': <Telemetria />,
  '/ciencia': <Ciencia />, '/ataque': <Ataque />, '/soc': <Soc />,
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ProveedorSesion>
        <Routes>
          <Route path="/login" element={<PaginaLogin />} />
          <Route element={<Protegida><Consola /></Protegida>}>
            {MODULOS.map((m) => (
              <Route key={m.ruta} path={m.ruta}
                     element={<Protegida roles={m.roles}><Suspense fallback={<Cargando />}>{PAGINAS[m.ruta]}</Suspense></Protegida>} />
            ))}
          </Route>
          <Route path="*" element={<Raiz />} />
        </Routes>
      </ProveedorSesion>
    </BrowserRouter>
  </StrictMode>,
)
