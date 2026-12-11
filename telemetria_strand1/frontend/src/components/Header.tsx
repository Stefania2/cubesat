import { NavLink, useLocation } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { StatusDot } from './ui'
import type { Status } from '../lib/api'

const NAV = [
  { to: '/', label: 'Inicio', end: true },
  { to: '/panel', label: 'Panel' },
  { to: '/observations', label: 'Observaciones' },
]

/** Páginas agrupadas en el desplegable «Módulos». */
const MODULOS = [
  { to: '/telemetry', label: 'Telemetría' },
  { to: '/enlace', label: 'Enlace RF' },
  { to: '/simulacion', label: 'Simulación' },
  { to: '/analytics', label: 'Análisis' },
  { to: '/advanced', label: 'Avanzado' },
  { to: '/validacion', label: 'Validación' },
]

/** Va a la derecha de «Módulos». */
const TUTORIAL = { to: '/tutorial', label: 'Video Tutorial' }

const CLASE_ITEM = (isActive: boolean) =>
  `relative flex items-center whitespace-nowrap px-2 text-[13px] font-medium transition-colors duration-200 after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:transition-colors xl:px-2.5 ${
    isActive
      ? 'text-navy-dark after:bg-rojo'
      : 'text-ink-soft after:bg-transparent hover:text-navy-dark hover:after:bg-line-fuerte'
  }`

/** Desplegable de escritorio: se cierra al elegir, al pulsar fuera o con Escape. */
function MenuModulos() {
  const [abierto, setAbierto] = useState(false)
  const caja = useRef<HTMLDivElement>(null)
  const { pathname } = useLocation()
  const activo = MODULOS.some((m) => pathname.startsWith(m.to))

  useEffect(() => setAbierto(false), [pathname])

  useEffect(() => {
    if (!abierto) return
    const fuera = (e: MouseEvent) => {
      if (!caja.current?.contains(e.target as Node)) setAbierto(false)
    }
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAbierto(false)
        caja.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('mousedown', fuera)
    document.addEventListener('keydown', tecla)
    return () => {
      document.removeEventListener('mousedown', fuera)
      document.removeEventListener('keydown', tecla)
    }
  }, [abierto])

  return (
    <div ref={caja} className="relative flex">
      <button
        type="button"
        className={`${CLASE_ITEM(activo)} gap-1.5`}
        aria-haspopup="true"
        aria-expanded={abierto}
        aria-controls="menu-modulos"
        onClick={() => setAbierto((v) => !v)}
      >
        Módulos
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden
          className={`transition-transform duration-200 ${abierto ? 'rotate-180' : ''}`}>
          <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
      {abierto && (
        <div
          id="menu-modulos"
          className="absolute left-0 top-full z-40 mt-px min-w-[13rem] border border-line bg-panel py-1.5 shadow-xl shadow-black/50"
        >
          {MODULOS.map((m) => (
            <NavLink
              key={m.to}
              to={m.to}
              className={({ isActive }) =>
                `block border-l-2 px-4 py-2 text-[13px] font-medium transition-colors ${
                  isActive
                    ? 'border-rojo bg-blue-lighter text-navy-dark'
                    : 'border-transparent text-ink-soft hover:bg-blue-lighter hover:text-navy-dark'
                }`
              }
            >
              {m.label}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  )
}

function Logo() {
  return (
    <div className="relative flex size-9 shrink-0 items-center justify-center border border-line-fuerte font-mono text-[12px] font-semibold tracking-tight text-navy-dark">
      RF
      <span className="absolute -right-px -top-px size-2 bg-rojo" aria-hidden />
    </div>
  )
}

export function Header({ status }: { status: Status | null }) {
  const [abierto, setAbierto] = useState(false)
  const activo = status !== null

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/75 backdrop-blur-md supports-[backdrop-filter]:bg-canvas/60">
      <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-3 px-4 sm:px-6">
        <NavLink to="/" className="flex items-center gap-3" onClick={() => setAbierto(false)}>
          <Logo />
          <div className="whitespace-nowrap text-[14px] font-bold uppercase tracking-[0.14em] text-navy-dark">
            STRaND-1
          </div>
        </NavLink>

        <nav className="ml-auto hidden h-full items-stretch lg:flex" aria-label="Principal">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => CLASE_ITEM(isActive)}
            >
              {item.label}
            </NavLink>
          ))}
          <MenuModulos />
          <NavLink to={TUTORIAL.to} className={({ isActive }) => CLASE_ITEM(isActive)}>
            {TUTORIAL.label}
          </NavLink>
        </nav>

        <div className="ml-auto flex items-center gap-3 lg:ml-3">
          <div className="hidden items-center gap-1.5 sm:flex">
            <StatusDot tono={activo ? 'normal' : 'critical'} />
            <span
              className={`whitespace-nowrap font-mono text-[10.5px] font-medium tracking-[0.1em] ${
                activo ? 'text-ok' : 'text-danger'
              }`}
            >
              {activo ? 'SERVIDOR EN LÍNEA' : 'SIN CONEXIÓN'}
            </span>
          </div>
          <div
            className="hidden whitespace-nowrap border border-line px-2.5 py-1 font-mono text-[10.5px] font-medium tracking-[0.08em] text-navy-dark md:block"
            title="STRaND-1 está inactivo: los datos son un archivo histórico, no telemetría en vivo"
          >
            NORAD {status?.norad_id ?? 39090} <span className="text-ink-soft">· ARCHIVO</span>
          </div>

          <button
            className="rounded-md border border-line p-2 text-navy-dark transition-colors hover:border-line-fuerte lg:hidden"
            onClick={() => setAbierto((v) => !v)}
            aria-label="Abrir navegación"
            aria-expanded={abierto}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
              <path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>

      {abierto && (
        <nav className="border-t border-line bg-canvas px-4 py-3 lg:hidden" aria-label="Principal">
          {[...NAV, { to: '', label: 'Módulos' }, ...MODULOS, { to: '', label: 'Ayuda' }, TUTORIAL].map((item) =>
            item.to === '' ? (
              <div key={item.label} className="label-caps mt-3 border-t border-line px-3 pb-1 pt-3">
                {item.label}
              </div>
            ) : (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setAbierto(false)}
              className={({ isActive }) =>
                `block border-l-2 px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive ? 'border-rojo text-navy-dark' : 'border-transparent text-ink-soft hover:text-navy-dark'
                }`
              }
            >
              {item.label}
            </NavLink>
            ),
          )}
        </nav>
      )}
    </header>
  )
}
