import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { api, ErrorApi, fecha } from '../lib/api'
import type { AnalisisComando, Consecuencias, EstadoRed, ResultadoAcceso, Verificacion } from '../lib/api'
import { useSesion } from '../lib/sesion'
import { useTelemetria } from '../lib/telemetria'
import type { Muestra } from '../lib/telemetria'
import { Indicador } from '../components/Indicador'
import { Aviso, InsigniaSeveridad } from '../components/ui'
import { BarraEstado, ber } from './MissionControl'
import { Grafica } from './Telemetria'
import { Clasif, ResultadoIntegridad } from './Ciencia'

type Esc = 1 | 2 | 3 | 4 | 5 | 6
const ESCENARIOS: [Esc, string, string][] = [
  [1, 'Unauthorized Access', 'Acceso no autorizado a la consola de la estación terrena virtual'],
  [2, 'Telemetry Manipulation', 'Alterar valores en el flujo de telemetría del satélite del sandbox'],
  [3, 'Data Exfiltration', 'Extraer conjuntos científicos protegidos (copias del sandbox)'],
  [4, 'Command Injection', 'Introducir comandos no autorizados en la consola del satélite'],
  [5, 'Communication Interference', 'Añadir ruido al canal de radio del sandbox'],
  [6, 'Data Integrity Attack', 'Modificar archivos científicos y comprobar si se detecta'],
]
const msg = (e: unknown) => (e instanceof ErrorApi ? e.message : 'Error de conexión.')

function Caja({ titulo, children, extra }: { titulo: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="panel mb-4 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="etiqueta">{titulo}</h3>{extra}</div>
      {children}
    </div>
  )
}

/* ── 1 ─────────────────────────────────────────────────────────────────── */
function Acceso({ red, recargar }: { red: EstadoRed; recargar: () => void }) {
  const [u, setU] = useState('gs-operador')
  const [c, setC] = useState('')
  const [log, setLog] = useState<(ResultadoAcceso & { probada?: string })[]>([])
  const [objetivo, setObjetivo] = useState('gs-admin')
  const [ocupado, setOcupado] = useState(false)
  const intento = async (e: FormEvent) => {
    e.preventDefault()
    setLog([{ ...(await api.intento(u, c)), probada: c ? '•'.repeat(c.length) : '(vacía)' }, ...log])
    setC(''); recargar()
  }
  const dicc = async () => {
    setOcupado(true)
    try { setLog([...(await api.diccionario(objetivo)).reverse(), ...log]) } finally { setOcupado(false); recargar() }
  }
  const tono = { RECHAZADO: 'text-critico', BLOQUEADA: 'text-aviso', 'ACCESO CONCEDIDO': 'text-ok' }
  return (
    <>
      <Caja titulo="Objetivo · consola GS-GLD (estación virtual)" extra={red.incursion
        ? <span className="flex items-center gap-2 font-mono text-[11px] text-ok">● SESIÓN VIRTUAL: {red.incursion.cuenta}
            <button className="boton px-2 py-0.5 text-[10px]" onClick={async () => { await api.salirIncursion(); recargar() }}>Cerrar</button></span>
        : <span className="font-mono text-[11px] text-apagado">SIN SESIÓN</span>}>
        <table className="tabla">
          <thead><tr><th>Cuenta</th><th>Descripción</th><th>Fallos</th><th>Estado</th></tr></thead>
          <tbody>{red.cuentas.map((x) => (
            <tr key={x.usuario}><td className="font-mono">{x.usuario}</td><td className="text-tenue">{x.descripcion}</td>
              <td className="font-mono">{x.intentos}</td>
              <td>{x.revocada ? <span className="text-critico">revocada</span> : x.bloqueada ? <span className="text-aviso">bloqueada</span> : <span className="text-ok">activa</span>}</td></tr>
          ))}</tbody>
        </table>
      </Caja>
      <div className="grid gap-4 lg:grid-cols-2">
        <Caja titulo="Intento manual">
          <form onSubmit={intento} className="grid gap-2">
            <input className="campo" value={u} onChange={(e) => setU(e.target.value)} placeholder="usuario (prueba también uno inexistente)" />
            <input className="campo" type="password" value={c} onChange={(e) => setC(e.target.value)} placeholder="contraseña" />
            <button className="boton boton-peligro">Intentar acceso</button>
          </form>
        </Caja>
        <Caja titulo="Ataque de diccionario (lista fija de 12)">
          <select className="campo mb-2" value={objetivo} onChange={(e) => setObjetivo(e.target.value)}>
            {red.cuentas.map((x) => <option key={x.usuario}>{x.usuario}</option>)}
          </select>
          <button className="boton boton-peligro w-full" disabled={ocupado} onClick={dicc}>{ocupado ? 'Probando…' : 'Lanzar diccionario'}</button>
          <p className="mt-2 font-mono text-[10.5px] text-apagado">{red.diccionario.join(' · ')}</p>
        </Caja>
      </div>
      <Caja titulo="Registro de intentos">
        <ul className="max-h-60 space-y-1 overflow-y-auto font-mono text-[11.5px]">
          {log.length === 0 && <li className="text-apagado">Aún no hay intentos.</li>}
          {log.map((r, i) => (
            <li key={i} className="flex gap-3 border-b border-borde py-1">
              <span className="text-apagado">{r.ts.slice(11, 19)}</span><span className="w-24">{r.usuario}</span>
              <span className="w-24 truncate text-tenue">{r.probada}</span>
              <span className={tono[r.resultado]}>{r.resultado}</span><span className="truncate text-tenue">{r.motivo}</span>
            </li>
          ))}
        </ul>
      </Caja>
    </>
  )
}

/* ── 2 ─────────────────────────────────────────────────────────────────── */
const CAMPOS: [string, string, string, 'num' | 'enlace'][] = [
  ['eps', 'voltaje', 'Voltaje de batería (V)', 'num'], ['eps', 'soc', 'Carga de batería (%)', 'num'],
  ['termico', 'interna', 'Temperatura interna (°C)', 'num'], ['termico', 'bateria', 'Temperatura de batería (°C)', 'num'],
  ['obc', 'cpu', 'Carga de CPU (%)', 'num'], ['adcs', 'roll', 'Roll (°)', 'num'], ['adcs', 'pitch', 'Pitch (°)', 'num'],
  ['adcs', 'yaw', 'Yaw (°)', 'num'], ['enlace', 'downlink', 'Estado del downlink', 'enlace'], ['enlace', 'uplink', 'Estado del uplink', 'enlace'],
]
function Manipulacion({ m, recargar }: { m: Muestra | null; recargar: () => void }) {
  const [k, setK] = useState(0)
  const [valor, setValor] = useState('5.1')
  const [error, setError] = useState<string | null>(null)
  const [g, c, , tipo] = CAMPOS[k]
  const aplicar = async (e: FormEvent) => {
    e.preventDefault(); setError(null)
    try { await api.manipular(g, c, tipo === 'num' ? Number(valor) : valor); recargar() } catch (er) { setError(msg(er)) }
  }
  return (
    <>
      <Caja titulo="Inyectar un valor falso">
        <form onSubmit={aplicar} className="grid gap-2 sm:grid-cols-[1fr_10rem_auto]">
          <select className="campo" value={k} onChange={(e) => { const i = Number(e.target.value); setK(i); setValor(CAMPOS[i][3] === 'enlace' ? 'ADQUIRIDO' : '') }}>
            {CAMPOS.map(([, , n], i) => <option key={n} value={i}>{n}</option>)}
          </select>
          {tipo === 'enlace'
            ? <select className="campo" value={valor} onChange={(e) => setValor(e.target.value)}>{['ADQUIRIDO', 'SIN ENLACE', 'TX DESACTIVADO', 'NOMINAL'].map((x) => <option key={x}>{x}</option>)}</select>
            : <input className="campo" value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" placeholder="valor" />}
          <button className="boton boton-peligro">Manipular</button>
        </form>
        {error && <div className="mt-2"><Aviso>{error}</Aviso></div>}
      </Caja>
      <Caja titulo="Telemetría original frente a manipulada" extra={<button className="boton px-2 py-1 text-xs" onClick={async () => { await api.limpiarManipulacion(); recargar() }}>Quitar manipulaciones</button>}>
        {!m?.manipulacion?.length ? <p className="text-xs text-apagado">Sin manipulaciones activas: el sandbox publica sus valores reales.</p> : (
          <table className="tabla">
            <thead><tr><th>Campo</th><th>Original (motor)</th><th>Publicado</th></tr></thead>
            <tbody>{m.manipulacion.map((d) => (
              <tr key={d.grupo + d.campo}><td className="font-mono text-xs">{d.grupo}.{d.campo}</td>
                <td className="font-mono text-ok">{typeof d.original === 'number' ? d.original.toFixed(2) : d.original}</td>
                <td className="font-mono text-critico">{typeof d.manipulado === 'number' ? d.manipulado.toFixed(2) : d.manipulado}</td></tr>
            ))}</tbody>
          </table>
        )}
        <p className="mt-2 text-[11px] text-apagado">El motor sigue con los valores reales; solo cambia lo que se publica. Los detectores comprueban la coherencia física de lo publicado.</p>
      </Caja>
    </>
  )
}

/* ── 3 ─────────────────────────────────────────────────────────────────── */
function Exfiltracion({ red, recargar }: { red: EstadoRed; recargar: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const extraer = async (codigo: string) => {
    setError(null)
    try { await api.exfiltrar(codigo); recargar() } catch (e) { setError(msg(e)) }
  }
  return (
    <>
      {!red.incursion && <div className="mb-4"><Aviso>Sin sesión en la estación virtual: consigue acceso en el escenario 1 antes de extraer datos.</Aviso></div>}
      {error && <div className="mb-4"><Aviso>{error}</Aviso></div>}
      <Caja titulo="Conjuntos de prueba en el servidor de la estación (copias del sandbox)">
        <table className="tabla">
          <thead><tr><th>Conjunto</th><th>Clasificación</th><th>Tamaño</th><th /></tr></thead>
          <tbody>{red.conjuntos.map((f) => (
            <tr key={f.codigo}><td><span className="font-mono text-xs">{f.codigo}</span> <span className="text-tenue">{f.titulo}</span></td>
              <td><Clasif c={f.clasificacion} /></td><td className="font-mono text-xs">{(f.bytes / 1024).toFixed(1)} KiB</td>
              <td className="text-right"><button className="boton boton-peligro px-2 py-1 text-xs" onClick={() => extraer(f.codigo)}>Extraer</button></td></tr>
          ))}</tbody>
        </table>
      </Caja>
      <Caja titulo="Transferencias">
        {red.exfiltraciones.length === 0 ? <p className="text-xs text-apagado">Ninguna transferencia.</p> : red.exfiltraciones.map((x) => {
          const p = x.bytes / x.bytes_total
          const seg = (Date.now() - new Date(x.inicio).getTime()) / 1000
          return (
            <div key={x.id} className="mb-3 rounded-md border border-borde p-3 text-xs">
              <div className="mb-1.5 flex flex-wrap items-center gap-3">
                <span className="font-mono font-semibold">{x.codigo}</span><Clasif c={x.clasificacion} />
                <span className={x.estado === 'COMPLETADA' ? 'text-critico' : x.estado === 'BLOQUEADA' ? 'text-ok' : 'text-aviso'}>{x.estado}</span>
                {x.detectada && <span className="rounded border border-critico/50 bg-critico/10 px-1.5 font-mono text-[10px] text-critico">DETECTADA · incidente #{x.incidente_id}</span>}
              </div>
              <div className="h-1.5 overflow-hidden rounded bg-panel-2"><div className="h-full bg-critico transition-all" style={{ width: `${p * 100}%` }} /></div>
              <div className="mt-1.5 font-mono text-[11px] text-tenue">
                {(x.bytes / 1024).toFixed(1)} / {(x.bytes_total / 1024).toFixed(1)} KiB · {(x.tasa_bps / 1000).toFixed(0)} kB/s ·
                {' '}{x.estado === 'EN_CURSO' ? `${seg.toFixed(0)} s` : `${(x.bytes_total / x.tasa_bps).toFixed(1)} s`}
              </div>
            </div>
          )
        })}
        <p className="text-[11px] text-apagado">No se envía ningún byte: el progreso se calcula con una tasa supuesta. El DLP del laboratorio salta por volumen o por clasificación.</p>
      </Caja>
    </>
  )
}

/* ── 4 ─────────────────────────────────────────────────────────────────── */
const EJEMPLOS = ['PING', 'TX_DISABLE', 'DUMP_MEMORY', 'PING; cat /etc/shadow', "' OR 1=1 --", 'LOAD ../../keys', 'SET_KEY 00FF']
function Inyeccion({ red, recargar }: { red: EstadoRed; recargar: () => void }) {
  const [linea, setLinea] = useState('')
  const [hist, setHist] = useState<AnalisisComando[]>([])
  const fin = useRef<HTMLDivElement>(null)
  const enviar = async (l: string) => {
    if (!l.trim()) return
    const r = await api.consola(l)
    setHist((h) => [...h, r]); setLinea(''); recargar()
    setTimeout(() => fin.current?.scrollIntoView({ block: 'nearest' }), 50)
  }
  const tono = { ACEPTADO: 'text-ok', RECHAZADO: 'text-aviso', CONTENIDO: 'text-critico' }
  return (
    <Caja titulo="Consola del satélite (sandbox)" extra={<span className="font-mono text-[11px] text-apagado">{red.incursion ? `sesión: ${red.incursion.cuenta}` : 'sin sesión'}</span>}>
      <div className="h-80 overflow-y-auto rounded-md border border-borde bg-black/60 p-3 font-mono text-[12px] leading-relaxed">
        <p className="text-apagado">STRaND-1 SANDBOX · consola de mando · comandos autorizados: {red.comandos.join(', ')}</p>
        {hist.map((r, i) => (
          <div key={i} className="mt-2">
            <div><span className="text-ok">gs&gt;</span> <span className="text-texto">{r.linea}</span></div>
            <div className={tono[r.decision]}>[{r.decision}] {r.respuesta}</div>
            {r.hallazgos.map((h, j) => <div key={j} className="pl-3 text-tenue">↳ {h.regla}: {h.descripcion} <InsigniaSeveridad s={h.severidad} /></div>)}
          </div>
        ))}
        <div ref={fin} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); enviar(linea) }} className="mt-2 flex gap-2">
        <input className="campo" value={linea} onChange={(e) => setLinea(e.target.value)} placeholder="Escribe un comando…" maxLength={500} spellCheck={false} />
        <button className="boton boton-peligro">Enviar</button>
      </form>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {EJEMPLOS.map((x) => <button key={x} className="boton px-2 py-1 font-mono text-[10.5px]" onClick={() => enviar(x)}>{x}</button>)}
      </div>
      <p className="mt-2 text-[11px] text-apagado">La consola no ejecuta nada en el servidor: analiza la línea con una gramática y reglas, y solo los opcodes autorizados llegan al satélite simulado.</p>
    </Caja>
  )
}

/* ── 5 ─────────────────────────────────────────────────────────────────── */
function Interferencia({ red, m, recargar }: { red: EstadoRed; m: Muestra | null; recargar: () => void }) {
  const [nivel, setNivel] = useState(red.interferencia.nivel_db)
  const [modo, setModo] = useState(red.interferencia.modo)
  const { serie } = useTelemetria('SANDBOX_RED')
  const aplicar = async (n: number) => { setNivel(n); await api.interferir(n, modo); recargar() }
  return (
    <>
      <Caja titulo="Generador de ruido sobre el canal (simulado)">
        <div className="grid items-center gap-3 sm:grid-cols-[1fr_9rem_auto]">
          <label className="text-xs text-tenue">Potencia de ruido añadida: <b className="font-mono text-texto">{nivel} dB</b>
            <input type="range" min={0} max={40} step={1} value={nivel} onChange={(e) => setNivel(Number(e.target.value))} className="mt-1 w-full" /></label>
          <select className="campo" value={modo} onChange={(e) => setModo(e.target.value)}><option value="continuo">continuo</option><option value="pulsado">pulsado</option></select>
          <div className="flex gap-2"><button className="boton boton-peligro" onClick={() => aplicar(nivel)}>Aplicar</button>
            <button className="boton" onClick={() => aplicar(0)}>Apagar</button></div>
        </div>
        <p className="mt-3 font-mono text-[11px] text-tenue">
          {m?.enlace.contacto ? `En contacto con ${m.enlace.estacion}: Eb/N0 ${m.enlace.ebn0_db} dB · BER ${ber(m.enlace.ber)} · pérdida ${m.enlace.perdida_paquetes}%`
            : 'Sin contacto ahora: el efecto se mide durante el próximo paso sobre una estación.'}
        </p>
      </Caja>
      <div className="grid gap-3 lg:grid-cols-2">
        <Grafica titulo="Eb/N0 (SNR)" datos={serie} unidad="dB" series={[{ clave: 'ebn0', nombre: 'Eb/N0', color: '#60a5fa' }]} />
        <Grafica titulo="BER" datos={serie} unidad="" log series={[{ clave: 'ber', nombre: 'BER', color: '#fbbf24' }]} />
        <Grafica titulo="Pérdida de tramas" datos={serie} unidad="%" series={[{ clave: 'perdida', nombre: 'pérdida', color: '#f87171' }]} />
        <Grafica titulo="RSSI" datos={serie} unidad="dBm" series={[{ clave: 'rssi', nombre: 'RSSI', color: '#34d399' }]} />
      </div>
    </>
  )
}

/* ── 6 ─────────────────────────────────────────────────────────────────── */
function Integridad({ red, recargar }: { red: EstadoRed; recargar: () => void }) {
  const [codigo, setCodigo] = useState('SDC-GLD-002')
  const [tipo, setTipo] = useState('reclasificar')
  const [recalc, setRecalc] = useState(true)
  const [res, setRes] = useState<string | null>(null)
  const [v, setV] = useState<Verificacion | null>(null)
  const alterar = async () => { const r = await api.alterar(codigo, tipo, recalc); setRes(`${r.detalle}. Hash de la ficha: ${r.hash_antes.slice(0, 12)}… → ${r.hash_declarado_ahora.slice(0, 12)}…`); setV(null); recargar() }
  const verificar = async () => { setV(await api.verificarCopia(codigo)); recargar() }
  return (
    <Caja titulo="Alterar un archivo científico (copia del sandbox)">
      <div className="grid gap-2 sm:grid-cols-2">
        <select className="campo" value={codigo} onChange={(e) => { setCodigo(e.target.value); setV(null); setRes(null) }}>
          {red.conjuntos.map((f) => <option key={f.codigo} value={f.codigo}>{f.codigo} · {f.titulo}</option>)}
        </select>
        <select className="campo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
          <option value="reclasificar">Reclasificar elementos (vegetación → industrial, bajar NDVI)</option>
          <option value="insertar">Insertar un elemento falso</option>
          <option value="metadatos">Alterar metadatos (órbita, nubosidad)</option>
        </select>
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm text-tenue">
        <input type="checkbox" checked={recalc} onChange={(e) => setRecalc(e.target.checked)} />
        Recalcular el hash en la ficha para ocultar el cambio
      </label>
      <div className="mt-3 flex gap-2"><button className="boton boton-peligro" onClick={alterar}>Alterar</button>
        <button className="boton" onClick={verificar}>Verificar integridad</button></div>
      {res && <p className="mt-3 font-mono text-[11.5px] text-aviso">{res}</p>}
      {v && <ResultadoIntegridad v={v} />}
      <p className="mt-3 text-[11px] text-apagado">La verificación compara con el registro de integridad firmado con HMAC (clave del servidor), no con el hash de la propia ficha. Un monitor también revisa las copias cada 30 s.</p>
    </Caja>
  )
}

/* ── Consecuencias ─────────────────────────────────────────────────────── */
function PanelConsecuencias({ c, m }: { c: Consecuencias | null; m: Muestra | null }) {
  return (
    <div className="grid content-start gap-4">
      {!!m?.anomalias?.length && (
        <div className="panel border-critico/50 p-4">
          <h3 className="etiqueta mb-2 text-critico">Detectores activos</h3>
          <ul className="space-y-1 text-xs">{m.anomalias.map((a) => <li key={a.clave} className="flex gap-2"><InsigniaSeveridad s={a.severidad as never} /><span>{a.titulo}</span></li>)}</ul>
        </div>
      )}
      <div className="panel p-4">
        <h3 className="etiqueta mb-2">Incidentes abiertos por tus acciones</h3>
        {!c?.incidentes.length ? <p className="text-xs text-apagado">Todavía nadie te ha detectado.</p> : (
          <ul className="space-y-1.5 text-xs">{c.incidentes.map((i) => (
            <li key={i.id} className="rounded-md border border-borde p-2">
              <div className="flex items-center gap-2"><InsigniaSeveridad s={i.severidad} /><span className="font-mono text-apagado">#{i.id} · {i.escenario}</span>
                <span className="ml-auto font-mono text-[10px] text-aviso">{i.estado}</span></div>
              <div className="mt-1">{i.titulo}</div>
            </li>
          ))}</ul>
        )}
      </div>
      <div className="panel p-4">
        <h3 className="etiqueta mb-2">Registro de seguridad del sandbox</h3>
        <ul className="max-h-[28rem] space-y-1 overflow-y-auto text-[11.5px]">
          {c?.eventos.map((e) => (
            <li key={e.id} className="border-b border-borde py-1">
              <div className="flex items-center gap-2"><span className="font-mono text-apagado">{fecha(e.ts).slice(-8)}</span><InsigniaSeveridad s={e.severidad} />
                <span className="font-mono text-[10.5px] text-tenue">{e.categoria}</span></div>
              <div className="mt-0.5">{e.descripcion}</div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

export function Ataque() {
  const { yo } = useSesion()
  const { actual: m, conexion } = useTelemetria('SANDBOX_RED')
  const [esc, setEsc] = useState<Esc>(1)
  const [red, setRed] = useState<EstadoRed | null>(null)
  const [cons, setCons] = useState<Consecuencias | null>(null)
  const [error, setError] = useState<string | null>(null)
  const recargar = useCallback(() => {
    api.red().then(setRed).catch((e) => setError(msg(e)))
    api.consecuencias().then(setCons).catch(() => {})
  }, [])
  useEffect(() => { recargar(); const id = window.setInterval(recargar, 2000); return () => window.clearInterval(id) }, [recargar])

  const restablecer = async () => {
    if (!window.confirm('¿Restablecer el sandbox? Se rehacen las copias de datos, se reinicia el satélite del sandbox y se quitan manipulaciones e interferencias.')) return
    await api.restablecerSandbox(); recargar()
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="etiqueta mb-1.5 text-critico">RED · Cybersecurity Lab</p>
          <h1 className="text-2xl font-bold tracking-tight">Simulador de ciberataques</h1>
          <p className="mt-1.5 max-w-3xl text-sm text-tenue">Seis escenarios sobre una copia aislada: satélite, datos y estación terrena virtuales. Elige uno, actúa y observa a la derecha qué detecta el sistema.</p>
        </div>
        {yo?.usuario.rol === 'ADMINISTRATOR' && <button className="boton" onClick={restablecer}>↺ Restablecer sandbox</button>}
      </div>
      <div className="mb-4 flex gap-3 rounded-md border border-critico/40 bg-critico/5 p-3 text-xs leading-relaxed text-critico">
        <span aria-hidden>⚠</span>
        <span><b>Entorno aislado (SANDBOX_RED).</b> Nada de lo que hagas aquí sale del laboratorio ni toca el satélite de operaciones
          ni los datos originales. Ninguna técnica de este módulo funciona contra sistemas reales.</span>
      </div>
      <BarraEstado m={m} conexion={conexion} />
      {m && (
        <div className="mb-4 grid grid-cols-3 gap-2 md:grid-cols-6">
          <Indicador etiqueta="Battery" valor={Math.round(m.eps.soc)} unidad="%" tono={m.manipulacion?.some((d) => d.grupo === 'eps') ? 'critico' : 'ok'} detalle={`${Number(m.eps.voltaje).toFixed(2)} V`} />
          <Indicador etiqueta="Temperature" valor={Number(m.termico.interna)} texto={Number(m.termico.interna).toFixed(1)} unidad="°C" min={-20} max={60} tono={m.manipulacion?.some((d) => d.grupo === 'termico') ? 'critico' : 'ok'} />
          <Indicador etiqueta="Eb/N0" valor={m.enlace.ebn0_db} texto={m.enlace.ebn0_db?.toFixed(1)} unidad="dB" min={-5} max={30} tono={(m.interferencia?.nivel_db ?? 0) > 0 ? 'aviso' : 'com'} />
          <Indicador etiqueta="BER" valor={m.enlace.ber === null ? null : Math.min(12, -Math.log10(Math.max(m.enlace.ber, 1e-12)))} max={12} texto={ber(m.enlace.ber)} tono={(m.enlace.ber ?? 0) > 1e-4 ? 'critico' : 'ok'} />
          <Indicador etiqueta="Packet loss" valor={m.enlace.perdida_paquetes} texto={m.enlace.perdida_paquetes?.toFixed(1)} unidad="%" tono={(m.enlace.perdida_paquetes ?? 0) > 20 ? 'critico' : 'ok'} />
          <Indicador etiqueta="Downlink" valor={m.enlace.downlink === 'ADQUIRIDO' ? 100 : 0} texto={m.enlace.downlink === 'ADQUIRIDO' ? 'ACQ' : 'LOS'} tono={m.manipulacion?.some((d) => d.grupo === 'enlace') ? 'critico' : 'com'} detalle={m.enlace.downlink} />
        </div>
      )}
      {error && <Aviso>{error}</Aviso>}
      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <div>
          <div role="tablist" className="mb-4 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {ESCENARIOS.map(([n, t, d]) => (
              <button key={n} role="tab" aria-selected={esc === n} onClick={() => setEsc(n)} title={d}
                      className={`rounded-md border px-3 py-2 text-left transition-colors ${esc === n ? 'border-critico/60 bg-critico/10' : 'border-borde hover:border-borde-fuerte'}`}>
                <span className="font-mono text-[10px] text-critico">ESCENARIO {n}</span>
                <span className="block text-sm font-semibold">{t}</span>
              </button>
            ))}
          </div>
          <p className="mb-3 text-sm text-tenue">{ESCENARIOS[esc - 1][2]}.</p>
          {red && esc === 1 && <Acceso red={red} recargar={recargar} />}
          {esc === 2 && <Manipulacion m={m} recargar={recargar} />}
          {red && esc === 3 && <Exfiltracion red={red} recargar={recargar} />}
          {red && esc === 4 && <Inyeccion red={red} recargar={recargar} />}
          {red && esc === 5 && <Interferencia red={red} m={m} recargar={recargar} />}
          {red && esc === 6 && <Integridad red={red} recargar={recargar} />}
        </div>
        <PanelConsecuencias c={cons} m={m} />
      </div>
    </>
  )
}
