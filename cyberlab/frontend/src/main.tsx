import { StrictMode } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import './index.css'
import { Consola } from './components/Consola'
import { MODULOS } from './lib/modulos'
import { INICIO_DE, ProveedorSesion, useSesion } from './lib/sesion'
import type { Rol } from './lib/api'
import { Admin } from './pages/Admin'
import { Cuenta } from './pages/Cuenta'
import { Login } from './pages/Login'
import { MissionControl } from './pages/MissionControl'
import { Telemetria } from './pages/Telemetria'
import { Ciencia } from './pages/Ciencia'
import { Ataque } from './pages/Ataque'
import { Soc } from './pages/Soc'
import { Proximamente } from './pages/Proximamente'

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
                     element={<Protegida roles={m.roles}>{PAGINAS[m.ruta] ?? <Proximamente modulo={m} />}</Protegida>} />
            ))}
          </Route>
          <Route path="*" element={<Raiz />} />
        </Routes>
      </ProveedorSesion>
    </BrowserRouter>
  </StrictMode>,
)
