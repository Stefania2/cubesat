import { codigo, mmss, type Tutorial } from './datos'

/** Barras animadas de «en reproducción». Quietas con movimiento reducido. */
export function Ecualizador({ activo = true }: { activo?: boolean }) {
  return (
    <span className={`ecualizador ${activo ? '' : 'ecualizador-pausa'}`} aria-hidden>
      <span />
      <span />
      <span />
    </span>
  )
}

/** Miniatura 16:9 con duración, capítulo y estado. `fotograma` es la captura
 *  del propio video; si no hay, la portada; si tampoco, un marcador pendiente. */
export function Miniatura({
  tutorial,
  fotograma,
  activo = false,
  reproduciendo = false,
  compacta = false,
  className = '',
}: {
  tutorial: Tutorial
  fotograma?: string
  activo?: boolean
  reproduciendo?: boolean
  /** En la lista lateral: sin rótulo de estado, que no cabe junto a la duración. */
  compacta?: boolean
  className?: string
}) {
  const imagen = fotograma ?? tutorial.thumbnail
  return (
    <div className={`relative aspect-video overflow-hidden border bg-black ${activo ? 'border-rojo' : 'border-line'} ${className}`}>
      {imagen ? (
        <img
          src={imagen}
          alt=""
          loading="lazy"
          decoding="async"
          className="miniatura-img size-full object-cover"
        />
      ) : (
        <div className="miniatura-pendiente flex size-full flex-col items-center justify-center gap-1">
          <span className="font-mono text-[11px] font-semibold tracking-[0.14em] text-navy-dark">
            {codigo(tutorial)}
          </span>
          <span className="font-mono text-[9px] tracking-[0.12em] text-ink-mute">MINIATURA PENDIENTE</span>
        </div>
      )}

      <span className="absolute left-1.5 top-1.5 bg-canvas/85 px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-[0.08em] text-navy-dark">
        {codigo(tutorial)}
      </span>
      {activo && (
        <span className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/85 to-transparent px-2 pb-1.5 pt-5 font-mono text-[10px] font-semibold tracking-[0.12em] text-white">
          <Ecualizador activo={reproduciendo} />
          {!compacta && (reproduciendo ? 'EN EMISIÓN' : 'SELECCIONADO')}
        </span>
      )}

      <span className="absolute bottom-1.5 right-1.5 bg-canvas/90 px-1.5 py-0.5 font-mono text-[11px] font-medium text-navy-dark tnum">
        {mmss(tutorial.duration)}
      </span>
    </div>
  )
}
