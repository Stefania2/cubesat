import { useEffect, useMemo, useState } from 'react'
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, fecha } from '../lib/api'
import type { AlertaHist, Parametros } from '../lib/api'
import { useTelemetria } from '../lib/telemetria'
import type { Muestra, Punto } from '../lib/telemetria'
import { BarraEstado, ber, Simulado, tonoDe } from './MissionControl'
import type { Tono } from '../components/Indicador'

type Sub = 'EPS' | 'COMMS' | 'OBC' | 'ADCS' | 'THERMAL'
const SUBS: [Sub, string][] = [
  ['EPS', 'Electrical Power System'], ['COMMS', 'Communication System'], ['OBC', 'On-Board Computer'],
  ['ADCS', 'Attitude Determination & Control'], ['THERMAL', 'Thermal'],
]

interface Serie { clave: keyof Punto; nombre: string; color: string }

export function Grafica({ titulo, datos, series, unidad, log, dominio }: {
  titulo: string; datos: Punto[]; series: Serie[]; unidad: string; log?: boolean; dominio?: [number | 'auto', number | 'auto']
}) {
  return (
    <div className="panel p-3">
      <div className="mb-1 flex items-center justify-between px-1">
        <span className="text-xs font-semibold">{titulo}</span>
        <span className="flex gap-3">
          {series.map((s) => (
            <span key={String(s.clave)} className="flex items-center gap-1 font-mono text-[10px] text-tenue">
              <span className="h-0.5 w-3" style={{ background: s.color }} />{s.nombre}
            </span>
          ))}
        </span>
      </div>
      <div className="h-44">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={datos} margin={{ top: 6, right: 8, bottom: 0, left: -8 }}>
            <CartesianGrid stroke="rgb(120 160 220 / 0.1)" vertical={false} />
            <XAxis dataKey="hora" tick={{ fill: '#66748c', fontSize: 10 }} minTickGap={40} stroke="rgb(120 160 220 / 0.2)" />
            <YAxis yAxisId="v" tick={{ fill: '#66748c', fontSize: 10 }} stroke="rgb(120 160 220 / 0.2)" width={52}
                   scale={log ? 'log' : 'auto'} domain={dominio ?? (log ? [1e-12, 1] : ['auto', 'auto'])} allowDataOverflow={log}
                   tickFormatter={(v: number) => (log ? v.toExponential(0) : `${+v.toFixed(2)}`)} />
            <YAxis yAxisId="e" hide domain={[0, 1]} />
            {/* Bandas de eclipse (sombreado) */}
            <Area yAxisId="e" dataKey="eclipse" type="step" stroke="none" fill="rgb(148 163 184 / 0.08)" isAnimationActive={false} />
            <Tooltip contentStyle={{ background: '#0b1220', border: '1px solid rgb(120 160 220 / 0.3)', fontSize: 12 }}
                     labelStyle={{ color: '#93a1b8' }}
                     formatter={(v, n) => (n === 'eclipse' ? [v ? 'sí' : 'no', 'eclipse']
                       : [typeof v === 'number' ? (log ? v.toExponential(2) : v.toFixed(2)) + ' ' + unidad : '—', n])} />
            {series.map((s) => (
              <Line key={String(s.clave)} yAxisId="v" dataKey={s.clave} name={s.nombre} stroke={s.color} dot={false}
                    strokeWidth={1.6} isAnimationActive={false} connectNulls={false} />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

function Dato({ k, v, tono = 'ok' }: { k: string; v: string; tono?: Tono }) {
  const c = { ok: 'text-texto', com: 'text-com', aviso: 'text-aviso', critico: 'text-critico', apagado: 'text-apagado' }[tono]
  return (
    <div className="panel px-3 py-2.5">
      <div className="etiqueta text-[10px]">{k}</div>
      <div className={`mt-1 font-mono text-base font-semibold ${c}`}>{v}</div>
    </div>
  )
}

function Vista({ sub, m, serie }: { sub: Sub; m: Muestra; serie: Punto[] }) {
  const e = m.enlace
  if (sub === 'EPS') return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-5">
        <Dato k="Voltaje" v={`${m.eps.voltaje.toFixed(2)} V`} tono={tonoDe(m, 'Voltaje de batería')} />
        <Dato k="Corriente" v={`${m.eps.corriente >= 0 ? '+' : ''}${m.eps.corriente.toFixed(3)} A`} />
        <Dato k="Potencia solar" v={`${m.eps.potencia_solar.toFixed(2)} W`} />
        <Dato k="Batería" v={`${m.eps.soc.toFixed(1)} %`} tono={tonoDe(m, 'Carga de batería')} />
        <Dato k="Estado" v={m.eps.estado} tono={m.eps.estado === 'CARGANDO' ? 'ok' : 'aviso'} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Grafica titulo="Estado de batería" datos={serie} unidad="%" dominio={[0, 100]} series={[{ clave: 'soc', nombre: 'SOC', color: '#34d399' }]} />
        <Grafica titulo="Voltaje de batería" datos={serie} unidad="V" series={[{ clave: 'voltaje', nombre: 'V', color: '#60a5fa' }]} />
        <Grafica titulo="Generación y consumo" datos={serie} unidad="W" series={[
          { clave: 'solar', nombre: 'solar', color: '#fbbf24' }, { clave: 'consumo', nombre: 'consumo', color: '#f87171' }]} />
        <Grafica titulo="Corriente de batería (+ carga)" datos={serie} unidad="A" series={[{ clave: 'corriente', nombre: 'I', color: '#a78bfa' }]} />
      </div>
    </>
  )
  if (sub === 'COMMS') return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-6">
        <Dato k="Frecuencia" v={`${e.frecuencia_mhz.toFixed(3)} MHz`} tono="com" />
        <Dato k="Potencia TX" v={e.potencia_tx_dbm !== null ? `${e.potencia_tx_dbm} dBm` : 'apagado'} tono={e.tx_activo ? 'ok' : 'aviso'} />
        <Dato k="SNR (Eb/N0)" v={e.ebn0_db !== null ? `${e.ebn0_db} dB` : '—'} tono={e.ebn0_db === null ? 'apagado' : 'com'} />
        <Dato k="BER" v={ber(e.ber)} tono={e.ber === null ? 'apagado' : tonoDe(m, 'BER')} />
        <Dato k="Tramas TX / RX" v={`${e.paquetes_tx} / ${e.paquetes_rx}`} />
        <Dato k="Estación" v={e.estacion ?? 'sin contacto'} tono={e.contacto ? 'ok' : 'apagado'} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Grafica titulo="Calidad de señal (Eb/N0)" datos={serie} unidad="dB" series={[{ clave: 'ebn0', nombre: 'Eb/N0', color: '#60a5fa' }]} />
        <Grafica titulo="Potencia recibida (RSSI)" datos={serie} unidad="dBm" series={[{ clave: 'rssi', nombre: 'RSSI', color: '#34d399' }]} />
        <Grafica titulo="Tasa de error de bit" datos={serie} unidad="" log series={[{ clave: 'ber', nombre: 'BER', color: '#fbbf24' }]} />
        <Grafica titulo="Pérdida de tramas" datos={serie} unidad="%" series={[{ clave: 'perdida', nombre: 'pérdida', color: '#f87171' }]} />
      </div>
      <p className="mt-2 text-[11px] text-apagado">Sin contacto no hay medida de enlace: las curvas se interrumpen en vez de mostrar cero.</p>
    </>
  )
  if (sub === 'OBC') return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        <Dato k="Procesamiento" v={`${m.obc.cpu.toFixed(1)} %`} tono={tonoDe(m, 'Carga de CPU')} />
        <Dato k="Memoria" v={`${m.obc.memoria.toFixed(1)} %`} tono={tonoDe(m, 'Memoria')} />
        <Dato k="Temperatura" v={`${m.obc.temperatura.toFixed(1)} °C`} />
        <Dato k="Ejecución" v={m.obc.estado} tono={m.obc.estado === 'NOMINAL' ? 'ok' : 'aviso'} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Grafica titulo="Carga de CPU" datos={serie} unidad="%" dominio={[0, 100]} series={[{ clave: 'cpu', nombre: 'CPU', color: '#60a5fa' }]} />
        <Grafica titulo="Uso de memoria" datos={serie} unidad="%" dominio={[0, 100]} series={[{ clave: 'memoria', nombre: 'memoria', color: '#a78bfa' }]} />
        <Grafica titulo="Temperatura del OBC" datos={serie} unidad="°C" series={[{ clave: 't_obc', nombre: 'OBC', color: '#fbbf24' }]} />
      </div>
    </>
  )
  if (sub === 'ADCS') return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-5">
        <Dato k="Roll" v={`${m.adcs.roll.toFixed(1)}°`} />
        <Dato k="Pitch" v={`${m.adcs.pitch.toFixed(1)}°`} />
        <Dato k="Yaw" v={`${m.adcs.yaw.toFixed(1)}°`} />
        <Dato k="Velocidad angular" v={`${m.adcs.w_total.toFixed(3)} °/s`} tono={tonoDe(m, 'Velocidad angular')} />
        <Dato k="Estabilización" v={m.adcs.estado} tono={m.adcs.estado === 'ESTABILIZADO' ? 'ok' : 'aviso'} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Grafica titulo="Orientación" datos={serie} unidad="°" dominio={[-180, 180]} series={[
          { clave: 'roll', nombre: 'roll', color: '#f87171' }, { clave: 'pitch', nombre: 'pitch', color: '#34d399' }, { clave: 'yaw', nombre: 'yaw', color: '#60a5fa' }]} />
        <Grafica titulo="Velocidad angular total" datos={serie} unidad="°/s" series={[{ clave: 'w', nombre: '|ω|', color: '#fbbf24' }]} />
      </div>
      <p className="mt-2 text-[11px] text-apagado">STRaND-1 no transmitía su actitud: toda la orientación de este módulo es simulada.</p>
    </>
  )
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-6">
        <Dato k="Interna" v={`${m.termico.interna.toFixed(1)} °C`} tono={tonoDe(m, 'Temperatura interna')} />
        <Dato k="Batería" v={`${m.termico.bateria.toFixed(1)} °C`} tono={tonoDe(m, 'Temperatura de batería')} />
        <Dato k="OBC" v={`${m.termico.obc.toFixed(1)} °C`} />
        <Dato k="Transmisor" v={`${m.termico.transmisor.toFixed(1)} °C`} />
        <Dato k="Panel +X" v={`${m.termico.panel_pos.toFixed(1)} °C`} />
        <Dato k="Panel −X" v={`${m.termico.panel_neg.toFixed(1)} °C`} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Grafica titulo="Temperaturas internas" datos={serie} unidad="°C" series={[
          { clave: 't_int', nombre: 'interna', color: '#34d399' }, { clave: 't_bat', nombre: 'batería', color: '#60a5fa' }, { clave: 't_tx', nombre: 'TX', color: '#fbbf24' }]} />
        <Grafica titulo="Paneles solares" datos={serie} unidad="°C" series={[
          { clave: 't_ppos', nombre: '+X', color: '#f87171' }, { clave: 't_pneg', nombre: '−X', color: '#a78bfa' }]} />
      </div>
    </>
  )
}

const TONO_PROC = { documentado: 'text-ok border-ok/40', deducido: 'text-com border-com/40', supuesto: 'text-aviso border-aviso/40', configurado: 'text-violeta border-violeta/40' }

function Procedencia() {
  const [p, setP] = useState<Parametros | null>(null)
  useEffect(() => { api.parametros().then(setP).catch(() => {}) }, [])
  if (!p) return null
  return (
    <details className="panel mt-6 p-4">
      <summary className="cursor-pointer text-sm font-semibold">Parámetros del modelo y su procedencia</summary>
      <p className="mt-2 text-xs text-tenue">
        <b className="text-ok">Documentado</b>: lo publica una fuente de la misión. <b className="text-com">Deducido</b>: calculado del TLE
        versionado. <b className="text-aviso">Supuesto</b>: valor de ingeniería sin fuente de STRaND-1. <b className="text-violeta">Configurado</b>: cambiado por el
        administrador del laboratorio; ya no es un dato de la misión. Todo lo demás lo genera el motor: es simulado.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="tabla">
          <thead><tr><th>Parámetro</th><th>Valor</th><th>Procedencia</th><th>Fuente</th></tr></thead>
          <tbody>
            {p.parametros.map((x) => (
              <tr key={x.clave}>
                <td>{x.descripcion}</td>
                <td className="whitespace-nowrap font-mono text-xs">{String(x.valor)} {x.unidad}</td>
                <td><span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${TONO_PROC[x.procedencia]}`}>{x.procedencia}</span></td>
                <td className="text-xs text-apagado">{x.fuente}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

function HistorialAlertas({ sub }: { sub: Sub }) {
  const [lista, setLista] = useState<AlertaHist[]>([])
  useEffect(() => {
    const cargar = () => api.alertas().then(setLista).catch(() => {})
    cargar()
    const id = window.setInterval(cargar, 5000)
    return () => window.clearInterval(id)
  }, [])
  const propias = lista.filter((a) => a.subsistema === sub).slice(0, 12)
  return (
    <div className="panel mt-4 p-4">
      <h3 className="etiqueta mb-2">Alertas de {sub}</h3>
      {propias.length === 0 ? <p className="text-xs text-apagado">Ninguna alerta registrada para este subsistema.</p> : (
        <ul className="space-y-1 font-mono text-[11.5px]">
          {propias.map((a) => (
            <li key={a.id} className="flex flex-wrap gap-x-3 border-b border-borde py-1">
              <span className="text-apagado">{fecha(a.ts)}</span>
              <span className={a.nivel === 'CRITICO' ? 'text-critico' : 'text-aviso'}>{a.nivel}</span>
              <span>{a.mensaje}</span>
              <span className={`ml-auto ${a.activa ? 'text-critico' : 'text-ok'}`}>{a.activa ? 'ACTIVA' : `resuelta ${fecha(a.resuelta).slice(-8)}`}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function Telemetria() {
  const { actual: m, serie, conexion } = useTelemetria()
  const [sub, setSub] = useState<Sub>('EPS')
  const datos = useMemo(() => serie, [serie])
  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="etiqueta mb-1.5">TLM · Telemetry</p>
          <h1 className="text-2xl font-bold tracking-tight">Telemetría y diagnóstico</h1>
          <p className="mt-1.5 text-sm text-tenue">Las gráficas cubren los últimos minutos reales (a ×{m?.factor ?? 20}, casi una órbita). Bandas grises: eclipse.</p>
        </div>
        <Simulado />
      </div>
      <BarraEstado m={m} conexion={conexion} />
      <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-borde">
        {SUBS.map(([id, nombre]) => {
          const alerta = m?.alertas_activas.some((a) => a.subsistema === id)
          return (
            <button key={id} role="tab" aria-selected={sub === id} onClick={() => setSub(id)} title={nombre}
                    className={`-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium ${sub === id ? 'border-com text-texto' : 'border-transparent text-tenue hover:text-texto'}`}>
              {id}{alerta && <span className="size-1.5 rounded-full bg-aviso" />}
            </button>
          )
        })}
      </div>
      {!m ? <div className="panel grid h-80 place-items-center font-mono text-xs text-tenue">ADQUIRIENDO TELEMETRÍA…</div> : (
        <>
          <p className="etiqueta mb-3">{SUBS.find((s) => s[0] === sub)?.[1]}</p>
          <Vista sub={sub} m={m} serie={datos} />
          <HistorialAlertas sub={sub} />
        </>
      )}
      <Procedencia />
    </>
  )
}
