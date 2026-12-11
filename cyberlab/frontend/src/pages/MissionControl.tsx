import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { api, ErrorApi, fecha } from '../lib/api'
import type { ComandoHist } from '../lib/api'
import { useSesion } from '../lib/sesion'
import { useTelemetria } from '../lib/telemetria'
import type { Alerta, Entorno, Muestra } from '../lib/telemetria'
import { HEX, Indicador } from '../components/Indicador'
import type { Tono } from '../components/Indicador'
import { MapaOrbital } from '../components/MapaOrbital'
import { Aviso } from '../components/ui'


const SUBSISTEMAS = ['EPS', 'COMMS', 'OBC', 'ADCS', 'THERMAL']
const ESTADO_TONO: Record<Tono, string> = { ok: 'NOMINAL', com: 'SIN ENLACE', aviso: 'AVISO', critico: 'CRÍTICO', apagado: '—' }

const Satelite3D = lazy(() => import('../components/Satelite3D').then((m) => ({ default: m.Satelite3D })))

/** Tono de una variable según la alerta activa que el backend haya abierto para ella. */
export function tonoDe(m: Muestra, variable: string): Tono {
  const a = m.alertas_activas.find((x) => x.variable === variable)
  return a ? (a.nivel === 'CRITICO' ? 'critico' : 'aviso') : 'ok'
}
export function tonoSubsistema(m: Muestra, sub: string): Tono {
  const as = m.alertas_activas.filter((x) => x.subsistema === sub)
  if (as.some((a) => a.nivel === 'CRITICO')) return 'critico'
  if (as.length) return 'aviso'
  if (sub === 'COMMS' && !m.enlace.contacto) return 'com'
  if (sub === 'OBC' && m.obc.estado !== 'NOMINAL') return 'aviso'
  return 'ok'
}

export const ber = (x: number | null) => (x === null ? '—' : x < 1e-12 ? '<1e-12' : x.toExponential(1))
const hms = (s: number) => `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`

export function Simulado() {
  return <span className="rounded border border-violeta/40 px-1.5 py-0.5 font-mono text-[10px] tracking-[0.12em] text-violeta">SIMULADO</span>
}

export function BarraEstado({ m, conexion }: { m: Muestra | null; conexion: string }) {
  const enLinea = conexion === 'en_linea'
  return (
    <div className="panel mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5 font-mono text-xs">
      <span className="flex items-center gap-2">
        <span className={`size-2 rounded-full ${enLinea ? 'bg-ok pulso' : 'bg-critico'}`} />
        <span className={enLinea ? 'text-ok' : 'text-critico'}>{enLinea ? 'TELEMETRÍA EN VIVO' : conexion === 'sin_permiso' ? 'SIN PERMISO' : 'RECONECTANDO…'}</span>
      </span>
      {m && <>
        <span className="text-tenue">T<sub>sim</sub> <span className="text-texto">{m.t_sim.slice(0, 19).replace('T', ' ')} UTC</span></span>
        <span className="text-tenue">ÓRBITA <span className="text-texto">#{m.orbita.numero}</span></span>
        <span className="text-tenue">VELOCIDAD <span className="text-texto">×{m.factor}{m.pausada ? ' · PAUSA' : ''}</span></span>
        <span className={m.orbita.eclipse ? 'text-tenue' : 'text-aviso'}>{m.orbita.eclipse ? '● ECLIPSE' : '☀ ILUMINADO'}</span>
        <span className={m.enlace.contacto ? 'text-ok' : 'text-apagado'}>
          {m.enlace.contacto ? `▲ CONTACTO ${m.enlace.estacion} · ${m.enlace.elevacion}°` : '▽ SIN CONTACTO'}
        </span>
      </>}
      <span className="ml-auto"><Simulado /></span>
    </div>
  )
}

function Estado({ titulo, valor, tono, detalle }: { titulo: string; valor: string; tono: Tono; detalle?: string }) {
  const c = { ok: 'text-ok', com: 'text-com', aviso: 'text-aviso', critico: 'text-critico', apagado: 'text-apagado' }[tono]
  return (
    <div className="panel flex flex-col justify-center px-3 py-3">
      <span className="etiqueta text-[10px]">{titulo}</span>
      <span className={`mt-1 font-mono text-sm font-semibold ${c}`}>{valor}</span>
      {detalle && <span className="mt-0.5 font-mono text-[10.5px] text-apagado">{detalle}</span>}
    </div>
  )
}

function Indicadores({ m }: { m: Muestra }) {
  const e = m.enlace
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Indicador etiqueta="Battery level" valor={Math.round(m.eps.soc)} unidad="%" tono={tonoDe(m, 'Carga de batería')}
                 detalle={`${m.eps.voltaje.toFixed(2)} V`} />
      <Indicador etiqueta="Solar generation" valor={m.eps.potencia_solar} texto={m.eps.potencia_solar.toFixed(1)} unidad="W" max={7}
                 tono={m.orbita.eclipse ? 'apagado' : 'aviso'} detalle={m.eps.estado.toLowerCase()} />
      <Indicador etiqueta="CPU load" valor={Math.round(m.obc.cpu)} unidad="%" tono={tonoDe(m, 'Carga de CPU')} detalle={m.obc.estado} />
      <Indicador etiqueta="Memory usage" valor={Math.round(m.obc.memoria)} unidad="%" tono={tonoDe(m, 'Memoria')} />
      <Indicador etiqueta="Temperature" valor={m.termico.interna} texto={m.termico.interna.toFixed(1)} unidad="°C interna" min={-20} max={60}
                 tono={tonoDe(m, 'Temperatura interna')} detalle={`OBC ${m.obc.temperatura.toFixed(0)} °C`} />
      <Indicador etiqueta="RF signal" valor={e.rssi_dbm} texto={e.rssi_dbm?.toFixed(1)} unidad="dBm" min={-135} max={-95} tono="com"
                 detalle={e.ebn0_db !== null ? `Eb/N0 ${e.ebn0_db} dB` : 'sin enlace'} />
      <Indicador etiqueta="Bit error rate" valor={e.ber === null ? null : Math.min(12, -Math.log10(Math.max(e.ber, 1e-12)))} max={12}
                 texto={ber(e.ber)} tono={tonoDe(m, 'BER')} detalle="FSK no coherente" />
      <Indicador etiqueta="Packet loss" valor={e.perdida_paquetes} texto={e.perdida_paquetes?.toFixed(1)} unidad="%" tono={tonoDe(m, 'Pérdida de paquetes')}
                 detalle={`${e.paquetes_rx}/${e.paquetes_tx} tramas`} />
      <Estado titulo="Uplink status" valor={e.uplink} tono={e.contacto ? 'ok' : 'apagado'} detalle={`${(e.frecuencia_mhz).toFixed(3)} MHz`} />
      <Estado titulo="Downlink status" valor={e.downlink} tono={e.downlink === 'ADQUIRIDO' ? 'com' : e.contacto ? 'aviso' : 'apagado'}
              detalle={e.potencia_tx_dbm !== null ? `${e.potencia_tx_dbm} dBm · 9600 bit/s` : 'TX apagado'} />
      <Estado titulo="Orbital position" valor={`${m.orbita.lat.toFixed(2)}°, ${m.orbita.lon.toFixed(2)}°`} tono="ok"
              detalle={`${m.orbita.alt_km} km · ${m.orbita.velocidad_kms.toFixed(2)} km/s`} />
      <Estado titulo="ADCS" valor={m.adcs.estado} tono={tonoSubsistema(m, 'ADCS')} detalle={`|ω| ${m.adcs.w_total.toFixed(2)} °/s`} />
    </div>
  )
}

const PELIGROSOS = new Set(['REBOOT_OBC', 'TX_DISABLE', 'SAFE_MODE_ON'])

function ConsolaComandos({ m }: { m: Muestra }) {
  const [catalogo, setCatalogo] = useState<Record<string, string>>({})
  const [recientes, setRecientes] = useState<ComandoHist[]>([])
  const [error, setError] = useState<string | null>(null)
  const cargar = useCallback(() => api.comandos().then((r) => { setCatalogo(r.catalogo); setRecientes(r.recientes) }).catch(() => {}), [])
  useEffect(() => { cargar(); const id = window.setInterval(cargar, 3000); return () => window.clearInterval(id) }, [cargar])

  const enviar = async (c: string) => {
    if (PELIGROSOS.has(c) && !window.confirm(`¿Enviar ${c} al satélite virtual?\n${catalogo[c]}`)) return
    setError(null)
    try { await api.enviarComando(c); cargar() } catch (e) { setError(e instanceof ErrorApi ? e.message : 'Error de conexión.') }
  }
  const tono = { EN_COLA: 'text-aviso', EJECUTADO: 'text-ok', RECHAZADO: 'text-critico' }
  return (
    <div className="panel p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="etiqueta">Consola de comandos · lista autorizada</h2>
        <span className={`font-mono text-[10.5px] ${m.enlace.contacto ? 'text-ok' : 'text-aviso'}`}>
          {m.enlace.contacto ? 'ENLACE DE SUBIDA DISPONIBLE' : `SIN CONTACTO · ${m.cola_comandos.length} EN COLA`}
        </span>
      </div>
      <div className="mb-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {Object.entries(catalogo).map(([c, d]) => (
          <button key={c} className={`boton justify-start px-2 py-1.5 font-mono text-[11px] ${PELIGROSOS.has(c) ? 'boton-peligro' : ''}`} title={d} onClick={() => enviar(c)}>
            {c}
          </button>
        ))}
      </div>
      {error && <div className="mb-2"><Aviso>{error}</Aviso></div>}
      <p className="mb-2 text-[11px] text-apagado">Los comandos viajan por la subida: si no hay contacto esperan en cola hasta el próximo paso sobre una estación.</p>
      <ul className="max-h-48 space-y-1 overflow-y-auto font-mono text-[11.5px]">
        {recientes.map((c) => (
          <li key={c.id} className="flex gap-2 border-b border-borde py-1">
            <span className="text-apagado">{fecha(c.ts).slice(-8)}</span>
            <span className="w-28 shrink-0 truncate">{c.comando}</span>
            <span className={tono[c.estado]}>{c.estado}</span>
            <span className="truncate text-tenue">{c.resultado ?? ''}</span>
            <span className="ml-auto text-apagado">{c.autor}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ConsolaEventos({ m, eventos }: { m: Muestra; eventos: Alerta[] }) {
  return (
    <div className="panel p-4">
      <h2 className="etiqueta mb-3">Consola de eventos</h2>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {m.alertas_activas.length === 0
          ? <span className="text-xs text-ok">● Todos los subsistemas dentro de sus límites</span>
          : m.alertas_activas.map((a) => (
            <span key={a.id} className={`rounded border px-2 py-0.5 font-mono text-[11px] ${a.nivel === 'CRITICO' ? 'border-critico/50 bg-critico/10 text-critico' : 'border-aviso/40 text-aviso'}`}>
              {a.subsistema} · {a.mensaje}
            </span>
          ))}
      </div>
      <ul className="max-h-48 space-y-1 overflow-y-auto font-mono text-[11.5px]">
        {eventos.length === 0 && <li className="text-apagado">Sin alertas nuevas desde que abriste la consola.</li>}
        {eventos.map((a) => (
          <li key={a.id} className="flex gap-2 border-b border-borde py-1">
            <span className="text-apagado">{a.t_sim.slice(11, 19)}</span>
            <span className={a.nivel === 'CRITICO' ? 'text-critico' : 'text-aviso'}>{a.nivel}</span>
            <span className="text-tenue">{a.subsistema}</span>
            <span className="truncate">{a.mensaje}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ControlSimulacion({ m, entorno }: { m: Muestra; entorno: Entorno }) {
  const cambiar = (d: { factor?: number; pausada?: boolean }) => api.controlSim(d, entorno).catch(() => {})
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="etiqueta mr-1">Velocidad</span>
      {[1, 10, 20, 60, 120].map((f) => (
        <button key={f} className={`boton px-2 py-1 font-mono text-[11px] ${m.factor === f ? 'border-com text-com' : ''}`}
                onClick={() => cambiar({ factor: f })}>×{f}</button>
      ))}
      <button className="boton px-2 py-1 text-[11px]" onClick={() => cambiar({ pausada: !m.pausada })}>{m.pausada ? 'Reanudar' : 'Pausar'}</button>
    </div>
  )
}

export function MissionControl() {
  const { yo } = useSesion()
  const admin = yo?.usuario.rol === 'ADMINISTRATOR'
  const [entorno, setEntorno] = useState<Entorno>('OPERACIONES')
  const { actual: m, traza, conexion, eventos } = useTelemetria(entorno)
  const sandbox = entorno === 'SANDBOX_RED'

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="etiqueta mb-1.5">MCC · Mission Control</p>
          <h1 className="text-2xl font-bold tracking-tight">Centro de control · STRaND-1 virtual</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {admin && (
            <div className="flex rounded-md border border-borde p-0.5" role="group" aria-label="Entorno">
              {(['OPERACIONES', 'SANDBOX_RED'] as Entorno[]).map((e) => (
                <button key={e} onClick={() => setEntorno(e)} aria-pressed={entorno === e}
                        className={`rounded px-2.5 py-1 font-mono text-[11px] ${entorno === e ? (e === 'SANDBOX_RED' ? 'bg-critico/15 text-critico' : 'bg-com/15 text-com') : 'text-tenue'}`}>
                  {e === 'OPERACIONES' ? 'Operaciones' : 'Sandbox Red Team'}
                </button>
              ))}
            </div>
          )}
          {m && admin && <ControlSimulacion m={m} entorno={entorno} />}
        </div>
      </div>
      {sandbox && (
        <div className="mb-4 rounded-md border border-critico/40 bg-critico/5 p-3 text-xs text-critico">
          Estás viendo la copia aislada que usa el Red Team: lo que ves aquí puede estar manipulado o interferido a propósito.
          {!!m?.manipulacion?.length && <> Campos manipulados ahora: <b>{m.manipulacion.map((d) => `${d.grupo}.${d.campo}`).join(', ')}</b>.</>}
        </div>
      )}
      <BarraEstado m={m} conexion={conexion} />

      {!m ? (
        <div className="panel grid h-96 place-items-center font-mono text-xs tracking-[0.14em] text-tenue">
          {conexion === 'sin_permiso' ? 'TU PERFIL NO TIENE ACCESO A LA TELEMETRÍA' : 'ADQUIRIENDO TELEMETRÍA…'}
        </div>
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-[1.15fr_1fr]">
            <section className="panel relative overflow-hidden" aria-label="Satélite 3D">
              <div className="absolute left-4 top-3 z-10">
                <span className="etiqueta">Satellite 3D</span>
                {/* Leyenda de las luces de estado de la cara frontal */}
                <ul className="mt-2 space-y-1">
                  {SUBSISTEMAS.map((id) => {
                    const t = tonoSubsistema(m, id)
                    return (
                      <li key={id} className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="size-2 rounded-full" style={{ background: HEX[t], boxShadow: `0 0 6px ${HEX[t]}` }} />
                        <span className="w-16 text-tenue">{id}</span>
                        <span style={{ color: HEX[t] }}>{ESTADO_TONO[t]}</span>
                      </li>
                    )
                  })}
                </ul>
              </div>
              <div className="absolute bottom-3 left-4 z-10 font-mono text-[10.5px] leading-relaxed text-apagado">
                Orientación: roll {m.adcs.roll.toFixed(0)}° · pitch {m.adcs.pitch.toFixed(0)}° · yaw {m.adcs.yaw.toFixed(0)}°<br />
                Uptime OBC {hms(m.obc.uptime_s)} · modelo esquemático, no CAD
              </div>
              <div className="h-[26rem] xl:h-full xl:min-h-[30rem]">
                <Suspense fallback={null}>
                  <Satelite3D estado={{
                    roll: m.adcs.roll, pitch: m.adcs.pitch, yaw: m.adcs.yaw, sol: !m.orbita.eclipse,
                    bajada: m.enlace.downlink === 'ADQUIRIDO',
                    subsistemas: SUBSISTEMAS.map((id) => ({ id, tono: tonoSubsistema(m, id) })),
                  }} />
                </Suspense>
              </div>
            </section>
            <section aria-label="Indicadores"><Indicadores m={m} /></section>
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-[1.15fr_1fr]">
            <section className="panel p-4" aria-label="Simulación orbital">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="etiqueta">Orbital simulation · traza terrestre</h2>
                <span className="font-mono text-[10.5px] text-apagado">
                  {m.orbita.periodo_min} min/vuelta · i = {m.orbita.inclinacion_deg}° · TLE 2026-08-09
                </span>
              </div>
              <MapaOrbital lat={m.orbita.lat} lon={m.orbita.lon} traza={traza} estaciones={m.estaciones} eclipse={m.orbita.eclipse} />
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                {m.estaciones.map((s) => (
                  <div key={s.id} className={`rounded-md border px-3 py-2 ${s.visible ? 'border-ok/50 bg-ok/5' : 'border-borde'}`}>
                    <div className="flex justify-between text-xs"><span className="font-semibold">{s.nombre}</span>
                      <span className={`font-mono ${s.visible ? 'text-ok' : 'text-apagado'}`}>{s.visible ? 'EN VISTA' : 'FUERA'}</span></div>
                    <div className="mt-1 font-mono text-[10.5px] text-apagado">elev {s.elevacion}° · {s.distancia_km.toLocaleString('es-ES')} km</div>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-apagado">Estaciones virtuales en lugares reales. Línea discontinua: próxima media órbita.</p>
            </section>
            <div className="grid content-start gap-4">
              <ConsolaEventos m={m} eventos={eventos} />
              {!sandbox && <ConsolaComandos m={m} />}
            </div>
          </div>
        </>
      )}
    </>
  )
}
