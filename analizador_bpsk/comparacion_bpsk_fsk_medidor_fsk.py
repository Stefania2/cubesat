"""Medidor de BER con alineación automática de las dos secuencias.

Entrada 0: bits transmitidos (referencia, 0/1 por byte).
Entrada 1: bits decididos por el receptor (0/1 por byte).

GNU Radio entrega la misma cantidad de ítems de ambas entradas, así que el bit
recibido n corresponde al transmitido n − D, donde D es el retardo estructural
de la cadena (filtros + sincronizador). El medidor:

1. **Adquiere** D: sobre una ventana de ``ventana_adq`` bits prueba todos los
   retardos 0…``retardo_max`` y elige el de menos discrepancias; solo lo acepta
   si su tasa de discrepancia es < ``umbral_perdida``.
2. **Mide**: compara bit a bit ``rx[n]`` con ``tx[n − D]`` en bloques de
   ``bloque`` bits. Un bloque completo y sano queda *pendiente* y solo se suma
   a la cuenta cuando el siguiente también sale sano.
3. **Detecta pérdida de sincronismo**: si un bloque supera ``umbral_perdida``
   (p. ej. un deslizamiento de símbolo del lazo de temporización desplaza D),
   se descartan ese bloque y el pendiente — un deslizamiento cerca del final
   de un bloque deja en él menos errores que el umbral —, se cuenta la pérdida
   y se vuelve a adquirir.

Al cambiar Eb/N0 (atributo ``ebn0_db``) se descartan ``descarte`` bits — los que
seguían en la tubería con el ruido anterior y el transitorio del lazo — y la
cuenta continúa en la entrada de resultados de ese Eb/N0.

BER = errores / bits comparados. Nada se fija a mano: con 0 errores se informa
0 y el panel lo dibuja como cota superior.
"""

import threading

import numpy as np
from gnuradio import gr

ADQUIRIENDO, MIDIENDO = "adquiriendo", "midiendo"


def mejor_retardo(rx, ref_ext, retardo_max):
    """Retardo d ∈ [0, retardo_max] que minimiza discrepancias entre
    ``rx[k]`` y ``ref_ext[retardo_max + k − d]``. Devuelve (d, errores)."""
    n = rx.size
    errores = np.array([
        np.count_nonzero(rx != ref_ext[retardo_max - d: retardo_max - d + n])
        for d in range(retardo_max + 1)
    ])
    d = int(np.argmin(errores))
    return d, int(errores[d])


class blk(gr.sync_block):
    """Medidor de BER: compara bits TX y RX alineados."""

    def __init__(self, ebn0_db=10.0, retardo_max=256, ventana_adq=4096,
                 bloque=2048, descarte=131072, umbral_perdida=0.3):
        gr.sync_block.__init__(self, name="Medidor BER alineado",
                               in_sig=[np.uint8, np.uint8], out_sig=None)
        self.retardo_max = int(retardo_max)
        self.ventana_adq = int(ventana_adq)
        self.bloque = int(bloque)
        self.descarte = int(descarte)
        self.umbral_perdida = float(umbral_perdida)
        self._cerrojo = threading.Lock()
        self._hist = np.zeros(self.retardo_max, dtype=np.uint8)  # últimos bits TX
        self.resultados = {}          # Eb/N0 (dB, redondeado) -> [errores, bits]
        self.perdidas_sincronismo = 0
        self._ebn0_db = float(ebn0_db)
        self._iniciar_adquisicion(self._hist)
        self._descartar = self.descarte

    # ── control (hilo de la interfaz) ──────────────────────────────────────
    # GRC genera el callback «self.medidor_ber.ebn0_db = ebn0_db» al mover el
    # deslizador; la propiedad hace que esa asignación reinicie la medida.
    @property
    def ebn0_db(self):
        return self._ebn0_db

    @ebn0_db.setter
    def ebn0_db(self, valor):
        with self._cerrojo:
            if float(valor) == self._ebn0_db:
                return
            self._ebn0_db = float(valor)
            self._descartar = self.descarte
            self._blq_err = self._blq_bits = 0
            self._pendiente = None

    def set_ebn0_db(self, valor):
        self.ebn0_db = valor

    def reiniciar(self):
        """Borra todos los resultados acumulados (no el alineamiento)."""
        with self._cerrojo:
            self.resultados = {}
            self.perdidas_sincronismo = 0
            self._descartar = self.descarte
            self._blq_err = self._blq_bits = 0
            self._pendiente = None

    def instantanea(self):
        with self._cerrojo:
            clave = round(self._ebn0_db, 2)
            err, bits = self.resultados.get(clave, (0, 0))
            return {
                "ebn0_db": self._ebn0_db,
                "errores": err,
                "bits": bits,
                "ber": err / bits if bits else None,
                "estado": self._estado,
                "retardo": self._retardo,
                "perdidas_sincronismo": self.perdidas_sincronismo,
                "descartando": self._descartar,
                "resultados": {k: tuple(v) for k, v in sorted(self.resultados.items())},
            }

    # ── procesamiento (hilo del planificador) ──────────────────────────────
    def _iniciar_adquisicion(self, historia):
        """``historia``: los ``retardo_max`` bits TX anteriores a la ventana."""
        self._estado = ADQUIRIENDO
        self._retardo = None
        self._adq_rx = []
        self._adq_ref = [np.array(historia, dtype=np.uint8)]
        self._adq_n = 0
        self._blq_err = self._blq_bits = 0
        self._pendiente = None          # último bloque sano, aún sin sumar

    def _acumular(self, errores):
        """Suma un vector booleano de errores bloque a bloque. Devuelve cuántos
        consumió y si hubo pérdida de sincronismo."""
        pos = 0
        while pos < errores.size:
            toma = min(self.bloque - self._blq_bits, errores.size - pos)
            self._blq_err += int(np.count_nonzero(errores[pos:pos + toma]))
            self._blq_bits += toma
            pos += toma
            if self._blq_bits == self.bloque:
                if self._blq_err > self.umbral_perdida * self.bloque:
                    self.perdidas_sincronismo += 1
                    return pos, True    # el resto del trozo pasa a la adquisición
                if self._pendiente is not None:
                    acum = self.resultados.setdefault(round(self._ebn0_db, 2), [0, 0])
                    acum[0] += self._pendiente[0]
                    acum[1] += self._pendiente[1]
                self._pendiente = (self._blq_err, self._blq_bits)
                self._blq_err = self._blq_bits = 0
        return pos, False

    def work(self, input_items, output_items):
        ref = input_items[0] & 1
        rx = input_items[1] & 1
        n = len(rx)
        with self._cerrojo:
            ext = np.concatenate((self._hist, ref))      # ext[R + k] = ref[k]
            R = self.retardo_max
            k = 0
            while k < n:
                if self._estado == ADQUIRIENDO:
                    toma = min(self.ventana_adq - self._adq_n, n - k)
                    self._adq_rx.append(rx[k:k + toma].copy())
                    self._adq_ref.append(ref[k:k + toma].copy())
                    self._adq_n += toma
                    k += toma
                    if self._adq_n == self.ventana_adq:
                        a_rx = np.concatenate(self._adq_rx)
                        a_ref = np.concatenate(self._adq_ref)
                        d, err = mejor_retardo(a_rx, a_ref, R)
                        if err < self.umbral_perdida * a_rx.size:
                            self._estado, self._retardo = MIDIENDO, d
                            self._blq_err = self._blq_bits = 0
                        else:
                            # ventana sin correlación: empezar otra con historia fresca
                            hist = a_ref[-R:]
                            self._adq_rx, self._adq_ref, self._adq_n = [], [hist], 0
                else:
                    d = self._retardo
                    alineado = ext[R + k - d: R + n - d]
                    errores = rx[k:] != alineado
                    if self._descartar > 0:
                        salto = min(self._descartar, errores.size)
                        self._descartar -= salto
                        k += salto
                        continue
                    usados, perdida = self._acumular(errores)
                    k += usados
                    if perdida:
                        self._iniciar_adquisicion(ext[k:R + k])
            self._hist = ext[-R:].copy()
        return n
