import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import { api, ErrorApi, fecha } from '../lib/api'
import type { Ficha, Verificacion } from '../lib/api'
import { Aviso, Cabecera } from '../components/ui'
import type { CapaMapa } from '../components/MapaCiudad'

const MapaCiudad = lazy(() => import('../components/MapaCiudad').then((m) => ({ default: m.MapaCiudad })))

export const TONO_CLASIF: Record<string, string> = {
  PUBLICO: 'text-ok border-ok/40', INTERNO: 'text-com border-com/40',
  RESTRINGIDO: 'text-aviso border-aviso/40', CONFIDENCIAL: 'text-critico border-critico/50 bg-critico/10',
}

export function Clasif({ c }: { c: string }) {
  return <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] tracking-[0.1em] ${TONO_CLASIF[c]}`}>{c}</span>
}

export function ResultadoIntegridad({ v }: { v: Verificacion }) {
  const ok = v.resultado === 'INTEGRO'
  const fila = (k: string, h: string | null, marca?: boolean) => (
    <div className="grid grid-cols-[8.5rem_1fr] gap-2 py-1">
      <span className="text-tenue">{k}</span>
      <code className={`break-all font-mono text-[11px] ${marca === undefined ? '' : marca ? 'text-ok' : 'text-critico'}`}>{h ?? '—'}</code>
    </div>
  )
  return (
    <div className={`mt-3 rounded-md border p-3 text-xs ${ok ? 'border-ok/40 bg-ok/5' : 'border-critico/50 bg-critico/10'}`}>
      <div className={`mb-2 flex items-center gap-2 font-mono text-sm font-semibold ${ok ? 'text-ok' : 'text-critico'}`}>
        {ok ? '✔ ÍNTEGRO' : '✖ ALTERADO'}
      </div>
      {fila('Hash registrado', v.hash_registrado)}
      {fila('Hash calculado', v.hash_calculado, v.hash_calculado === v.hash_registrado)}
      {fila('Hash de la ficha', v.hash_declarado, v.hash_declarado === v.hash_registrado)}
      <div className="grid grid-cols-[8.5rem_1fr] gap-2 py-1"><span className="text-tenue">Firma del registro</span>
        <span className={v.firma_registro_valida ? 'text-ok' : 'text-critico'}>{v.firma_registro_valida ? 'HMAC válida' : 'no válida'}</span></div>
      <p className="mt-2 text-tenue">{v.motivo}</p>
    </div>
  )
}

function Detalle({ f }: { f: Ficha }) {
  const [v, setV] = useState<Verificacion | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setV(null); setError(null) }, [f.codigo])
  const m = f.metadatos
  const verificar = async () => {
    setError(null)
    try { setV(await api.verificarOriginal(f.codigo)) } catch (e) { setError(e instanceof ErrorApi ? e.message : 'Error de conexión.') }
  }
  const datos: [string, string][] = [
    ['Identificador', f.codigo], ['Misión', f.mision], ['Adquisición', fecha(f.adquirido)], ['Nivel', m.nivel],
    ['Sensor', m.sensor], ['Resolución', m.resolucion_m ? `${m.resolucion_m} m` : '—'], ['Órbita', `#${m.orbita}`],
    ['Elevación solar', `${m.elevacion_solar_deg}°`], ['Nubosidad', `${m.nubosidad_pct} %`],
    ['Coordenadas', `${m.bbox[1].toFixed(3)}…${m.bbox[3].toFixed(3)} N, ${Math.abs(m.bbox[2]).toFixed(3)}…${Math.abs(m.bbox[0]).toFixed(3)} O`],
    ['Sistema', m.crs], ['Elementos', `${f.elementos} · ${(f.bytes / 1024).toFixed(1)} KiB`],
  ]
  return (
    <div className="panel p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{f.titulo}</h2>
        <Clasif c={f.clasificacion} />
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
        {datos.map(([k, val]) => (
          <div key={k}><dt className="etiqueta text-[10px]">{k}</dt><dd className="mt-0.5 font-mono">{val}</dd></div>
        ))}
      </dl>

      <h3 className="etiqueta mb-2 mt-4">Historial de procesamiento</h3>
      <ol className="space-y-1.5 border-l border-borde-fuerte pl-3 text-xs">
        {f.historial.map((h, i) => (
          <li key={i}><span className="font-mono text-com">{h.nivel}</span> {h.paso}
            <span className="ml-1 text-apagado">· {fecha(h.fecha)} · {h.operador}</span></li>
        ))}
      </ol>

      <h3 className="etiqueta mb-1 mt-4">Integridad</h3>
      <code className="block break-all font-mono text-[11px] text-tenue">SHA-256 {f.sha256}</code>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="boton" onClick={verificar}>Verificar integridad</button>
        {f.permisos?.descargar
          ? <a className="boton boton-primario" href={`/api/ciencia/conjuntos/${f.codigo}/descarga`} download>Descargar original</a>
          : <button className="boton" disabled title="Tu perfil no puede descargar este nivel de clasificación">🔒 Descarga restringida</button>}
      </div>
      {error && <div className="mt-2"><Aviso>{error}</Aviso></div>}
      {v && <ResultadoIntegridad v={v} />}
      <p className="mt-3 text-[11px] text-apagado">{m.aviso}</p>
    </div>
  )
}

export function Ciencia() {
  const [fichas, setFichas] = useState<Ficha[] | null>(null)
  const [activas, setActivas] = useState<Set<string>>(new Set(['SDC-GLD-001', 'SDC-GLD-002']))
  const [capas, setCapas] = useState<Record<string, GeoJSON.FeatureCollection>>({})
  const [sel, setSel] = useState<string>('SDC-GLD-002')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { api.conjuntos().then(setFichas).catch((e) => setError(e instanceof ErrorApi ? e.message : 'Error de conexión.')) }, [])
  useEffect(() => {
    fichas?.filter((f) => activas.has(f.codigo) && f.permisos?.ver && !capas[f.codigo]).forEach((f) =>
      api.capa(f.codigo).then((d) => setCapas((c) => ({ ...c, [f.codigo]: d }))).catch(() => {}))
  }, [fichas, activas, capas])

  const visibles: CapaMapa[] = useMemo(() => (fichas ?? [])
    .filter((f) => activas.has(f.codigo) && capas[f.codigo]).map((f) => ({ codigo: f.codigo, capa: f.capa, datos: capas[f.codigo] })),
  [fichas, activas, capas])
  const ficha = fichas?.find((f) => f.codigo === sel)
  const clases = fichas?.find((f) => f.capa === 'cobertura')?.metadatos.clases

  const alternar = (f: Ficha) => {
    if (!f.permisos?.ver) return
    setActivas((s) => { const n = new Set(s); if (n.has(f.codigo)) n.delete(f.codigo); else n.add(f.codigo); return n })
  }

  return (
    <>
      <Cabecera codigo="SDC · Scientific Data Center" titulo="City Mapping Mission · Guildford">
        Productos de observación de la misión CITY-MAPPING-GLD: mapa interactivo por capas, metadatos, historial de procesamiento,
        integridad y descarga según tu nivel de acceso.
      </Cabecera>
      <div className="mb-4 flex gap-3 rounded-md border border-violeta/40 bg-violeta/5 p-3 text-xs leading-relaxed text-violeta">
        <span aria-hidden>◆</span>
        <span>
          <b>Datos sintéticos.</b> STRaND-1 no produjo estos mapas: el laboratorio los genera con reglas simples alrededor del centro
          de Guildford y del río Wey, y las «instalaciones» son puntos inventados. El fondo cartográfico es de OpenStreetMap/CARTO.
        </span>
      </div>
      {error && <Aviso>{error}</Aviso>}
      {fichas && (
        <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
          <div>
            <div className="panel p-3">
              <Suspense fallback={<div className="h-[30rem]" />}>
                <MapaCiudad capas={visibles} bbox={fichas[0].metadatos.bbox} />
              </Suspense>
              {clases && activas.has('SDC-GLD-002') && (
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 px-1 text-[11px] text-tenue">
                  {Object.entries(clases).map(([k, c]) => (
                    <span key={k} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c }} />{k.replace('_', ' ').toLowerCase()}</span>
                  ))}
                </div>
              )}
            </div>
            <div className="panel mt-4 overflow-x-auto">
              <table className="tabla">
                <thead><tr><th>Capa</th><th>Conjunto</th><th>Clasificación</th><th>Acceso</th><th /></tr></thead>
                <tbody>
                  {fichas.map((f) => (
                    <tr key={f.codigo} className={sel === f.codigo ? 'bg-com/5' : ''}>
                      <td>
                        <label className={`flex items-center gap-2 ${f.permisos?.ver ? 'cursor-pointer' : 'opacity-50'}`}>
                          <input type="checkbox" disabled={!f.permisos?.ver} checked={activas.has(f.codigo) && !!f.permisos?.ver}
                                 onChange={() => alternar(f)} />
                          <span className="font-mono text-xs">{f.codigo}</span>
                        </label>
                      </td>
                      <td>{f.titulo}</td>
                      <td><Clasif c={f.clasificacion} /></td>
                      <td className="text-xs">{f.permisos?.ver ? (f.permisos.descargar ? 'ver · descargar' : 'solo ver') : <span className="text-critico">🔒 sin acceso</span>}</td>
                      <td className="text-right"><button className="boton px-2 py-1 text-xs" onClick={() => setSel(f.codigo)}>Ficha</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {ficha && <Detalle f={ficha} />}
        </div>
      )}
    </>
  )
}
