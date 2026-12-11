"""Motor de simulación del satélite virtual.

Puro y determinista: el estado avanza con `paso(dt_s)` (segundos de tiempo
simulado) y el ruido sale de un generador con semilla. No hace E/S; el
servicio (`servicio.py`) lo hace avanzar, lo publica y lo guarda.

Modelos (todos aproximados y a propósito sencillos):
- Órbita circular con la altura, inclinación y movimiento medio del TLE;
  rotación terrestre por GMST; Sol en el plano de la eclíptica según la fecha.
- Eclipse por sombra cilíndrica de la Tierra.
- Enlace con cada estación virtual: pérdida de espacio libre a la distancia
  real, Eb/N0, BER de FSK no coherente y pérdida de tramas.
- Energía: generación solar según iluminación y orientación, batería por
  balance de potencia; térmico de primer orden hacia un equilibrio que
  depende del Sol.
"""
import math
import random
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from .parametros import ESTACIONES, v

MU = 398600.4418          # km³/s²
RE = 6378.137             # km
OMEGA_T = 7.2921159e-5    # rad/s
C = 299792.458            # km/s
K_DB = -228.6             # dBW/K/Hz (constante de Boltzmann)
OBLICUIDAD = math.radians(23.44)

COMANDOS = {
    "PING": "Comprobación de enlace",
    "SAFE_MODE_ON": "Entrar en modo seguro (reduce consumo y carga)",
    "SAFE_MODE_OFF": "Salir del modo seguro",
    "TX_ENABLE": "Activar el transmisor de bajada",
    "TX_DISABLE": "Desactivar el transmisor de bajada",
    "DETUMBLE": "Amortiguar la rotación (ADCS)",
    "REBOOT_OBC": "Reiniciar el computador de a bordo",
}


def gmst(t: datetime) -> float:
    """Tiempo sidéreo medio de Greenwich (rad), IAU 1982 simplificado."""
    jd = t.timestamp() / 86400.0 + 2440587.5
    d = jd - 2451545.0
    return math.radians((280.46061837 + 360.98564736629 * d) % 360.0)


def vector_sol(t: datetime) -> tuple[float, float, float]:
    """Dirección unitaria del Sol en ECI (aproximación de baja precisión)."""
    d = t.timestamp() / 86400.0 + 2440587.5 - 2451545.0
    g = math.radians((357.529 + 0.98560028 * d) % 360)
    q = (280.459 + 0.98564736 * d) % 360
    lam = math.radians(q + 1.915 * math.sin(g) + 0.020 * math.sin(2 * g))
    return (math.cos(lam), math.cos(OBLICUIDAD) * math.sin(lam), math.sin(OBLICUIDAD) * math.sin(lam))


@dataclass
class Estado:
    t: datetime
    u: float                       # argumento de latitud (rad)
    raan: float                    # ascensión recta del nodo (rad)
    orbita_n: int = 1
    soc: float = 78.0              # %
    t_interna: float = 18.0        # °C
    t_bateria: float = 15.0
    t_panel_pos: float = 10.0
    t_panel_neg: float = 10.0
    t_tx: float = 20.0
    cpu: float = 22.0
    memoria: float = 41.0
    uptime_s: float = 3600.0 * 27
    modo: str = "NOMINAL"          # NOMINAL | SAFE_MODE | REBOOTING
    reinicio_restante: float = 0.0
    tx_activo: bool = True
    actitud: list[float] = field(default_factory=lambda: [2.0, -1.0, 0.0])    # roll, pitch, yaw (°)
    omega: list[float] = field(default_factory=lambda: [0.12, -0.08, 0.30])  # °/s
    paquetes_tx: int = 0
    paquetes_rx: int = 0
    acum_baliza: float = 0.0
    interferencia_db: float = 0.0  # ruido añadido (fase 3: escenario de interferencia)


class Motor:
    def __init__(self, inicio: datetime | None = None, semilla: int = 39090):
        self.rnd = random.Random(semilla)
        t0 = inicio or datetime.now(timezone.utc)
        self.a = RE + v("altura_km")
        self.i = math.radians(v("inclinacion_deg"))
        self.n = v("movimiento_medio_rev_dia") * 2 * math.pi / 86400.0     # rad/s
        self.periodo_s = 2 * math.pi / self.n
        self.velocidad = math.sqrt(MU / self.a)
        # Nodo ascendente heliosíncrono: ~10:30 hora solar local (supuesto de presentación).
        sol = vector_sol(t0)
        raan0 = math.atan2(sol[1], sol[0]) + math.radians(-22.5)
        self.e = Estado(t=t0, u=self.rnd.uniform(0, 2 * math.pi), raan=raan0)
        self.cola: list[dict] = []          # comandos pendientes hasta el próximo contacto
        self.registro: list[dict] = []      # comandos ejecutados (lo vacía el servicio)
        self.ultimo: dict = {}
        self.config: dict[str, float] = {}  # valores cambiados por el administrador (configuracion.py)
        self._calcular()

    def p(self, clave: str) -> float:
        """Parámetro vigente: el configurado en este satélite o, si no, el valor base."""
        return self.config.get(clave, v(clave))

    # ── Geometría ────────────────────────────────────────────────────────
    def posicion_eci(self, u: float | None = None, raan: float | None = None) -> tuple[float, float, float]:
        u = self.e.u if u is None else u
        O = self.e.raan if raan is None else raan
        cu, su, cO, sO, ci, si = math.cos(u), math.sin(u), math.cos(O), math.sin(O), math.cos(self.i), math.sin(self.i)
        return (self.a * (cO * cu - sO * su * ci), self.a * (sO * cu + cO * su * ci), self.a * su * si)

    @staticmethod
    def a_geo(r: tuple[float, float, float], t: datetime) -> tuple[float, float]:
        x, y, z = r
        lon = math.degrees(math.atan2(y, x) - gmst(t))
        lon = (lon + 180) % 360 - 180
        lat = math.degrees(math.asin(z / math.sqrt(x * x + y * y + z * z)))
        return lat, lon

    @staticmethod
    def estacion_eci(lat: float, lon: float, t: datetime) -> tuple[float, float, float]:
        la, lo = math.radians(lat), math.radians(lon) + gmst(t)
        return (RE * math.cos(la) * math.cos(lo), RE * math.cos(la) * math.sin(lo), RE * math.sin(la))

    def en_eclipse(self, r, s) -> bool:
        proy = r[0] * s[0] + r[1] * s[1] + r[2] * s[2]
        if proy >= 0:
            return False
        perp2 = sum((r[k] - proy * s[k]) ** 2 for k in range(3))
        return perp2 < RE * RE

    def traza(self, puntos: int = 120, vueltas: float = 1.0) -> list[list[float]]:
        """Traza terrestre desde media vuelta atrás hasta media adelante."""
        out = []
        for k in range(puntos + 1):
            dt = (k / puntos - 0.5) * vueltas * self.periodo_s
            t = self.e.t + timedelta(seconds=dt)
            lat, lon = self.a_geo(self.posicion_eci(self.e.u + self.n * dt), t)
            out.append([round(lat, 2), round(lon, 2)])
        return out

    # ── Enlace ───────────────────────────────────────────────────────────
    def presupuesto(self, distancia_km: float, con_interferencia: bool = True) -> dict:
        f = self.p("frecuencia_mhz") * 1e6
        fspl = 20 * math.log10(4 * math.pi * distancia_km * 1e3 * f / (C * 1e3))
        pr_dbm = self.p("p_tx_dbm") + self.p("g_tx_dbi") + self.p("g_rx_dbi") - self.p("perdidas_fijas_db") - fspl
        n0_dbm_hz = K_DB + 10 * math.log10(self.p("t_sys_k")) + 30 + (self.e.interferencia_db if con_interferencia else 0.0)
        cn0 = pr_dbm - n0_dbm_hz
        ebn0 = cn0 - 10 * math.log10(self.p("tasa_bit_bps")) - self.p("l_impl_db")
        ber = min(0.5, 0.5 * math.exp(-(10 ** (ebn0 / 10)) / 2))          # FSK binaria no coherente
        per = 1 - (1 - ber) ** self.p("bits_por_paquete")
        return {"rssi_dbm": pr_dbm, "fspl_db": fspl, "cn0_dbhz": cn0, "ebn0_db": ebn0, "ber": ber, "per": per}

    # ── Comandos ─────────────────────────────────────────────────────────
    def encolar(self, comando: str, autor: str, origen_id: int | None = None) -> dict:
        c = {"comando": comando, "autor": autor, "origen_id": origen_id, "encolado": self.e.t.isoformat()}
        self.cola.append(c)
        return c

    def _ejecutar(self, c: dict) -> str:
        e = self.e
        k = c["comando"]
        if e.modo == "REBOOTING":
            return "RECHAZADO: OBC reiniciándose"
        if k == "PING":
            r = "ACK PONG"
        elif k == "SAFE_MODE_ON":
            e.modo, r = "SAFE_MODE", "ACK modo seguro activado"
        elif k == "SAFE_MODE_OFF":
            e.modo, r = "NOMINAL", "ACK modo nominal"
        elif k == "TX_ENABLE":
            e.tx_activo, r = True, "ACK transmisor activado"
        elif k == "TX_DISABLE":
            e.tx_activo, r = False, "ACK transmisor desactivado"
        elif k == "DETUMBLE":
            e.omega = [w * 0.2 for w in e.omega]
            r = "ACK amortiguación aplicada"
        elif k == "REBOOT_OBC":
            e.modo, e.reinicio_restante, e.uptime_s, e.memoria = "REBOOTING", 45.0, 0.0, 30.0
            r = "ACK reinicio en curso"
        else:
            r = "RECHAZADO: comando desconocido"
        return r

    # ── Avance ───────────────────────────────────────────────────────────
    def paso(self, dt: float) -> dict:
        e, rnd = self.e, self.rnd
        e.t += timedelta(seconds=dt)
        u_prev = e.u
        e.u = (e.u + self.n * dt) % (2 * math.pi)
        if e.u < u_prev:
            e.orbita_n += 1
        e.raan += 1.991e-7 * dt   # precesión heliosíncrona (360°/año)

        prev = self.ultimo
        contacto_previo = prev.get("enlace", {}).get("contacto", False)

        # Comandos: viajan por la subida, así que esperan a que haya contacto con una estación.
        if self.cola and contacto_previo:
            for c in self.cola:
                self.registro.append({**c, "resultado": self._ejecutar(c), "ejecutado": e.t.isoformat()})
            self.cola.clear()

        # OBC
        if e.modo == "REBOOTING":
            e.reinicio_restante -= dt
            e.cpu = 0.0
            if e.reinicio_restante <= 0:
                e.modo = "NOMINAL"
        else:
            e.uptime_s += dt
            objetivo = 14.0 if e.modo == "SAFE_MODE" else 20.0 + (24.0 if contacto_previo else 0.0)
            e.cpu += (objetivo - e.cpu) * min(1, dt / 30) + rnd.gauss(0, 1.5)
            if rnd.random() < 0.002 * dt:
                e.cpu += rnd.uniform(15, 35)       # tarea puntual
            e.cpu = max(2.0, min(100.0, e.cpu))
            e.memoria = min(99.0, e.memoria + 0.0004 * dt + rnd.gauss(0, 0.05))

        # ADCS: control que amortigua y ruido de pares externos.
        amort = 0.004 if e.modo != "REBOOTING" else 0.0
        for k in range(3):
            e.omega[k] += -amort * e.omega[k] * dt + rnd.gauss(0, 0.004) * math.sqrt(dt)
            e.actitud[k] = (e.actitud[k] + e.omega[k] * dt + 180) % 360 - 180
        w_total = math.sqrt(sum(w * w for w in e.omega))

        self._calcular(dt, w_total)
        return self.ultimo

    def _calcular(self, dt: float = 0.0, w_total: float | None = None) -> None:
        e, rnd = self.e, self.rnd
        r = self.posicion_eci()
        s = vector_sol(e.t)
        eclipse = self.en_eclipse(r, s)
        lat, lon = self.a_geo(r, e.t)
        if w_total is None:
            w_total = math.sqrt(sum(w * w for w in e.omega))

        # Estaciones y el mejor enlace
        estaciones, mejor = [], None
        for st in ESTACIONES:
            g = self.estacion_eci(st["lat"], st["lon"], e.t)
            rho = [r[k] - g[k] for k in range(3)]
            d = math.sqrt(sum(x * x for x in rho))
            elev = math.degrees(math.asin(sum(rho[k] * g[k] for k in range(3)) / (d * RE)))
            visible = elev >= self.p("elev_min_deg")
            info = {**st, "elevacion": round(elev, 1), "distancia_km": round(d), "visible": visible}
            estaciones.append(info)
            if visible and (mejor is None or elev > mejor["elevacion"]):
                mejor = info

        contacto = mejor is not None and e.modo != "REBOOTING"
        bajada = contacto and e.tx_activo
        enlace = {"contacto": contacto, "estacion": mejor["nombre"] if mejor else None,
                  "elevacion": mejor["elevacion"] if mejor else None,
                  "distancia_km": mejor["distancia_km"] if mejor else None,
                  "frecuencia_mhz": self.p("frecuencia_mhz"), "potencia_tx_dbm": self.p("p_tx_dbm") if e.tx_activo else None,
                  "tx_activo": e.tx_activo, "interferencia_db": e.interferencia_db,
                  "rssi_dbm": None, "cn0_dbhz": None, "ebn0_db": None, "ber": None, "perdida_paquetes": None}
        if mejor:
            pb = self.presupuesto(mejor["distancia_km"])
            if bajada:
                enlace.update(rssi_dbm=round(pb["rssi_dbm"], 1), cn0_dbhz=round(pb["cn0_dbhz"], 1),
                              ebn0_db=round(pb["ebn0_db"], 1), ber=pb["ber"], perdida_paquetes=round(pb["per"] * 100, 1))
        # Balizas cada 10 s mientras el transmisor esté activo
        if e.tx_activo and e.modo != "REBOOTING" and dt:
            e.acum_baliza += dt
            while e.acum_baliza >= 10:
                e.acum_baliza -= 10
                e.paquetes_tx += 1
                if bajada and rnd.random() > (enlace["perdida_paquetes"] or 0) / 100:
                    e.paquetes_rx += 1
        enlace.update(paquetes_tx=e.paquetes_tx, paquetes_rx=e.paquetes_rx,
                      uplink="NOMINAL" if contacto else "SIN ENLACE",
                      downlink=("ADQUIRIDO" if bajada else "TX DESACTIVADO" if contacto else "SIN ENLACE"))

        # Energía
        orient = 0.62 + 0.38 * abs(math.cos(math.radians(e.actitud[2])))
        p_solar = 0.0 if eclipse else self.p("solar_max_w") * orient * (0.97 + 0.03 * rnd.random())
        # El transmisor no está siempre encendido: ciclo de trabajo bajo con solo
        # balizas y alto durante un contacto (descarga de datos).
        ciclo_tx = (0.6 if bajada else 0.1) if e.tx_activo and e.modo != "REBOOTING" else 0.0
        consumo = (1.6 if e.modo == "SAFE_MODE" else self.p("consumo_base_w")) + e.cpu * 0.012 + self.p("consumo_tx_w") * ciclo_tx
        e.soc = max(0.0, min(100.0, e.soc + (p_solar - consumo) * dt / 3600 / self.p("bateria_wh") * 100))
        voltaje = 6.0 + 2.4 * (e.soc / 100) ** 0.8
        corriente = (p_solar - consumo) / voltaje

        # Térmico (primer orden hacia el equilibrio)
        def hacia(x, eq, tau):
            return x + (eq - x) * (1 - math.exp(-dt / tau)) if dt else x
        e.t_interna = hacia(e.t_interna, 4.0 if eclipse else 24.0 + consumo * 1.2, 1500)
        e.t_bateria = hacia(e.t_bateria, e.t_interna - 3.0, 900)
        e.t_panel_pos = hacia(e.t_panel_pos, -55.0 if eclipse else 62.0 * orient, 400)
        e.t_panel_neg = hacia(e.t_panel_neg, -55.0 if eclipse else 40.0 * orient, 400)
        e.t_tx = hacia(e.t_tx, e.t_interna + (9.0 if bajada else 1.0), 300)
        t_obc = e.t_interna + 4.0 + e.cpu * 0.08

        if e.soc < self.p("soc_modo_seguro") and e.modo == "NOMINAL":
            e.modo = "SAFE_MODE"   # protección automática de a bordo

        self.ultimo = {
            "t_sim": e.t.isoformat(),
            "orbita": {"lat": round(lat, 3), "lon": round(lon, 3), "alt_km": self.p("altura_km"),
                       "velocidad_kms": round(self.velocidad, 3), "eclipse": eclipse,
                       "periodo_min": round(self.periodo_s / 60, 2), "numero": e.orbita_n,
                       "inclinacion_deg": self.p("inclinacion_deg")},
            "estaciones": estaciones,
            "enlace": enlace,
            "eps": {"soc": round(e.soc, 2), "voltaje": round(voltaje, 3), "corriente": round(corriente, 3),
                    "potencia_solar": round(p_solar, 2), "consumo": round(consumo, 2), "ciclo_tx": ciclo_tx,
                    "estado": "CARGANDO" if p_solar > consumo else "DESCARGANDO"},
            "obc": {"cpu": round(e.cpu, 1), "memoria": round(e.memoria, 1), "temperatura": round(t_obc, 1),
                    "estado": e.modo, "uptime_s": round(e.uptime_s)},
            "adcs": {"roll": round(e.actitud[0], 2), "pitch": round(e.actitud[1], 2), "yaw": round(e.actitud[2], 2),
                     "wx": round(e.omega[0], 3), "wy": round(e.omega[1], 3), "wz": round(e.omega[2], 3),
                     "w_total": round(w_total, 3),
                     "estado": "ESTABILIZADO" if w_total < 0.5 else "AMORTIGUANDO" if w_total < 2 else "INESTABLE"},
            "termico": {"interna": round(e.t_interna, 1), "bateria": round(e.t_bateria, 1), "obc": round(t_obc, 1),
                        "transmisor": round(e.t_tx, 1), "panel_pos": round(e.t_panel_pos, 1),
                        "panel_neg": round(e.t_panel_neg, 1)},
            "cola_comandos": [c["comando"] for c in self.cola],
        }
