import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { ROLES } from '../lib/api'
import { modulosDe } from '../lib/modulos'
import { useSesion } from '../lib/sesion'
import { Notificaciones } from './Notificaciones'

function Reloj() {
  const [t, setT] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setT(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])
  return (
    <span className="font-mono text-xs tabular-nums text-tenue" title="Hora UTC">
      {t.toISOString().slice(11, 19)} <span className="text-apagado">UTC</span>
    </span>
  )
}

export function InsigniaRol({ rol }: { rol: keyof typeof ROLES }) {
  return (
    <span className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] tracking-[0.12em] ${ROLES[rol].color}`}>
      {ROLES[rol].corta}
    </span>
  )
}

/** Estructura común tras el login: barra superior y menú lateral según el perfil. */
export function Consola() {
  const { yo, salir } = useSesion()
  const navigate = useNavigate()
  const [menu, setMenu] = useState(false)
  if (!yo) return null
  const { usuario } = yo
  const rojo = usuario.rol === 'RED_TEAM'

  const cerrar = async () => {
    await salir()
    navigate('/login', { replace: true })
  }

  return (
    <div className="flex min-h-svh flex-col">
      <header className={`sticky top-0 z-30 flex h-14 items-center gap-4 border-b bg-fondo/90 px-4 backdrop-blur ${rojo ? 'border-critico/40' : 'border-borde'}`}>
        <button className="boton px-2 py-1.5 lg:hidden" onClick={() => setMenu((v) => !v)} aria-label="Abrir menú" aria-expanded={menu}>
          ☰
        </button>
        <div className="flex items-center gap-2.5">
          <span className={`size-2 rounded-full pulso ${rojo ? 'bg-critico' : 'bg-ok'}`} />
          <span className="text-sm font-bold tracking-[0.14em]">STRaND-1</span>
          <span className="hidden text-sm font-medium text-tenue sm:inline">Cybersecurity Lab</span>
        </div>
        {rojo && (
          <span className="hidden rounded border border-critico/50 bg-critico/10 px-2 py-0.5 font-mono text-[10px] tracking-[0.12em] text-critico md:inline">
            SANDBOX AISLADO
          </span>
        )}
        <div className="ml-auto flex items-center gap-4">
          <Reloj />
          <div className="hidden items-center gap-2 sm:flex">
            <span className="text-sm">{usuario.username}</span>
            <InsigniaRol rol={usuario.rol} />
          </div>
          <button className="boton px-2.5 py-1.5" onClick={cerrar}>Salir</button>
        </div>
      </header>

      <div className="flex flex-1">
        <nav aria-label="Módulos"
             className={`${menu ? 'block' : 'hidden'} fixed inset-y-14 left-0 z-20 w-64 overflow-y-auto border-r border-borde bg-panel p-3 lg:sticky lg:top-14 lg:block lg:h-[calc(100svh-3.5rem)]`}>
          {modulosDe(usuario.rol).map((m) => (
            <NavLink key={m.ruta} to={m.ruta} onClick={() => setMenu(false)}
                     className={({ isActive }) =>
                       `group mb-1 block rounded-md border px-3 py-2.5 transition-colors ${
                         isActive ? 'border-com/40 bg-com/10' : 'border-transparent hover:bg-panel-2'
                       }`}>
              <span className="flex items-center justify-between">
                <span className="text-sm font-semibold">{m.titulo}</span>
                <span className="font-mono text-[10px] text-apagado">{m.codigo}</span>
              </span>
              {m.hijos.length > 0 && (
                <span className="mt-1 block text-[11px] leading-snug text-apagado">{m.hijos.join(' · ')}</span>
              )}
            </NavLink>
          ))}
          <p className="mt-6 px-3 text-[11px] leading-relaxed text-apagado">
            Todo en este laboratorio es simulado. Ningún comando sale de este equipo.
          </p>
        </nav>

        <main className="rejilla min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
        {!rojo && <Notificaciones />}
      </div>
    </div>
  )
}
