import { Component, Suspense, lazy } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Header } from './components/Header'
import { Lira } from './components/lira/Lira'
import { Dashboard } from './pages/Dashboard'
import { Observations } from './pages/Observations'
import { Telemetry } from './pages/Telemetry'
import { EnlaceRF } from './pages/EnlaceRF'
import { Simulacion } from './pages/Simulacion'
import { Analytics } from './pages/Analytics'
import { Advanced } from './pages/Advanced'
import { Docs } from './pages/Docs'
import { VideoTutorial } from './pages/VideoTutorial'
import { Landing } from './pages/Landing'
import { api, useApi } from './lib/api'

const ValidacionCientifica = lazy(() =>
  import('./pages/ValidacionCientifica').then((m) => ({ default: m.ValidacionCientifica })),
)

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Error capturado en una pagina:', error, info.componentStack)
  }
  render() {
    if (this.state.error) {
      return (
        <div className="mx-auto max-w-2xl rounded-md border border-line border-t-2 border-t-rojo bg-panel p-8 text-center">
          <h2 className="mb-2 text-xl font-semibold text-ink">Algo salió mal en esta página</h2>
          <p className="mb-4 text-sm text-ink-soft">
            Recarga con Ctrl+Shift+R. Si persiste, el error fue:
          </p>
          <pre className="overflow-auto rounded bg-blue-lighter p-3 text-left text-xs text-danger">
            {String(this.state.error?.message || this.state.error)}
          </pre>
        </div>
      )
    }
    return this.props.children
  }
}

/** /salud?seccion=eps lleva al panel conservando la sección elegida. */
function RedirigirSalud() {
  const { search } = useLocation()
  return <Navigate to={{ pathname: '/panel', search, hash: '#salud' }} replace />
}

/** La portada ocupa una sola pantalla: sin pie. */
function PieSegunRuta() {
  const { pathname } = useLocation()
  return pathname === '/' ? null : <Footer />
}

function Footer() {
  return (
    <footer className="mt-16 border-t border-line bg-black">
      <div className="mx-auto grid max-w-[1400px] gap-6 px-4 py-10 sm:px-6 md:grid-cols-[1fr_auto] md:items-end">
        <div>
          <div className="flex items-center gap-2.5 text-sm font-bold uppercase tracking-[0.14em] text-navy-dark">
            <span className="size-1.5 bg-rojo" aria-hidden />
            STRaND-1 Telemetría
          </div>
          <p className="mt-3 font-mono text-[11px] tracking-[0.06em] text-ink-soft">
            STRaND-1 · Telemetría · Datos de la red SatNOGS · NORAD 39090
          </p>
        </div>
        <p className="max-w-md text-sm leading-relaxed text-ink-soft md:text-right">
          Cuando un dato no existe, la plataforma lo dice: nunca se inventa.
        </p>
      </div>
    </footer>
  )
}

export default function App() {
  const { data: status } = useApi(() => api.status(), [])

  return (
    <BrowserRouter>
      <div className="flex min-h-screen flex-col">
        <Header status={status} />
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-8 sm:px-6 sm:py-10">
          <Routes>
            <Route path="/" element={<Landing status={status} />} />
            <Route path="/panel" element={<Dashboard status={status} />} />
            <Route path="/observations" element={<Observations />} />
            <Route path="/telemetry" element={<Telemetry />} />
            <Route path="/enlace" element={<ErrorBoundary><EnlaceRF /></ErrorBoundary>} />
            <Route path="/simulacion" element={<Simulacion />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/advanced" element={<Advanced />} />
            <Route path="/tutorial" element={<VideoTutorial />} />
            {/* El gemelo y la salud viven en el panel; los enlaces antiguos siguen valiendo. */}
            <Route path="/gemelo" element={<Navigate to={{ pathname: '/panel', hash: '#gemelo' }} replace />} />
            <Route path="/salud" element={<RedirigirSalud />} />
            <Route
              path="/validacion"
              element={
                <ErrorBoundary>
                  <Suspense fallback={<p className="text-sm text-ink-soft">Cargando validación científica…</p>}>
                    <ValidacionCientifica />
                  </Suspense>
                </ErrorBoundary>
              }
            />
            <Route
              path="/docs"
              element={
                <div className="banda seccion-clara -my-8 py-12 sm:-my-10 sm:py-14">
                  <Docs />
                </div>
              }
            />
          </Routes>
        </main>
        <PieSegunRuta />
        <Lira />
      </div>
    </BrowserRouter>
  )
}
