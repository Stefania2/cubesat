/**
 * Ayuda contextual: qué hace cada gesto, su alternativa con ratón y consejos
 * de uso. Los gestos desactivados en los ajustes aparecen atenuados.
 */

import type { AjustesGestuales } from '../../../lib/gestos/ajustes'
import { DOS_PUNOS_MS, PUNO_REINICIO_MS } from '../../../lib/gestos/ajustes'

const s = (ms: number) => `${(ms / 1000).toLocaleString('es', { maximumFractionDigits: 1 })} s`

export function AyudaGestos({ ajustes }: { ajustes: AjustesGestuales }) {
  const filas: { icono: string; gesto: string; efecto: string; raton: string; activo: boolean }[] = [
    {
      icono: '✋', gesto: 'Mano abierta',
      efecto: 'Mover la palma gira el satélite. Al cerrar o bajar la mano, el giro se queda.',
      raton: 'Arrastrar con el botón izquierdo', activo: ajustes.rotar,
    },
    {
      icono: '🤏', gesto: 'Pinza (pulgar e índice)',
      efecto: 'Selecciona la pieza bajo el cursor. Mantén la pinza y mueve la mano para desplazarla; abre los dedos para soltarla.',
      raton: 'Clic sobre la pieza o en la lista', activo: true,
    },
    {
      icono: '✋✋', gesto: 'Dos manos abiertas',
      efecto: 'Separarlas acerca la cámara; juntarlas la aleja.',
      raton: 'Rueda del ratón', activo: ajustes.zoom,
    },
    {
      icono: '✊', gesto: `Puño (${s(PUNO_REINICIO_MS)})`,
      efecto: 'Devuelve piezas, rotación y cámara a su estado inicial.',
      raton: 'Botón «Restablecer»', activo: ajustes.reinicioConPuno,
    },
    {
      icono: '✊✊', gesto: `Dos puños (${s(DOS_PUNOS_MS)})`,
      efecto: 'Alterna la vista explotada y la vista anterior. Abre las manos para repetirlo.',
      raton: 'Botón «Explotada»', activo: ajustes.vistaConPunos,
    },
  ]
  return (
    <div className="gd-ayuda">
      <table>
        <thead>
          <tr><th scope="col">Gesto</th><th scope="col">Efecto</th><th scope="col">Con ratón</th></tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.gesto} className={f.activo ? undefined : 'gd-ayuda-inactivo'}>
              <td><span className="gd-ayuda-icono" aria-hidden="true">{f.icono}</span> {f.gesto}{!f.activo && ' (desactivado)'}</td>
              <td>{f.efecto}</td>
              <td>{f.raton}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="gd-tarjeta-pie">
        Consejos: luz de frente (no a contraluz), la mano a unos 40–70 cm con la palma hacia la
        cámara, y movimientos pausados. El cursor sobre el modelo marca dónde apunta tu pinza.
      </p>
    </div>
  )
}
