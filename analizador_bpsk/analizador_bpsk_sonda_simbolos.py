"""Sonda de símbolos: estadísticas de la constelación tras el filtro adaptado.

Recibe las mismas muestras que el *QT GUI Constellation Sink* — una por
símbolo, a la salida del *Symbol Sync* (filtro adaptado RRC + recuperación del
instante de símbolo) — y guarda las últimas ``n_simbolos`` para medir, sin
suponer nada sobre el canal:

* media de cada agrupación (I < 0 y I ≥ 0): deben caer en −1 y +1;
* dispersión: desviación típica de I dentro de cada grupo y de Q;
* Eb/N0 estimada desde la propia constelación: en BPSK la componente Q solo
  contiene ruido, de varianza N0/2, y la amplitud A es la media de |I|, así que
  Eb/N0 ≈ A² / (2·var(Q)).
"""

import threading

import numpy as np
from gnuradio import gr


def estadisticas_constelacion(s):
    s = np.asarray(s, dtype=np.complex128)
    if s.size < 16:
        return None
    i, q = s.real, s.imag
    neg, pos = i < 0, i >= 0
    amplitud = float(np.mean(np.abs(i)))
    var_q = float(np.var(q))
    return {
        "n": int(s.size),
        "media_neg": float(np.mean(i[neg])) if neg.any() else None,
        "media_pos": float(np.mean(i[pos])) if pos.any() else None,
        "sigma_i_neg": float(np.std(i[neg])) if neg.sum() > 1 else None,
        "sigma_i_pos": float(np.std(i[pos])) if pos.sum() > 1 else None,
        "sigma_q": float(np.sqrt(var_q)),
        "amplitud": amplitud,
        "ebn0_estimada_db": float(10 * np.log10(amplitud ** 2 / (2 * var_q))) if var_q > 0 else None,
    }


class blk(gr.sync_block):
    """Sonda de símbolos: últimas muestras en el instante de símbolo."""

    def __init__(self, n_simbolos=4096):
        gr.sync_block.__init__(self, name="Sonda de simbolos",
                               in_sig=[np.complex64], out_sig=None)
        self.n_simbolos = int(n_simbolos)
        self._buf = np.zeros(0, dtype=np.complex64)
        self._total = 0
        self._cerrojo = threading.Lock()

    def work(self, input_items, output_items):
        x = input_items[0]
        with self._cerrojo:
            self._buf = np.concatenate((self._buf, x))[-self.n_simbolos:]
            self._total += len(x)
        return len(x)

    def instantanea(self):
        with self._cerrojo:
            return self._buf.copy(), self._total

    def estadisticas(self):
        s, total = self.instantanea()
        est = estadisticas_constelacion(s)
        if est is not None:
            est["simbolos_totales"] = total
        return est
