"""Parámetros del satélite virtual y su procedencia.

Tres orígenes, siempre separados:
- DOCUMENTADO: lo publica una fuente de la misión o un registro.
- DEDUCIDO: calculado de datos versionados del proyecto (TLE).
- SUPUESTO: valor de ingeniería razonable, sin fuente de STRaND-1.
Todo lo que el motor genera a partir de ellos es SIMULADO.

Los valores de enlace coinciden con `cubesat/parametros_enlace.py`, la fuente
única del proyecto de grado; aquí se copian para que el laboratorio sea
independiente y no importe código de la plataforma.
"""
from dataclasses import dataclass

DOCUMENTADO, DEDUCIDO, SUPUESTO = "documentado", "deducido", "supuesto"

F_AMSAT = "AMSAT-UK, «STRaND-1 Telemetry»; SatNOGS DB, transmisor «UHF 9k6 FSK TLM» de NORAD 39090"
F_EOPORTAL = "eoPortal, «STRaND-1»"
F_TLE = "TLE versionado cubesat/tle/strand1_2026-08-09.tle"
F_PROYECTO = "Presupuesto de enlace del proyecto de grado (parametros_enlace.py)"
F_DISENO = "Valor típico de diseño de CubeSats; no es un dato de STRaND-1"


@dataclass(frozen=True)
class Parametro:
    valor: float | str
    unidad: str
    procedencia: str
    fuente: str
    descripcion: str


P: dict[str, Parametro] = {
    # Satélite y enlace
    "formato": Parametro("CubeSat 3U", "", DOCUMENTADO, F_EOPORTAL, "Formato del satélite"),
    "frecuencia_mhz": Parametro(437.568, "MHz", DOCUMENTADO, F_AMSAT, "Frecuencia de bajada UHF"),
    "tasa_bit_bps": Parametro(9600, "bit/s", DOCUMENTADO, F_AMSAT, "Tasa de datos (FSK, AX.25)"),
    "modulacion": Parametro("FSK 9600 · AX.25", "", DOCUMENTADO, F_AMSAT, "Modulación y protocolo"),
    "p_tx_dbm": Parametro(30.0, "dBm", DOCUMENTADO, F_EOPORTAL, "Potencia de transmisión nominal (1 W)"),
    # Órbita
    "altura_km": Parametro(775.0, "km", DEDUCIDO, F_TLE, "Altura orbital media"),
    "inclinacion_deg": Parametro(98.3951, "°", DEDUCIDO, F_TLE, "Inclinación (órbita heliosíncrona)"),
    "movimiento_medio_rev_dia": Parametro(14.37191275, "rev/día", DEDUCIDO, F_TLE, "Vueltas por día"),
    # Enlace (supuestos del presupuesto del proyecto)
    "g_tx_dbi": Parametro(0.0, "dBi", SUPUESTO, F_PROYECTO, "Ganancia de la antena monopolo"),
    "g_rx_dbi": Parametro(15.0, "dBi", SUPUESTO, F_PROYECTO, "Ganancia de la antena de la estación"),
    "perdidas_fijas_db": Parametro(5.0, "dB", SUPUESTO, F_PROYECTO,
                                   "Pérdidas de cables, atmósfera, polarización y apuntamiento"),
    "t_sys_k": Parametro(371.3, "K", DEDUCIDO, F_PROYECTO, "Temperatura de ruido del sistema receptor"),
    "l_impl_db": Parametro(2.0, "dB", SUPUESTO, F_PROYECTO, "Pérdida de implementación del demodulador"),
    "bits_por_paquete": Parametro(800, "bit", SUPUESTO, F_DISENO, "Tamaño de una trama de baliza"),
    "elev_min_deg": Parametro(5.0, "°", SUPUESTO, F_DISENO, "Elevación mínima para enlace"),
    # Energía y térmico (sin fuente de STRaND-1)
    "bateria_wh": Parametro(20.0, "Wh", SUPUESTO, F_DISENO, "Capacidad de la batería (Li-ion 2S)"),
    "solar_max_w": Parametro(7.0, "W", SUPUESTO, F_DISENO, "Generación solar máxima"),
    "consumo_base_w": Parametro(2.4, "W", SUPUESTO, F_DISENO, "Consumo de la plataforma"),
    "consumo_tx_w": Parametro(2.5, "W", SUPUESTO, F_DISENO, "Consumo adicional al transmitir"),
    "soc_modo_seguro": Parametro(15.0, "%", SUPUESTO, F_DISENO, "Carga por debajo de la cual el OBC entra solo en modo seguro"),
}

# Estaciones terrenas VIRTUALES: lugares reales, estaciones inventadas para el laboratorio.
ESTACIONES = [
    {"id": "GLD", "nombre": "Guildford (UK)", "lat": 51.2362, "lon": -0.5704},
    {"id": "BOG", "nombre": "Bogotá (CO)", "lat": 4.7110, "lon": -74.0721},
    {"id": "SVB", "nombre": "Svalbard (NO)", "lat": 78.2232, "lon": 15.6267},
]

# Umbrales de alerta: supuestos de operación (STRaND-1 no publicó límites).
UMBRALES = [
    # (subsistema, variable, ruta en el estado, comparación, aviso, crítico, unidad)
    ("EPS", "Carga de batería", ("eps", "soc"), "<", 30.0, 15.0, "%"),
    ("EPS", "Voltaje de batería", ("eps", "voltaje"), "<", 6.8, 6.4, "V"),
    ("THERMAL", "Temperatura interna", ("termico", "interna"), ">", 45.0, 60.0, "°C"),
    ("THERMAL", "Temperatura de batería", ("termico", "bateria"), "<", -5.0, -15.0, "°C"),
    ("OBC", "Carga de CPU", ("obc", "cpu"), ">", 85.0, 97.0, "%"),
    ("OBC", "Memoria", ("obc", "memoria"), ">", 85.0, 95.0, "%"),
    ("ADCS", "Velocidad angular", ("adcs", "w_total"), ">", 2.0, 5.0, "°/s"),
    ("COMMS", "BER", ("enlace", "ber"), ">", 1e-4, 1e-2, ""),
    ("COMMS", "Pérdida de paquetes", ("enlace", "perdida_paquetes"), ">", 20.0, 50.0, "%"),
]


def tabla() -> list[dict]:
    return [{"clave": k, "valor": p.valor, "unidad": p.unidad, "procedencia": p.procedencia, "fuente": p.fuente,
             "descripcion": p.descripcion} for k, p in P.items()]


def v(clave: str) -> float:
    return float(P[clave].valor)  # type: ignore[arg-type]
