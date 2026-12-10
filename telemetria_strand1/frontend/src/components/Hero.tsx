import { useNavigate } from 'react-router-dom'
import { Button } from './ui'
import { frecuenciaMHz } from '../lib/format'
import type { Status } from '../lib/api'

/** Ilustración minimalista de un CubeSat 3U con paneles desplegados. */
function CubeSatIcon() {
  return (
    <svg viewBox="0 0 120 80" className="h-12 w-auto shrink-0" role="img" aria-label="CubeSat 3U">
      <g fill="none" stroke="#6EA8FE" strokeWidth="1.6" strokeLinejoin="miter">
        <rect x="48" y="24" width="24" height="32" fill="#171B27" />
        <path d="M48 32h24M48 40h24M48 48h24" strokeWidth="1" stroke="#3B5F99" />
        <path d="M48 30 L18 22 L18 44 L48 52" fill="#10204A" />
        <path d="M72 30 L102 22 L102 44 L72 52" fill="#10204A" />
        <path d="M24 26v16M32 28v14M40 30v12" strokeWidth="0.9" stroke="#3B5F99" />
        <path d="M96 26v16M88 28v14M80 30v12" strokeWidth="0.9" stroke="#3B5F99" />
        <path d="M60 24V12" strokeLinecap="square" />
        <rect x="57.5" y="7.5" width="5" height="5" fill="#FC3D21" stroke="#FC3D21" />
      </g>
    </svg>
  )
}

/** Ficha del satélite con el mismo lenguaje visual que los paneles del gemelo
 *  digital (`gd-panel`); se muestra en su columna derecha, bajo «Componente». */
export function FichaSatelite({ status }: { status: Status | null }) {
  const datos: [string, string][] = [
    ['Número NORAD (su «matrícula»)', String(status?.norad_id ?? 39090)],
    ['Tamaño', 'CubeSat 3U (10 × 10 × 34 cm)'],
    ['Frecuencia de radio', frecuenciaMHz(437_568_000)],
    ['Velocidad de envío', '9600 bits por segundo'],
    ['Estado actual', 'Inactivo (ya no transmite)'],
    ['Mensajes guardados', status ? status.frames.toLocaleString('es-ES') : '—'],
  ]
  return (
    <section className="gd-panel" aria-label="Ficha del satélite">
      <h2 className="gd-panel-titulo">
        <span>Ficha técnica</span>
        <small>STRaND-1 · Universidad de Surrey y SSTL (Reino Unido)</small>
      </h2>
      <div className="mb-3 flex items-center gap-3">
        <CubeSatIcon />
        <div className="text-[15px] font-semibold">Ficha del satélite</div>
      </div>
      <dl className="gd-dl">
        {datos.map(([etiqueta, valor]) => (
          <div key={etiqueta} className="contents">
            <dt>{etiqueta}</dt>
            <dd className="gd-mono">{valor}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function Hero({ status }: { status: Status | null }) {
  const navigate = useNavigate()

  return (
    <>
      <section className="relative mb-0 grid gap-10 pb-10 pt-6 sm:pt-10 lg:grid-cols-[1.4fr_1fr] lg:gap-16 lg:pb-12">
        <div className="flex flex-col justify-center">
          <span className="antetitulo mb-6">STRAND-1 • NORAD {status?.norad_id ?? 39090}</span>
          <h1 className="text-[2.25rem] font-extrabold leading-[1.05] tracking-[-0.025em] text-navy-dark sm:text-5xl lg:text-[3.75rem]">
            STRaND-1: un satélite del tamaño de una barra de pan
          </h1>
          <p className="mt-6 max-w-2xl text-base leading-relaxed text-ink-soft sm:text-[17px]">
            STRaND-1 es un pequeño satélite británico (un <em>CubeSat</em>) lanzado en 2013. Mientras
            funcionó, enviaba por radio mensajes con datos sobre sí mismo: el voltaje de sus
            baterías, la energía de sus paneles solares y más. Antenas de aficionados de todo el
            mundo, la red SatNOGS, guardaron esos mensajes. Aquí puedes verlo en 3D, revisar su
            salud y seguirlo pasando sobre las estaciones que lo escucharon.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Button variante="cta" className="enlace-flecha px-5 py-2.5" onClick={() => navigate('/observations')}>
              Verlo pasar sobre una antena
              <span className="flecha" aria-hidden>→</span>
            </Button>
          </div>
        </div>

        {/* Órbita decorativa: solo ambientación, sin datos. */}
        <div className="relative hidden items-center justify-center lg:flex" aria-hidden>
          <svg viewBox="0 0 320 320" className="w-full max-w-[340px]">
            <circle cx="160" cy="160" r="150" fill="none" stroke="rgb(255 255 255 / 0.12)" />
            <circle cx="160" cy="160" r="104" fill="none" stroke="rgb(255 255 255 / 0.18)" strokeDasharray="2 6" />
            <circle cx="160" cy="160" r="58" fill="#12151F" stroke="rgb(255 255 255 / 0.25)" />
            <path d="M102 160a58 58 0 0 1 116 0" fill="none" stroke="#105BD8" strokeWidth="2" />
            <ellipse cx="160" cy="160" rx="150" ry="52" fill="none" stroke="#6EA8FE" strokeOpacity="0.55" transform="rotate(-28 160 160)" />
            <rect x="282" y="104" width="10" height="10" fill="#FC3D21" transform="rotate(-28 287 109)" />
            <text x="160" y="312" textAnchor="middle" fill="#A7AFBD" fontFamily="JetBrains Mono, monospace" fontSize="10" letterSpacing="2">
              ÓRBITA BAJA · LEO
            </text>
          </svg>
        </div>
      </section>

    </>
  )
}
