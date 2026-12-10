/** Componentes base del sistema de diseño. */

import type { ReactNode } from 'react'

/* ── Tarjeta ──────────────────────────────────────────────────────────────── */

export function Card({
  children,
  className = '',
  padding = true,
}: {
  children: ReactNode
  className?: string
  padding?: boolean
}) {
  return (
    <div className={`card ${padding ? 'p-5 sm:p-6' : ''} ${className}`}>{children}</div>
  )
}

export function CardHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: string
  actions?: ReactNode
}) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 className="flex items-center gap-2.5 text-base font-semibold tracking-tight text-navy-dark">
          <span className="size-1.5 shrink-0 bg-rojo" aria-hidden />
          {title}
        </h3>
        {description && <p className="mt-1 text-sm text-ink-soft">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

/* ── Tarjeta de métrica ───────────────────────────────────────────────────── */

const ACENTO_METRICA = {
  info: 'bg-navy',
  ok: 'bg-ok',
  warning: 'bg-warn',
  critical: 'bg-danger',
  muted: 'bg-ink-mute/60',
} as const

/** Valor numérico destacado. El tono solo pinta la línea superior: el número
 *  conserva siempre el color de máxima legibilidad, y el estado lo dice el
 *  texto de `detalle`, no el color. */
export function MetricCard({
  etiqueta,
  valor,
  unidad,
  detalle,
  tono = 'info',
  cargando,
  children,
}: {
  etiqueta: string
  valor: ReactNode
  unidad?: string
  detalle?: ReactNode
  tono?: keyof typeof ACENTO_METRICA
  cargando?: boolean
  children?: ReactNode
}) {
  return (
    <div className="card relative min-w-0 overflow-hidden p-5 sm:p-6">
      <div
        className={`absolute left-0 top-0 h-0.5 w-10 ${ACENTO_METRICA[tono]}`}
        aria-hidden
      />
      <div className="label-caps">{etiqueta}</div>
      {cargando ? (
        <Skeleton className="mt-2.5 h-8 w-24" />
      ) : (
        <div className="mt-3 flex items-baseline gap-1.5">
          <span className="font-mono text-[1.75rem] font-medium leading-none tracking-tight tnum text-navy-dark">
            {valor}
          </span>
          {unidad && <span className="font-mono text-sm text-ink-soft">{unidad}</span>}
        </div>
      )}
      {detalle && <div className="mt-2.5 text-xs leading-relaxed text-ink-soft">{detalle}</div>}
      {children}
    </div>
  )
}

/* ── Sección de página ────────────────────────────────────────────────────── */

export function Section({
  title,
  description,
  children,
  actions,
}: {
  title: string
  description?: string
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <section className="mb-14 border-t border-line pt-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold uppercase tracking-[0.08em] text-navy-dark sm:text-xl">
            {title}
          </h2>
          {description && (
            <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-ink-soft">{description}</p>
          )}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  )
}

/* ── Badges de estado ─────────────────────────────────────────────────────── */

const ESTILOS_BADGE: Record<string, string> = {
  decoded: 'bg-ok-bg text-ok border-ok/25',
  // «Medido» no es un grado menor de «decodificado»: es otra capa. Un valor
  // medido sale de los bytes recibidos sin suponer ningún formato, así que se
  // distingue en color de los que dependen de un protocolo validado.
  measured: 'bg-blue-light text-blue border-blue/20',
  partially_decoded: 'bg-warn-bg text-warn border-warn/25',
  unclassified: 'bg-blue-lighter text-ink-soft border-line',
  not_decoded: 'bg-blue-lighter text-ink-soft border-line',
  not_available: 'bg-blue-lighter text-ink-soft border-line',
  error: 'bg-danger-bg text-danger border-danger/25',
  critical: 'bg-danger-bg text-danger border-danger/25',
  warning: 'bg-warn-bg text-warn border-warn/25',
  normal: 'bg-ok-bg text-ok border-ok/25',
  info: 'bg-blue-light text-blue border-blue/20',
}

/** Punto de color de los estados con significado operativo (óptimo, alerta,
 *  fallo). Las capas neutras —sin clasificar, medido— no llevan punto. */
const PUNTO_BADGE: Record<string, string> = {
  decoded: 'bg-ok',
  normal: 'bg-ok',
  partially_decoded: 'bg-warn',
  warning: 'bg-warn',
  error: 'bg-danger',
  critical: 'bg-danger',
}

const ETIQUETAS: Record<string, string> = {
  decoded: 'Descifrada',
  measured: 'Medido',
  partially_decoded: 'Descifrada en parte',
  unclassified: 'Sin clasificar',
  not_decoded: 'Sin descifrar',
  not_available: 'No disponible',
  error: 'Error',
  critical: 'Crítico',
  warning: 'Aviso',
  normal: 'Normal',
}

export function Badge({
  tono = 'info',
  children,
  icono,
  conPunto = true,
}: {
  tono?: keyof typeof ESTILOS_BADGE | string
  children?: ReactNode
  icono?: ReactNode
  /** false cuando el tono clasifica (procedencia, tipo) y no es un estado. */
  conPunto?: boolean
}) {
  const estilo = ESTILOS_BADGE[tono] ?? ESTILOS_BADGE.info
  const punto = conPunto ? PUNTO_BADGE[tono] : undefined
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border px-2 py-0.5 text-xs font-medium ${estilo}`}
    >
      {!icono && punto && (
        <span className={`size-1.5 shrink-0 rounded-full ${punto}`} aria-hidden />
      )}
      {icono}
      {children ?? ETIQUETAS[tono] ?? tono}
    </span>
  )
}

/** Punto de estado. Nunca va solo: siempre acompañado de su etiqueta de texto,
 *  de modo que el estado no dependa únicamente del color. */
export function StatusDot({ tono = 'normal' }: { tono?: string }) {
  const color =
    tono === 'critical' || tono === 'error'
      ? 'bg-danger'
      : tono === 'warning'
        ? 'bg-warn'
        : tono === 'muted'
          ? 'bg-ink-mute'
          : 'bg-ok'
  return <span className={`inline-block size-2 shrink-0 rounded-full ${color}`} aria-hidden />
}

/* ── Botones ──────────────────────────────────────────────────────────────── */

type VarianteBoton = 'primary' | 'secondary' | 'ghost' | 'cta'

const ESTILOS_BOTON: Record<VarianteBoton, string> = {
  primary:
    'bg-espacial text-white border-espacial hover:bg-espacial-hover hover:border-espacial-hover',
  secondary:
    'bg-transparent text-navy-dark border-line-fuerte hover:border-navy-dark',
  ghost:
    'bg-transparent text-ink-soft border-line hover:border-line-fuerte hover:text-navy-dark',
  // Llamada a la acción: rojo con texto blanco en negrita (4,7:1).
  cta:
    'bg-rojo-cta text-white border-rojo-cta font-semibold hover:bg-rojo-cta-hover hover:border-rojo-cta-hover',
}

const BASE_BOTON =
  'inline-flex items-center justify-center gap-2 rounded-md border px-4 py-2 text-sm font-medium tracking-wide transition-colors duration-200'


export function Button({
  variante = 'primary',
  children,
  className = '',
  ...props
}: {
  variante?: VarianteBoton
  children: ReactNode
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={`${BASE_BOTON} disabled:cursor-not-allowed disabled:opacity-50 ${ESTILOS_BOTON[variante]} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}

export function LinkButton({
  variante = 'ghost',
  children,
  className = '',
  ...props
}: {
  variante?: VarianteBoton
  children: ReactNode
} & React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      className={`${BASE_BOTON} ${ESTILOS_BOTON[variante]} ${className}`}
      {...props}
    >
      {children}
    </a>
  )
}

/* ── Pestañas ─────────────────────────────────────────────────────────────── */

export function Tabs<T extends string>({
  opciones,
  valor,
  onChange,
}: {
  opciones: { valor: T; etiqueta: string }[]
  valor: T
  onChange: (v: T) => void
}) {
  return (
    <div className="flex flex-wrap gap-2" role="tablist">
      {opciones.map((o) => {
        const activo = o.valor === valor
        return (
          <button
            key={o.valor}
            role="tab"
            aria-selected={activo}
            onClick={() => onChange(o.valor)}
            className={`rounded-md border px-4 py-2 text-sm font-medium transition-colors duration-200 ${
              activo
                ? 'border-espacial bg-espacial text-white'
                : 'border-line bg-transparent text-ink-soft hover:border-line-fuerte hover:text-navy-dark'
            }`}
          >
            {o.etiqueta}
          </button>
        )
      })}
    </div>
  )
}

/* ── Estados de carga, error y vacío ──────────────────────────────────────── */

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`esqueleto rounded-md ${className}`} aria-hidden />
}

export function ErrorState({ mensaje, onReintentar }: { mensaje: string; onReintentar?: () => void }) {
  return (
    <div className="rounded-md border border-danger/30 border-l-2 border-l-danger bg-danger-bg p-5">
      <div className="flex items-start gap-3">
        <StatusDot tono="critical" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-danger">No se pudieron cargar los datos</p>
          <p className="mt-1 break-words text-sm text-ink-soft">{mensaje}</p>
          {import.meta.env.DEV ? (
            <p className="mt-2 text-xs text-ink-soft">
              Comprueba que el backend esté en marcha:{' '}
              <code className="font-mono">uvicorn app.main:app --reload</code>
            </p>
          ) : (
            <p className="mt-2 text-xs text-ink-soft">
              El servidor no pudo leer los datos. Prueba de nuevo en unos segundos; si persiste, el
              problema está en el servidor, no en tu conexión.
            </p>
          )}
        </div>
        {onReintentar && (
          <Button variante="secondary" onClick={onReintentar}>
            Reintentar
          </Button>
        )}
      </div>
    </div>
  )
}

export function EmptyState({ titulo, descripcion }: { titulo: string; descripcion?: string }) {
  return (
    <div className="rounded-md border border-dashed border-line bg-blue-lighter px-6 py-12 text-center">
      <p className="text-sm font-semibold text-navy-dark">{titulo}</p>
      {descripcion && (
        <p className="mx-auto mt-1.5 max-w-md text-sm text-ink-soft">{descripcion}</p>
      )}
    </div>
  )
}

/** Aviso metodológico. Se usa allí donde la aplicación deja de tener datos y
 *  debe decirlo en lugar de rellenar el hueco. */
export function Nota({ children, tono = 'info' }: { children: ReactNode; tono?: string }) {
  const estilos =
    tono === 'warning'
      ? 'border-warn/25 border-l-warn bg-warn-bg'
      : 'border-blue/20 border-l-navy bg-blue-light'
  return (
    <div className={`rounded-md border border-l-2 px-4 py-3 text-sm leading-relaxed text-ink ${estilos}`}>
      {children}
    </div>
  )
}
