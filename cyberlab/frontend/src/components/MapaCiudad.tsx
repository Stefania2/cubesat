/** Mapa interactivo (Leaflet) de la misión sintética CITY MAPPING sobre Guildford.
 *  Fondo cartográfico oscuro de CARTO/OpenStreetMap; las capas son GeoJSON del laboratorio. */
import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

export interface CapaMapa { codigo: string; capa: string; datos: GeoJSON.FeatureCollection }

const NDVI = (v: number) => (v < 0 ? '#1e3a8a' : v < 0.2 ? '#78350f' : v < 0.4 ? '#a16207' : v < 0.6 ? '#65a30d' : '#15803d')

function estilo(capa: string): L.GeoJSONOptions {
  if (capa === 'cobertura') return { style: (f) => ({ color: f?.properties.color, weight: 0, fillColor: f?.properties.color, fillOpacity: 0.42 }),
    onEachFeature: (f, l) => l.bindTooltip(`${f.properties.celda} · ${f.properties.clase}`, { sticky: true }) }
  if (capa === 'vegetacion') return { style: (f) => ({ weight: 0, fillColor: NDVI(f?.properties.ndvi), fillOpacity: 0.5 }),
    onEachFeature: (f, l) => l.bindTooltip(`NDVI ${f.properties.ndvi}`, { sticky: true }) }
  if (capa === 'huella') return {
    style: () => ({ color: '#fbbf24', weight: 2, dashArray: '6 4', fillOpacity: 0 }),
    pointToLayer: (_f, ll) => L.circleMarker(ll, { radius: 5, color: '#fbbf24', weight: 2, fillColor: '#0b1220', fillOpacity: 1 }),
    onEachFeature: (f, l) => f.properties.id && l.bindTooltip(`${f.properties.id} · error ${f.properties.error_m} m`),
  }
  if (capa === 'instalaciones') return {
    pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 8, color: f.properties.criticidad === 'ALTA' ? '#f87171' : '#fb923c',
      weight: 2, fillColor: '#0b1220', fillOpacity: 0.9 }),
    onEachFeature: (f, l) => l.bindTooltip(`${f.properties.nombre}<br>${f.properties.tipo} · criticidad ${f.properties.criticidad}`),
  }
  return { style: () => ({ color: '#a78bfa', weight: 2, fillColor: '#a78bfa', fillOpacity: 0.08 }),
    onEachFeature: (f, l) => l.bindTooltip(`Escena L0 · bandas ${f.properties.bandas?.join(', ')}`) }
}

export function MapaCiudad({ capas, bbox }: { capas: CapaMapa[]; bbox: [number, number, number, number] }) {
  const div = useRef<HTMLDivElement>(null)
  const mapa = useRef<L.Map | null>(null)
  const grupo = useRef<L.LayerGroup | null>(null)

  useEffect(() => {
    if (!div.current || mapa.current) return
    const m = L.map(div.current, { zoomControl: true, attributionControl: true })
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      maxZoom: 18, subdomains: 'abcd',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a> · capas sintéticas del laboratorio',
    }).addTo(m)
    m.fitBounds([[bbox[1], bbox[0]], [bbox[3], bbox[2]]])
    grupo.current = L.layerGroup().addTo(m)
    mapa.current = m
    return () => { m.remove(); mapa.current = null }
  }, [bbox])

  useEffect(() => {
    const g = grupo.current
    if (!g) return
    g.clearLayers()
    // Orden de pintado: polígonos grandes abajo, puntos arriba.
    const orden = ['cobertura', 'vegetacion', 'escena', 'huella', 'instalaciones']
    ;[...capas].sort((a, b) => orden.indexOf(a.capa) - orden.indexOf(b.capa))
      .forEach((c) => L.geoJSON(c.datos, estilo(c.capa)).addTo(g))
  }, [capas])

  return <div ref={div} className="h-[30rem] w-full overflow-hidden rounded-md" role="region" aria-label="Mapa de Guildford con capas sintéticas" />
}
