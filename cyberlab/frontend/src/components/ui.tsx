import type { ReactNode } from 'react'
import type { Severidad } from '../lib/api'

export function Cabecera({ codigo, titulo, children, acciones }: { codigo: string; titulo: string; children?: ReactNode; acciones?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="etiqueta mb-1.5">{codigo}</p>
        <h1 className="text-2xl font-bold tracking-tight">{titulo}</h1>
        {children && <p className="mt-1.5 max-w-3xl text-sm text-tenue">{children}</p>}
      </div>
      {acciones}
    </div>
  )
}

const TONO: Record<Severidad, string> = {
  INFO: 'text-com border-com/40',
  LOW: 'text-ok border-ok/40',
  MEDIUM: 'text-aviso border-aviso/40',
  HIGH: 'text-orange-400 border-orange-400/40',
  CRITICAL: 'text-critico border-critico/50 bg-critico/10',
}

export function InsigniaSeveridad({ s }: { s: Severidad }) {
  return <span className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] tracking-[0.1em] ${TONO[s]}`}>{s}</span>
}

export function Estado({ ok, si, no }: { ok: boolean; si: string; no: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs ${ok ? 'text-ok' : 'text-critico'}`}>
      <span className={`size-1.5 rounded-full ${ok ? 'bg-ok' : 'bg-critico'}`} />
      {ok ? si : no}
    </span>
  )
}

export function Vacio({ texto }: { texto: string }) {
  return <p className="px-3 py-8 text-center text-sm text-apagado">{texto}</p>
}

export function Aviso({ children, tono = 'error' }: { children: ReactNode; tono?: 'error' | 'ok' }) {
  const c = tono === 'ok' ? 'border-ok/40 bg-ok/10 text-ok' : 'border-critico/40 bg-critico/10 text-critico'
  return <p role={tono === 'error' ? 'alert' : 'status'} className={`rounded-md border px-3 py-2 text-sm ${c}`}>{children}</p>
}
