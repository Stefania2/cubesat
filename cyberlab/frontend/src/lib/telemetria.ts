/** Conexión única y compartida al WebSocket de telemetría simulada.
 *  Todas las páginas leen del mismo almacén con `useTelemetria()`; la conexión
 *  se abre con el primer suscriptor y se cierra al irse el último. */
import { useSyncExternalStore } from 'react'

export interface Estacion { id: string; nombre: string; lat: number; lon: number; elevacion: number; distancia_km: number; visible: boolean }
export interface Alerta { id: number; subsistema: string; variable: string; nivel: 'AVISO' | 'CRITICO'; mensaje: string; t_sim: string; ts?: string | null }
export interface Muestra {
  t_sim: string
  entorno: string
  factor: number
  pausada: boolean
  orbita: { lat: number; lon: number; alt_km: number; velocidad_kms: number; eclipse: boolean; periodo_min: number; numero: number; inclinacion_deg: number }
  estaciones: Estacion[]
  enlace: {
    contacto: boolean; estacion: string | null; elevacion: number | null; distancia_km: number | null
    frecuencia_mhz: number; potencia_tx_dbm: number | null; tx_activo: boolean; interferencia_db: number
    rssi_dbm: number | null; cn0_dbhz: number | null; ebn0_db: number | null; ber: number | null; perdida_paquetes: number | null
    paquetes_tx: number; paquetes_rx: number; uplink: string; downlink: string
  }
  eps: { soc: number; voltaje: number; corriente: number; potencia_solar: number; consumo: number; estado: string; ciclo_tx: number }
  obc: { cpu: number; memoria: number; temperatura: number; estado: string; uptime_s: number }
  adcs: { roll: number; pitch: number; yaw: number; wx: number; wy: number; wz: number; w_total: number; estado: string }
  termico: { interna: number; bateria: number; obc: number; transmisor: number; panel_pos: number; panel_neg: number }
  cola_comandos: string[]
  alertas_activas: Alerta[]
  alertas_nuevas?: Alerta[]
  traza?: [number, number][]
}

/** Punto compacto para las gráficas. */
export interface Punto {
  t: number; hora: string
  soc: number; voltaje: number; corriente: number; solar: number; consumo: number
  ebn0: number | null; rssi: number | null; ber: number | null; perdida: number | null; contacto: number
  cpu: number; memoria: number; t_obc: number
  roll: number; pitch: number; yaw: number; w: number
  t_int: number; t_bat: number; t_tx: number; t_ppos: number; t_pneg: number; eclipse: number
}

export type Conexion = 'conectando' | 'en_linea' | 'sin_conexion' | 'sin_permiso'

interface Almacen { actual: Muestra | null; serie: Punto[]; traza: [number, number][]; conexion: Conexion; eventos: Alerta[] }

const MAX = 900
let estado: Almacen = { actual: null, serie: [], traza: [], conexion: 'conectando', eventos: [] }
const oyentes = new Set<() => void>()
let ws: WebSocket | null = null
let reintento = 0
let temporizador: number | undefined

const emitir = (cambio: Partial<Almacen>) => {
  estado = { ...estado, ...cambio }
  oyentes.forEach((f) => f())
}

export const aPunto = (m: Muestra): Punto => {
  const d = new Date(m.t_sim)
  return {
    t: d.getTime(), hora: d.toISOString().slice(11, 16),
    soc: m.eps.soc, voltaje: m.eps.voltaje, corriente: m.eps.corriente, solar: m.eps.potencia_solar, consumo: m.eps.consumo,
    ebn0: m.enlace.ebn0_db, rssi: m.enlace.rssi_dbm,
    // Con buen enlace la BER cae a ~1e-60: se fija al suelo de la gráfica (1e-12) para que la curva se vea.
    ber: m.enlace.ber === null ? null : Math.max(m.enlace.ber, 1e-12), perdida: m.enlace.perdida_paquetes,
    contacto: m.enlace.contacto ? 1 : 0,
    cpu: m.obc.cpu, memoria: m.obc.memoria, t_obc: m.obc.temperatura,
    roll: m.adcs.roll, pitch: m.adcs.pitch, yaw: m.adcs.yaw, w: m.adcs.w_total,
    t_int: m.termico.interna, t_bat: m.termico.bateria, t_tx: m.termico.transmisor,
    t_ppos: m.termico.panel_pos, t_pneg: m.termico.panel_neg, eclipse: m.orbita.eclipse ? 1 : 0,
  }
}

function conectar() {
  clearTimeout(temporizador)
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/telemetria`
  ws = new WebSocket(url)
  emitir({ conexion: 'conectando' })
  ws.onopen = () => { reintento = 0; emitir({ conexion: 'en_linea' }) }
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data)
    if (m.tipo === 'historial') {
      const muestras = m.muestras as Muestra[]
      const traza = [...muestras].reverse().find((x) => x.traza)?.traza
      emitir({ serie: muestras.map(aPunto).slice(-MAX), ...(traza ? { traza } : {}) })
    } else if (m.tipo === 'muestra') {
      const mu = m as Muestra
      const serie = [...estado.serie, aPunto(mu)]
      emitir({
        actual: mu,
        serie: serie.length > MAX ? serie.slice(-MAX) : serie,
        ...(mu.traza ? { traza: mu.traza } : {}),
        ...(mu.alertas_nuevas?.length ? { eventos: [...mu.alertas_nuevas, ...estado.eventos].slice(0, 50) } : {}),
      })
    }
  }
  ws.onclose = (ev) => {
    ws = null
    if (ev.code === 4401 || ev.code === 4403) { emitir({ conexion: 'sin_permiso' }); return }
    emitir({ conexion: 'sin_conexion' })
    if (oyentes.size) {
      reintento = Math.min(reintento + 1, 5)
      temporizador = window.setTimeout(conectar, 1000 * 2 ** reintento)
    }
  }
}

function suscribir(f: () => void) {
  oyentes.add(f)
  if (!ws && oyentes.size === 1) conectar()
  return () => {
    oyentes.delete(f)
    if (!oyentes.size) {
      clearTimeout(temporizador)
      ws?.close()
      ws = null
      estado = { ...estado, conexion: 'conectando' }
    }
  }
}

export function useTelemetria(): Almacen {
  return useSyncExternalStore(suscribir, () => estado)
}

/** Al cerrar sesión: se olvida todo lo recibido. */
export function olvidarTelemetria() {
  ws?.close()
  ws = null
  estado = { actual: null, serie: [], traza: [], conexion: 'conectando', eventos: [] }
}
