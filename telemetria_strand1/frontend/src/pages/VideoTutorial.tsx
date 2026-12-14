import { useRef } from 'react'
import { Card, CardHeader, Section } from '../components/ui'
import datosTutorial from '../data/tutorial.json'

type Capitulo = { titulo: string; inicio_s: number }
const tutorial = datosTutorial as { duracion_s: number; capitulos: Capitulo[] }

/* Video tutorial de la plataforma. El video, sus subtítulos y la lista de
   capítulos se generan juntos (grabación automatizada de la propia página con
   narración sintética), así que los tiempos de los capítulos son los reales. */

const VIDEO = '/tutorial/tutorial-strand1.mp4'
const SUBTITULOS = '/tutorial/tutorial-strand1.vtt'
const PORTADA = '/tutorial/tutorial-strand1.jpg'

function mmss(s: number) {
  const m = Math.floor(s / 60)
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`
}

export function VideoTutorial() {
  const video = useRef<HTMLVideoElement>(null)

  const irA = (t: number) => {
    const v = video.current
    if (!v) return
    v.currentTime = t
    void v.play().catch(() => {})
    v.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <Section
      title="Video tutorial"
      description={`Un recorrido guiado por la plataforma: qué hay en cada sección y cómo usarla. Duración: ${mmss(tutorial.duracion_s)}.`}
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,2.4fr)_minmax(16rem,1fr)]">
        <div className="min-w-0">
          <video
            ref={video}
            className="aspect-video w-full border border-line bg-black"
            controls
            preload="metadata"
            poster={PORTADA}
            playsInline
          >
            <source src={VIDEO} type="video/mp4" />
            <track kind="captions" src={SUBTITULOS} srcLang="es" label="Español" default />
            Tu navegador no puede reproducir este video.{' '}
            <a href={VIDEO} className="text-navy underline">Descárgalo aquí</a>.
          </video>
          <p className="mt-3 text-xs text-ink-soft">
            Narración con voz sintética. Los subtítulos se pueden activar o desactivar desde el
            reproductor.
          </p>
        </div>

        <Card className="self-start">
          <CardHeader title="Capítulos" description="Pulsa uno para saltar a esa parte del video." />
          <ol className="space-y-1">
            {tutorial.capitulos.map((c, i) => (
              <li key={c.titulo}>
                <button
                  type="button"
                  onClick={() => irA(c.inicio_s)}
                  className="flex w-full items-baseline gap-3 border-l-2 border-transparent px-2 py-1.5 text-left text-sm text-ink-soft transition-colors hover:border-rojo hover:bg-blue-lighter hover:text-navy-dark"
                >
                  <span className="w-10 shrink-0 font-mono text-xs text-navy">{mmss(c.inicio_s)}</span>
                  <span>
                    <span className="sr-only">Capítulo {i + 1}: </span>
                    {c.titulo}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,2.4fr)_minmax(16rem,1fr)]">
        <video
          className="aspect-video w-full border border-line bg-black"
          controls
          preload="metadata"
          playsInline
        >
          <source src="/tutorial/strand1-promo-1080p.mp4" type="video/mp4" />
        </video>
      </div>
    </Section>
  )
}
