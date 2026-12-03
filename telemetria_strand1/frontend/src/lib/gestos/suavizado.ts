/**
 * Filtro One Euro (Casiez, Roussel y Vogel, «1€ Filter», CHI 2012).
 *
 * Es un paso bajo de primer orden cuya frecuencia de corte crece con la
 * velocidad de la señal: en reposo corta mucho (quita el temblor de los
 * puntos), y al moverse deprisa casi no filtra (no añade retardo). Es el filtro
 * habitual en seguimiento de manos y punteros.
 *
 *   corte = minCorte + beta · |velocidad suavizada|
 *
 * - `minCorte` (Hz): menor = más suave en reposo, pero más lento.
 * - `beta`: mayor = menos retardo en movimientos rápidos.
 * - `corteDerivada` (Hz): suavizado de la estimación de velocidad.
 *
 * La versión vectorial usa la norma de la velocidad para que todas las
 * componentes compartan el mismo corte (un punto 2D no se «deforma»).
 *
 * Unidades por omisión: posiciones normalizadas (≈ 0…1) y tiempo en ms.
 */

export interface ParametrosUnEuro {
  minCorte: number
  beta: number
  corteDerivada: number
}

/**
 * Elegidos con un barrido (pruebas/gestos.test.ts reproduce el criterio): con
 * temblor de ±0,01 a 24 Hz lo reducen 3,3× en reposo, y en un movimiento de
 * 0,8 anchos de imagen por segundo el retardo es de unos 32 ms. Con minCorte
 * 1,2 / beta 4 el retardo bajaba a 25 ms pero el temblor solo se reducía 2,7×.
 */
export const UN_EURO_POR_OMISION: ParametrosUnEuro = { minCorte: 0.8, beta: 3, corteDerivada: 1 }

function alfa(corteHz: number, dtS: number): number {
  const tau = 1 / (2 * Math.PI * corteHz)
  return 1 / (1 + tau / dtS)
}

export class FiltroUnEuro {
  private previo: number[] | null = null
  private derivada: number[] | null = null
  private tPrevio = 0
  parametros: ParametrosUnEuro

  // Sin «parameter properties» (constructor(public …)): así el módulo también
  // corre en Node con eliminación de tipos, que es como se prueba.
  constructor(parametros: ParametrosUnEuro = UN_EURO_POR_OMISION) {
    this.parametros = parametros
  }

  reiniciar() {
    this.previo = null
    this.derivada = null
  }

  /** Filtra un vector (cualquier dimensión) tomado en el instante `tMs`. */
  filtrar(x: readonly number[], tMs: number): number[] {
    if (!this.previo || !this.derivada || this.previo.length !== x.length) {
      this.previo = [...x]
      this.derivada = x.map(() => 0)
      this.tPrevio = tMs
      return [...x]
    }
    const dt = Math.max((tMs - this.tPrevio) / 1000, 1e-3)
    this.tPrevio = tMs
    const { minCorte, beta, corteDerivada } = this.parametros

    const aD = alfa(corteDerivada, dt)
    const previo = this.previo
    const dx = x.map((v, i) => (v - previo[i]) / dt)
    this.derivada = this.derivada.map((d, i) => d + aD * (dx[i] - d))
    const velocidad = Math.hypot(...this.derivada)

    const a = alfa(minCorte + beta * velocidad, dt)
    this.previo = previo.map((p, i) => p + a * (x[i] - p))
    return [...this.previo]
  }

  /** Atajo para escalares. */
  filtrar1(x: number, tMs: number): number {
    return this.filtrar([x], tMs)[0]
  }
}
