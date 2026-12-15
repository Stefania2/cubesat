"""Arranca el flujograma generado por GRC desde un script (con o sin pantalla).

Reproduce lo que hace ``main()`` de ``analizador_bpsk.py`` — crear la
aplicación Qt, instanciar el flujograma, instalar los paneles, arrancar y
aplicar el tema oscuro — pero devuelve el control al script, que así puede
mover Eb/N0, esperar a que el medidor reúna bits y capturar las ventanas.

Sin pantalla (``QT_QPA_PLATFORM=offscreen``, el valor por defecto aquí si no
hay ``DISPLAY``) los widgets se dibujan igual en memoria y ``grab()`` los
captura: las imágenes salen del flujograma real, no de un gráfico aparte.
"""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path

AQUI = Path(__file__).resolve().parent
if str(AQUI) not in sys.path:
    sys.path.insert(0, str(AQUI))
if not os.environ.get("DISPLAY") and not os.environ.get("WAYLAND_DISPLAY"):
    os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

TEMA = "/usr/share/gnuradio/themes/dark.qss"


class Sesion:
    def __init__(self, modulo: str = "analizador_bpsk", **parametros):
        """``modulo``: flujograma generado por GRC (``analizador_bpsk`` o
        ``comparacion_bpsk_fsk``); su clase se llama igual que el módulo."""
        import importlib

        from PyQt5 import Qt

        fg = importlib.import_module(modulo)

        self.app = Qt.QApplication.instance() or Qt.QApplication(sys.argv[:1])
        # El .py generado restaura/guarda la geometría de la ventana en QSettings
        # (~/.config/gnuradio/flowgraphs/analizador_bpsk.conf). La sesión arranca
        # sin ella (capturas de tamaño fijo) y en cerrar() deja la del usuario
        # como estaba.
        self._ajustes = Qt.QSettings("gnuradio/flowgraphs", modulo)
        self._geometria_usuario = self._ajustes.value("geometry")
        self._ajustes.remove("geometry")
        self.tb = getattr(fg, modulo)(**parametros)
        fg.snippets_main_after_init(self.tb)
        self.tb.start()
        if os.path.exists(TEMA):
            self.tb.setStyleSheetFromFile(TEMA)
        self.tb.resize(1500, 1000)
        self.tb.show()

    def esperar(self, segundos: float = 0.0, hasta=None, limite: float = 600.0):
        """Procesa eventos Qt durante ``segundos`` o hasta que ``hasta()`` sea cierto."""
        t0 = time.monotonic()
        while True:
            self.app.processEvents()
            ahora = time.monotonic() - t0
            if hasta is None and ahora >= segundos:
                return True
            if hasta is not None and hasta():
                return True
            if ahora >= limite:
                return False
            time.sleep(0.02)

    def fijar_ebn0(self, ebn0: float):
        import paneles_analizador

        paneles_analizador.fijar_ebn0(self.tb, ebn0)

    def refrescar_paneles(self):
        for nombre in ("panel_espectro", "etiqueta_constelacion", "panel_ber"):
            panel = getattr(self.tb, nombre, None)
            if panel is not None:
                panel.actualizar()
        self.esperar(0.5)            # deja que el sink Qt pinte sus últimos símbolos

    def capturar(self, widget, ruta: Path):
        ruta.parent.mkdir(parents=True, exist_ok=True)
        if widget is self.tb:
            # La plataforma offscreen a veces agranda la ventana a la pantalla
            # virtual (3072×1728); la captura completa va siempre a 1500×1000.
            self.tb.showNormal()
            self.tb.resize(1500, 1000)
            self.esperar(0.5)
        if not widget.grab().save(str(ruta)):
            raise RuntimeError(f"no se pudo guardar {ruta}")
        return ruta

    def cerrar(self):
        self.tb.stop()
        self.tb.wait()
        self.tb.close()
        if self._geometria_usuario is None:
            self._ajustes.remove("geometry")
        else:
            self._ajustes.setValue("geometry", self._geometria_usuario)
        self._ajustes.sync()
