/** Mapa orbital (equirectangular): continentes, traza terrestre, huella de
 *  visibilidad de cada estación virtual y posición del satélite. */
import { useMemo } from 'react'
import tierra from '../data/tierra_110m.json'
import type { Estacion } from '../lib/telemetria'

const W = 720, H = 360
const x = (lon: number) => ((lon + 180) / 360) * W
const y = (lat: number) => ((90 - lat) / 180) * H

/** Divide una polilínea donde cruza el antimeridiano. */
function tramos(pts: [number, number][]) {
  const out: [number, number][][] = []
  let cur: [number, number][] = []
  pts.forEach((p, i) => {
    if (i && Math.abs(p[1] - pts[i - 1][1]) > 180) { out.push(cur); cur = [] }
    cur.push(p)
  })
  if (cur.length) out.push(cur)
  return out
}

/** Círculo de visibilidad: ángulo central terrestre para 5° de elevación a 775 km,
 *  90° − 5° − asin(Rₜ·cos 5° / (Rₜ + h)) ≈ 22,3°. */
function huella(lat: number, lon: number, radioDeg = 22.3): [number, number][] {
  const r = (d: number) => (d * Math.PI) / 180, g = (rad: number) => (rad * 180) / Math.PI
  const la1 = r(lat), lo1 = r(lon), d = r(radioDeg)
  const pts: [number, number][] = []
  for (let k = 0; k <= 72; k++) {
    const b = r(k * 5)
    const la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(b))
    const lo2 = lo1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la1), Math.cos(d) - Math.sin(la1) * Math.sin(la2))
    pts.push([g(la2), ((g(lo2) + 540) % 360) - 180])
  }
  return pts
}

const linea = (seg: [number, number][]) => seg.map(([la, lo], i) => `${i ? 'L' : 'M'}${x(lo).toFixed(1)},${y(la).toFixed(1)}`).join('')

export function MapaOrbital({ lat, lon, traza, estaciones, eclipse }: {
  lat: number; lon: number; traza: [number, number][]; estaciones: Estacion[]; eclipse: boolean
}) {
  const continentes = useMemo(
    () => (tierra as unknown as { anillos: [number, number][][] }).anillos
      .map((a) => a.map(([lo, la], i) => `${i ? 'L' : 'M'}${x(lo).toFixed(1)},${y(la).toFixed(1)}`).join('') + 'Z').join(''),
    [],
  )
  const huellas = useMemo(() => estaciones.map((s) => ({ id: s.id, segs: tramos(huella(s.lat, s.lon)) })),
    // Las estaciones no se mueven: basta con sus ids.
    [estaciones.map((s) => s.id).join()])
  const mitad = Math.floor(traza.length / 2)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-md bg-[#04101f]" role="img"
         aria-label={`Mapa orbital: satélite en ${lat.toFixed(1)}°, ${lon.toFixed(1)}°`}>
      {[-60, -30, 0, 30, 60].map((la) => <line key={la} x1={0} x2={W} y1={y(la)} y2={y(la)} stroke="rgb(96 165 250 / 0.08)" />)}
      {[-120, -60, 0, 60, 120].map((lo) => <line key={lo} y1={0} y2={H} x1={x(lo)} x2={x(lo)} stroke="rgb(96 165 250 / 0.08)" />)}
      <path d={continentes} fill="#13243d" stroke="#1f3b63" strokeWidth="0.6" />
      {huellas.map((h) => {
        const visible = estaciones.find((s) => s.id === h.id)?.visible
        return h.segs.map((s, i) => (
          <path key={h.id + i} d={linea(s)} fill="none" strokeWidth="1"
                stroke={visible ? 'rgb(52 211 153 / 0.8)' : 'rgb(96 165 250 / 0.25)'} strokeDasharray={visible ? undefined : '3 3'} />
        ))
      })}
      {/* Traza: pasada (tenue) y futura (sólida) */}
      {tramos(traza.slice(0, mitad + 1)).map((s, i) => <path key={'p' + i} d={linea(s)} fill="none" stroke="rgb(251 191 36 / 0.35)" strokeWidth="1.2" />)}
      {tramos(traza.slice(mitad)).map((s, i) => <path key={'f' + i} d={linea(s)} fill="none" stroke="#fbbf24" strokeWidth="1.4" strokeDasharray="5 4" />)}
      {estaciones.map((s) => (
        <g key={s.id} transform={`translate(${x(s.lon)} ${y(s.lat)})`}>
          <rect x={-3.5} y={-3.5} width={7} height={7} fill={s.visible ? '#34d399' : '#60a5fa'} transform="rotate(45)" />
          <text x={7} y={-6} fill="#cbd5e1" fontSize="10" fontFamily="JetBrains Mono, monospace">{s.id}</text>
        </g>
      ))}
      <g transform={`translate(${x(lon)} ${y(lat)})`}>
        <circle r={11} fill="none" stroke={eclipse ? '#94a3b8' : '#fbbf24'} strokeOpacity={0.5}>
          <animate attributeName="r" values="6;14;6" dur="2s" repeatCount="indefinite" />
        </circle>
        <circle r={4.5} fill={eclipse ? '#94a3b8' : '#fbbf24'} stroke="#04101f" strokeWidth="1.5" />
      </g>
    </svg>
  )
}
