/** Indicador circular (arco de 270°) con color según umbrales. */
export type Tono = 'ok' | 'com' | 'aviso' | 'critico' | 'apagado'

/** Colores en hex (para three.js, que no lee variables CSS). */
export const HEX: Record<Tono, string> = { ok: '#34d399', com: '#60a5fa', aviso: '#fbbf24', critico: '#f87171', apagado: '#475569' }

const COLOR: Record<Tono, string> = {
  ok: 'var(--color-ok)', com: 'var(--color-com)', aviso: 'var(--color-aviso)',
  critico: 'var(--color-critico)', apagado: 'var(--color-apagado)',
}

export function Indicador({ etiqueta, valor, texto, unidad, min = 0, max = 100, tono = 'ok', detalle }: {
  etiqueta: string
  valor: number | null
  texto?: string
  unidad?: string
  min?: number
  max?: number
  tono?: Tono
  detalle?: string
}) {
  const R = 38, L = 2 * Math.PI * R * 0.75
  const f = valor === null ? 0 : Math.max(0, Math.min(1, (valor - min) / (max - min)))
  const color = COLOR[valor === null ? 'apagado' : tono]
  return (
    <div className="panel flex flex-col items-center px-2 pb-3 pt-3">
      <span className="etiqueta mb-1 text-center text-[10px] leading-tight">{etiqueta}</span>
      <svg viewBox="0 0 100 92" className="w-full max-w-[124px]" role="img"
           aria-label={`${etiqueta}: ${texto ?? (valor === null ? 'sin dato' : valor)} ${unidad ?? ''}`}>
        <circle cx="50" cy="50" r={R} fill="none" stroke="var(--color-borde-fuerte)" strokeWidth="6"
                strokeDasharray={`${L} ${2 * Math.PI * R}`} transform="rotate(135 50 50)" strokeLinecap="round" />
        <circle cx="50" cy="50" r={R} fill="none" stroke={color} strokeWidth="6" strokeLinecap="round"
                strokeDasharray={`${L * f} ${2 * Math.PI * R}`} transform="rotate(135 50 50)"
                style={{ transition: 'stroke-dasharray 600ms ease, stroke 300ms', filter: `drop-shadow(0 0 4px ${color})` }} />
        <text x="50" y="52" textAnchor="middle" fill="var(--color-texto)" fontFamily="JetBrains Mono, monospace"
              fontSize={(texto ?? '').length > 6 ? 11 : 15} fontWeight="600">
          {texto ?? (valor === null ? '—' : valor)}
        </text>
        {unidad && <text x="50" y="66" textAnchor="middle" fill="var(--color-tenue)" fontSize="8.5" fontFamily="JetBrains Mono, monospace">{unidad}</text>}
      </svg>
      {detalle && <span className="-mt-2 text-center text-[10.5px] text-apagado">{detalle}</span>}
    </div>
  )
}

/** Tono por umbrales: `bajo` = alerta si el valor baja; si no, si sube. */
export function tonoPor(x: number | null, aviso: number, critico: number, bajo = false): Tono {
  if (x === null) return 'apagado'
  if (bajo) return x <= critico ? 'critico' : x <= aviso ? 'aviso' : 'ok'
  return x >= critico ? 'critico' : x >= aviso ? 'aviso' : 'ok'
}
