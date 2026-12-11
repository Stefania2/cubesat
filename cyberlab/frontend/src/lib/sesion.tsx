import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { api, ErrorApi } from './api'
import { olvidarTelemetria } from './telemetria'
import type { Rol, Yo } from './api'

interface Contexto {
  yo: Yo | null
  cargando: boolean
  entrar: (u: string, c: string) => Promise<Yo>
  salir: () => Promise<void>
}

const Ctx = createContext<Contexto | null>(null)

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [yo, setYo] = useState<Yo | null>(null)
  const [cargando, setCargando] = useState(true)

  useEffect(() => {
    api.yo().then(setYo).catch(() => setYo(null)).finally(() => setCargando(false))
  }, [])

  // Si la sesión caduca o la revoca un administrador, se vuelve al login.
  useEffect(() => {
    if (!yo) return
    const id = window.setInterval(() => {
      api.yo().catch((e) => { if (e instanceof ErrorApi && e.estado === 401) setYo(null) })
    }, 30_000)
    return () => window.clearInterval(id)
  }, [yo])

  const entrar = useCallback(async (u: string, c: string) => {
    const r = await api.login(u, c)
    setYo(r)
    return r
  }, [])

  const salir = useCallback(async () => {
    await api.logout().catch(() => {})
    olvidarTelemetria()
    setYo(null)
  }, [])

  return <Ctx.Provider value={{ yo, cargando, entrar, salir }}>{children}</Ctx.Provider>
}

export function useSesion() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useSesion fuera de ProveedorSesion')
  return c
}

/** Página de inicio de cada perfil tras el login. */
export const INICIO_DE: Record<Rol, string> = {
  ADMINISTRATOR: '/mision',
  SATELLITE_OPERATOR: '/mision',
  RED_TEAM: '/ataque',
}
