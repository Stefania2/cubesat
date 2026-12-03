/**
 * Controles de los ajustes gestuales: sensibilidad, suavizado, ejes de
 * rotación y funciones activables. Componente controlado: el panel guarda el
 * estado, lo copia al puente y lo persiste.
 */

import { AJUSTES_POR_OMISION, SENSIBILIDAD_MAX, SENSIBILIDAD_MIN } from '../../../lib/gestos/ajustes'
import type { AjustesGestuales } from '../../../lib/gestos/ajustes'

type Booleanos = { [K in keyof AjustesGestuales]: AjustesGestuales[K] extends boolean ? K : never }[keyof AjustesGestuales]

interface Props {
  ajustes: AjustesGestuales
  onCambio: (a: AjustesGestuales) => void
}

export function ControlesAjustes({ ajustes, onCambio }: Props) {
  const fijar = <K extends keyof AjustesGestuales>(k: K, v: AjustesGestuales[K]) => onCambio({ ...ajustes, [k]: v })
  const casilla = (k: Booleanos, texto: string, desactivada = false) => (
    <label className={`gd-casilla${desactivada ? ' gd-casilla-off' : ''}`}>
      <input type="checkbox" checked={ajustes[k]} disabled={desactivada}
             onChange={(e) => fijar(k, e.target.checked)} />
      {texto}
    </label>
  )
  return (
    <div className="gd-ajustes">
      <label className="gd-deslizador">
        <span>Sensibilidad <b className="gd-mono">×{ajustes.sensibilidad.toFixed(2)}</b></span>
        <input type="range" min={SENSIBILIDAD_MIN} max={SENSIBILIDAD_MAX} step={0.05} value={ajustes.sensibilidad}
               onChange={(e) => fijar('sensibilidad', Number(e.target.value))}
               aria-describedby="gd-ayuda-sens" />
        <small id="gd-ayuda-sens">Cuánto giran y acercan los gestos por cada movimiento de la mano.</small>
      </label>
      <label className="gd-deslizador">
        <span>Suavizado <b className="gd-mono">{Math.round(ajustes.suavizado * 100)} %</b></span>
        <input type="range" min={0} max={1} step={0.05} value={ajustes.suavizado}
               onChange={(e) => fijar('suavizado', Number(e.target.value))}
               aria-describedby="gd-ayuda-suav" />
        <small id="gd-ayuda-suav">Más suavizado quita temblor pero responde con algo más de retardo.</small>
      </label>
      <fieldset className="gd-casillas">
        <legend>Funciones</legend>
        {casilla('rotar', 'Rotar con la mano abierta')}
        <div className="gd-casillas-sub">
          {casilla('ejeHorizontal', 'Eje vertical (mano a los lados)', !ajustes.rotar)}
          {casilla('ejeVertical', 'Eje horizontal (mano arriba y abajo)', !ajustes.rotar)}
        </div>
        {casilla('mover', 'Mover piezas con la pinza')}
        {casilla('zoom', 'Zoom con dos manos')}
        {casilla('reinicioConPuno', 'Restablecer con el puño')}
        {casilla('vistaConPunos', 'Vista explotada con dos puños')}
      </fieldset>
      <div className="gd-grupo">
        <button type="button" className="gd-btn" onClick={() => onCambio({ ...AJUSTES_POR_OMISION })}>
          Valores por omisión
        </button>
      </div>
    </div>
  )
}
