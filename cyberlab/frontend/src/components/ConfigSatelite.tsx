import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api, ErrorApi } from '../lib/api'
import type { ConfigSatelite as Config } from '../lib/api'
import type { Entorno } from '../lib/telemetria'
import { Aviso } from './ui'

const TONO = { documentado: 'text-ok border-ok/40', deducido: 'text-com border-com/40', supuesto: 'text-aviso border-aviso/40', configurado: 'text-violeta border-violeta/40' }
const msg = (e: unknown) => (e instanceof ErrorApi ? e.message : 'Error de conexión.')

function Proc({ p }: { p: keyof typeof TONO }) {
  return <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${TONO[p]}`}>{p}</span>
}

/** Configuración del satélite virtual (solo administrador). Cada cambio se valida
 *  en el backend, tiene efecto en el motor y queda auditado en el SOC. */
export function ConfigSatelite() {
  const [entorno, setEntorno] = useState<Entorno>('OPERACIONES')
  const [cfg, setCfg] = useState<Config | null>(null)
  const [param, setParam] = useState<Record<string, string>>({})
  const [umb, setUmb] = useState<Record<string, { aviso: string; critico: string }>>({})
  const [error, setError] = useState<string | null>(null)
  const [hecho, setHecho] = useState<string[] | null>(null)

  const cargar = useCallback((c: Config) => {
    setCfg(c)
    setParam(Object.fromEntries(c.parametros.map((x) => [x.clave, String(x.valor)])))
    setUmb(Object.fromEntries(c.umbrales.map((x) => [x.clave, { aviso: String(x.aviso), critico: String(x.critico) }])))
  }, [])
  useEffect(() => {
    setError(null); setHecho(null)
    api.configuracion(entorno).then(cargar).catch((e) => setError(msg(e)))
  }, [entorno, cargar])

  if (!cfg) return error ? <Aviso>{error}</Aviso> : null

  const cambiosParam = Object.fromEntries(cfg.parametros.filter((x) => Number(param[x.clave]) !== x.valor).map((x) => [x.clave, Number(param[x.clave])]))
  const cambiosUmb = Object.fromEntries(cfg.umbrales
    .filter((x) => Number(umb[x.clave]?.aviso) !== x.aviso || Number(umb[x.clave]?.critico) !== x.critico)
    .map((x) => [x.clave, { aviso: Number(umb[x.clave].aviso), critico: Number(umb[x.clave].critico) }]))
  const pendientes = Object.keys(cambiosParam).length + Object.keys(cambiosUmb).length
  const configurados = cfg.parametros.filter((x) => x.procedencia === 'configurado').length + cfg.umbrales.filter((x) => x.configurado).length

  const aplicar = async (e: FormEvent) => {
    e.preventDefault(); setError(null); setHecho(null)
    if ([...Object.values(cambiosParam), ...Object.values(cambiosUmb).flatMap((u) => [u.aviso, u.critico])].some((n) => !Number.isFinite(n))) {
      setError('Hay valores que no son números.'); return
    }
    try {
      const r = await api.configurar({ parametros: cambiosParam, umbrales: cambiosUmb }, entorno)
      cargar(r); setHecho(r.cambios)
    } catch (er) { setError(msg(er)) }
  }
  const restaurar = async () => {
    if (!window.confirm(`¿Volver a los valores base en ${entorno === 'OPERACIONES' ? 'operaciones' : 'el sandbox'}?`)) return
    setError(null)
    try { const r = await api.configurar({ restaurar: true }, entorno); cargar(r); setHecho(r.cambios) } catch (er) { setError(msg(er)) }
  }

  return (
    <form onSubmit={aplicar}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-md border border-borde p-0.5" role="group" aria-label="Satélite">
          {(['OPERACIONES', 'SANDBOX_RED'] as Entorno[]).map((e) => (
            <button type="button" key={e} onClick={() => setEntorno(e)} aria-pressed={entorno === e}
                    className={`rounded px-2.5 py-1 font-mono text-[11px] ${entorno === e ? (e === 'SANDBOX_RED' ? 'bg-critico/15 text-critico' : 'bg-com/15 text-com') : 'text-tenue'}`}>
              {e === 'OPERACIONES' ? 'Satélite de operaciones' : 'Satélite del sandbox'}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <button type="button" className="boton" disabled={!configurados} onClick={restaurar}>↺ Valores base{configurados ? ` (${configurados})` : ''}</button>
          <button className="boton boton-primario" disabled={!pendientes}>Aplicar {pendientes || ''} cambio{pendientes === 1 ? '' : 's'}</button>
        </div>
      </div>
      <p className="mb-4 max-w-3xl text-xs text-tenue">
        Los cambios afectan al motor al instante y quedan en el registro de seguridad como cambio de configuración. Un valor cambiado
        deja de ser un dato de STRaND-1 y se rotula <Proc p="configurado" />. Frecuencia, tasa de bits y órbita son datos de la misión
        y no se configuran. Restaurar el satélite (SOC o sandbox) vuelve también a los valores base.
      </p>
      {error && <div className="mb-3"><Aviso>{error}</Aviso></div>}
      {hecho && <p className="mb-3 font-mono text-[11.5px] text-ok">{hecho.length ? `✓ ${hecho.join(' · ')}` : 'Sin cambios.'}</p>}

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="panel overflow-x-auto p-4">
          <h3 className="etiqueta mb-3">Parámetros del modelo</h3>
          <table className="tabla">
            <thead><tr><th>Parámetro</th><th>Valor</th><th>Base</th><th>Procedencia</th></tr></thead>
            <tbody>{cfg.parametros.map((x) => (
              <tr key={x.clave}>
                <td>{x.descripcion}<div className="font-mono text-[10px] text-apagado">{x.clave} · {x.min}–{x.max} {x.unidad}</div></td>
                <td><input className="campo w-24 font-mono text-xs" inputMode="decimal" aria-label={x.descripcion}
                           value={param[x.clave] ?? ''} onChange={(e) => setParam({ ...param, [x.clave]: e.target.value })} /> <span className="text-xs text-tenue">{x.unidad}</span></td>
                <td className="whitespace-nowrap font-mono text-xs text-apagado">{x.base} {x.unidad}</td>
                <td><Proc p={x.procedencia} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="panel overflow-x-auto p-4">
          <h3 className="etiqueta mb-3">Umbrales de alerta</h3>
          <table className="tabla">
            <thead><tr><th>Variable</th><th>Aviso</th><th>Crítico</th><th>Base</th></tr></thead>
            <tbody>{cfg.umbrales.map((x) => (
              <tr key={x.clave}>
                <td><span className="font-mono text-[10px] text-apagado">{x.subsistema}</span> {x.variable}
                  <div className="font-mono text-[10px] text-apagado">alerta si {x.comparacion === '<' ? '≤' : '≥'} umbral{x.configurado && <span className="text-violeta"> · configurado</span>}</div></td>
                {(['aviso', 'critico'] as const).map((n) => (
                  <td key={n}><input className="campo w-20 font-mono text-xs" inputMode="decimal" aria-label={`${x.variable}: ${n}`}
                                     value={umb[x.clave]?.[n] ?? ''} onChange={(e) => setUmb({ ...umb, [x.clave]: { ...umb[x.clave], [n]: e.target.value } })} /></td>
                ))}
                <td className="whitespace-nowrap font-mono text-xs text-apagado">{x.aviso_base} / {x.critico_base} {x.unidad}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>
    </form>
  )
}
