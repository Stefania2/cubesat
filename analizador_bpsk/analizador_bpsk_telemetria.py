"""Fuente de bits de telemetría real de STRaND-1.

Emite, en bucle, los 18 776 bits (uno por byte, valor 0/1) de las 100 tramas
reales de ``frames_STRAND1.csv`` (SatNOGS), en el mismo orden que la cadena
``cadena_strand1_awgn``: tramas concatenadas, MSB primero.

Estos bits **no** son una transmisión real de STRaND-1: son el contenido de
tramas reales que entra a la cadena de modulación BPSK *simulada*.

Los bits se cargan en ``start()`` (al arrancar el flujograma) y no en
``__init__``, porque GNU Radio Companion instancia el bloque al abrir el
``.grc`` para conocer sus puertos, y ahí no hay ruta al repositorio.
"""

import numpy as np
from gnuradio import gr


class blk(gr.sync_block):
    """Fuente de telemetría STRaND-1 (bits de frames_STRAND1.csv, en bucle)."""

    def __init__(self, repetir=True):
        gr.sync_block.__init__(self, name="Telemetria STRaND-1 (bits)",
                               in_sig=None, out_sig=[np.uint8])
        self.repetir = bool(repetir)
        self._bits = None
        self._pos = 0

    def start(self):
        import parametros_analizador as cfg   # junto al flujograma generado
        self._bits = np.asarray(cfg.cargar_bits_telemetria(), dtype=np.uint8)
        self._pos = 0
        return True

    def work(self, input_items, output_items):
        out = output_items[0]
        n_bits = self._bits.size
        if not self.repetir:
            if self._pos >= n_bits:
                return -1                      # WORK_DONE
            n = min(len(out), n_bits - self._pos)
            out[:n] = self._bits[self._pos:self._pos + n]
            self._pos += n
            return n
        idx = (self._pos + np.arange(len(out))) % n_bits
        out[:] = self._bits[idx]
        self._pos = (self._pos + len(out)) % n_bits
        return len(out)
