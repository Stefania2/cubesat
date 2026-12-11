import type { Modulo } from '../lib/modulos'
import { Cabecera } from '../components/ui'

/** Módulos de fases posteriores: muestra qué contendrá y quién podrá usarlo. */
export function Proximamente({ modulo }: { modulo: Modulo }) {
  return (
    <>
      <Cabecera codigo={`${modulo.codigo} · fase ${modulo.fase}`} titulo={modulo.titulo}>{modulo.descripcion}</Cabecera>
      <div className="panel p-6">
        <div className="mb-5 flex items-center gap-2">
          <span className="size-2 rounded-full bg-aviso pulso" />
          <span className="etiqueta text-aviso">En construcción · fase {modulo.fase}</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {modulo.hijos.map((h) => (
            <div key={h} className="rounded-md border border-dashed border-borde-fuerte p-4">
              <p className="text-sm font-semibold">{h}</p>
              <p className="mt-1 text-xs text-apagado">Pendiente</p>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
