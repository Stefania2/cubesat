/** Notificaciones de seguridad para el Blue Team: avisa de cada evento HIGH o CRITICAL nuevo. */
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import type { SocEvento } from '../lib/api'
import { InsigniaSeveridad } from './ui'

export function Notificaciones() {
  const [avisos, setAvisos] = useState<SocEvento[]>([])
  const ultimo = useRef<number | null>(null)

  useEffect(() => {
    const revisar = async () => {
      try {
        const nuevos = await api.socEventos({ severidad_min: 'HIGH', desde_id: ultimo.current ?? 0, limite: 20 })
        if (ultimo.current === null) {                      // primera lectura: solo marca dónde empezar
          ultimo.current = nuevos[0]?.id ?? 0
          return
        }
        if (nuevos.length) {
          ultimo.current = nuevos[0].id
          setAvisos((a) => [...nuevos.slice(0, 3), ...a].slice(0, 4))
          nuevos.slice(0, 3).forEach((n) => window.setTimeout(() => setAvisos((a) => a.filter((x) => x.id !== n.id)), 9000))
        }
      } catch { /* sin conexión: se reintenta en el siguiente ciclo */ }
    }
    revisar()
    const t = window.setInterval(revisar, 4000)
    return () => window.clearInterval(t)
  }, [])

  if (!avisos.length) return null
  return (
    <div className="fixed bottom-4 right-4 z-50 flex w-[22rem] max-w-[calc(100vw-2rem)] flex-col gap-2" role="status" aria-live="polite">
      {avisos.map((a) => (
        <Link key={a.id} to="/soc" onClick={() => setAvisos((x) => x.filter((y) => y.id !== a.id))}
              className={`panel block border-l-4 p-3 shadow-2xl shadow-black/60 ${a.severidad === 'CRITICAL' ? 'border-l-critico' : 'border-l-orange-400'}`}>
          <div className="flex items-center gap-2"><InsigniaSeveridad s={a.severidad} /><span className="etiqueta text-[10px]">Alerta de seguridad · {a.entorno}</span></div>
          <p className="mt-1.5 text-sm leading-snug">{a.descripcion}</p>
          <p className="mt-1 text-[11px] text-com">Abrir en el SOC →</p>
        </Link>
      ))}
    </div>
  )
}
