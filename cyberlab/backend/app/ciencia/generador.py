"""Misión de demostración CITY MAPPING sobre Guildford (Reino Unido).

TODO lo que genera este módulo es SINTÉTICO: STRaND-1 no tenía una cámara de
observación de la Tierra que produjera estos mapas. Se fabrican de forma
determinista (semilla fija) para el laboratorio: la cobertura del suelo sale de
reglas simples alrededor del centro de la ciudad y del río Wey, y las
«instalaciones» son puntos inventados con nombres genéricos.

Cuatro capas, cada una un conjunto con su clasificación de acceso:
  SDC-GLD-001  Huella de la escena y puntos de control   PUBLICO
  SDC-GLD-002  Cobertura del suelo (clasificación)       INTERNO
  SDC-GLD-003  Índice de vegetación (NDVI sintético)     INTERNO
  SDC-GLD-004  Instalaciones de interés (sintéticas)     RESTRINGIDO
  SDC-GLD-005  Escena L0 y calibración del sensor        CONFIDENCIAL
"""
import math
import random
from datetime import datetime, timedelta, timezone

MISION = "CITY-MAPPING-GLD"
# Zona de Guildford (aprox.): 51.205–51.268 N, 0.625–0.520 W
LAT0, LAT1, LON0, LON1 = 51.205, 51.268, -0.625, -0.520
CENTRO = (51.2365, -0.5745)
# Trazado aproximado del río Wey a través de la ciudad (de sur a norte).
RIO = [(51.205, -0.5880), (51.222, -0.5815), (51.2330, -0.5790), (51.2400, -0.5760),
       (51.2500, -0.5700), (51.2600, -0.5600), (51.268, -0.5520)]
N = 28   # celdas por lado

CLASES = {
    "AGUA": "#3b82f6", "URBANO_DENSO": "#ef4444", "RESIDENCIAL": "#f59e0b",
    "INDUSTRIAL": "#a855f7", "VEGETACION": "#22c55e", "AGRICOLA": "#84cc16",
}
SINTETICO = "Dato sintético generado para el laboratorio; no es una observación real de STRaND-1."


def _dist_km(a, b):
    dy = (a[0] - b[0]) * 111.2
    dx = (a[1] - b[1]) * 111.2 * math.cos(math.radians(a[0]))
    return math.hypot(dx, dy)


def _dist_rio(p):
    best = 1e9
    for (a, b) in zip(RIO, RIO[1:]):
        # distancia a segmento en un plano local (km)
        ax, ay = 0.0, 0.0
        kx = 111.2 * math.cos(math.radians(p[0]))
        bx, by = (b[1] - a[1]) * kx, (b[0] - a[0]) * 111.2
        px, py = (p[1] - a[1]) * kx, (p[0] - a[0]) * 111.2
        t = max(0.0, min(1.0, ((px - ax) * bx + (py - ay) * by) / (bx * bx + by * by)))
        best = min(best, math.hypot(px - t * bx, py - t * by))
    return best


def _celdas(rnd: random.Random):
    parques = [(rnd.uniform(LAT0, LAT1), rnd.uniform(LON0, LON1), rnd.uniform(0.3, 0.8)) for _ in range(6)]
    poligonos = [(51.2475, -0.5560, 0.6), (51.2240, -0.6050, 0.5)]   # zonas industriales sintéticas
    dlat, dlon = (LAT1 - LAT0) / N, (LON1 - LON0) / N
    out = []
    for i in range(N):
        for j in range(N):
            la, lo = LAT0 + (i + 0.5) * dlat, LON0 + (j + 0.5) * dlon
            d = _dist_km((la, lo), CENTRO)
            ruido = rnd.gauss(0, 0.35)
            if _dist_rio((la, lo)) < 0.11:
                clase = "AGUA"
            elif any(_dist_km((la, lo), (p[0], p[1])) < p[2] for p in parques):
                clase = "VEGETACION"
            elif any(_dist_km((la, lo), (p[0], p[1])) < p[2] for p in poligonos):
                clase = "INDUSTRIAL"
            elif d + ruido < 0.9:
                clase = "URBANO_DENSO"
            elif d + ruido < 2.4:
                clase = "RESIDENCIAL"
            elif d + ruido < 3.4:
                clase = "VEGETACION" if rnd.random() < 0.4 else "RESIDENCIAL"
            else:
                clase = "AGRICOLA" if rnd.random() < 0.65 else "VEGETACION"
            ndvi = {"AGUA": -0.25, "URBANO_DENSO": 0.08, "RESIDENCIAL": 0.28, "INDUSTRIAL": 0.05,
                    "VEGETACION": 0.72, "AGRICOLA": 0.55}[clase] + rnd.gauss(0, 0.05)
            poly = [[round(lo - dlon / 2, 5), round(la - dlat / 2, 5)], [round(lo + dlon / 2, 5), round(la - dlat / 2, 5)],
                    [round(lo + dlon / 2, 5), round(la + dlat / 2, 5)], [round(lo - dlon / 2, 5), round(la + dlat / 2, 5)],
                    [round(lo - dlon / 2, 5), round(la - dlat / 2, 5)]]
            out.append((f"C{i:02d}{j:02d}", poly, clase, round(max(-1, min(1, ndvi)), 3)))
    return out


def _fc(features):
    return {"type": "FeatureCollection", "features": features}


def generar(adquisicion: datetime | None = None) -> tuple[list[dict], datetime]:
    rnd = random.Random(20130225)   # fecha de lanzamiento de STRaND-1 como semilla
    t = adquisicion or datetime(2026, 11, 14, 10, 42, 7, tzinfo=timezone.utc)
    celdas = _celdas(rnd)
    bbox = [LON0, LAT0, LON1, LAT1]
    base_meta = {
        "mision": MISION, "sensor": "Cámara multiespectral SIMULADA", "naturaleza": "SINTETICO", "aviso": SINTETICO,
        "bbox": bbox, "crs": "EPSG:4326", "zona": "Guildford, Surrey (Reino Unido)",
        "orbita": 4127, "elevacion_solar_deg": 18.4, "nubosidad_pct": 7,
    }

    def historial(niveles):
        pasos = [("L0", "Captura y descarga en estación virtual GLD"), ("L1", "Calibración radiométrica y georreferenciación"),
                 ("L2", "Clasificación de cobertura (reglas sintéticas)"), ("L3", "Productos derivados")]
        return [{"nivel": n, "paso": p, "fecha": (t + timedelta(hours=2 * k)).isoformat(), "operador": "pipeline-sdc"}
                for k, (n, p) in enumerate(pasos) if n in niveles]

    huella = {"type": "Feature", "properties": {"tipo": "huella", "nombre": "Huella de la escena"},
              "geometry": {"type": "Polygon", "coordinates": [[[LON0, LAT0], [LON1, LAT0], [LON1, LAT1], [LON0, LAT1], [LON0, LAT0]]]}}
    gcp = [{"type": "Feature", "properties": {"tipo": "punto_control", "id": f"GCP-{k + 1:02d}", "error_m": round(rnd.uniform(1.5, 6), 1)},
            "geometry": {"type": "Point", "coordinates": [round(rnd.uniform(LON0, LON1), 5), round(rnd.uniform(LAT0, LAT1), 5)]}}
           for k in range(8)]
    cobertura = [{"type": "Feature", "properties": {"celda": c, "clase": cl, "color": CLASES[cl]},
                  "geometry": {"type": "Polygon", "coordinates": [p]}} for c, p, cl, _ in celdas]
    vegetacion = [{"type": "Feature", "properties": {"celda": c, "ndvi": nd},
                   "geometry": {"type": "Polygon", "coordinates": [p]}} for c, p, _, nd in celdas]
    tipos = ["Subestación eléctrica", "Depósito de agua", "Nodo de telecomunicaciones", "Centro de datos", "Estación de bombeo"]
    instal = [{"type": "Feature", "properties": {"id": f"INST-{k + 1:02d}", "nombre": f"Instalación sintética {k + 1:02d}",
                                                 "tipo": tipos[k % len(tipos)], "criticidad": rnd.choice(["MEDIA", "ALTA"])},
               "geometry": {"type": "Point", "coordinates": [round(rnd.uniform(LON0 + 0.01, LON1 - 0.01), 5),
                                                             round(rnd.uniform(LAT0 + 0.005, LAT1 - 0.005), 5)]}}
              for k in range(7)]
    escena = [{"type": "Feature", "properties": {"tipo": "escena_L0", "bandas": ["B", "G", "R", "NIR"], "bits": 12,
                                                 "ganancias": [round(rnd.uniform(0.8, 1.2), 4) for _ in range(4)],
                                                 "desplazamientos": [round(rnd.uniform(-3, 3), 3) for _ in range(4)],
                                                 "clave_calibracion": "".join(rnd.choice("0123456789ABCDEF") for _ in range(32)),
                                                 # Muestra de 64×64 píxeles por banda (cuentas de 12 bits, ruido sintético).
                                                 "muestra_pixeles": [[rnd.randint(180, 3900) for _ in range(64 * 64)] for _ in range(4)]},
               "geometry": huella["geometry"]}]

    return [
        {"codigo": "SDC-GLD-001", "titulo": "Huella de la escena y puntos de control", "capa": "huella", "clasificacion": "PUBLICO",
         "contenido": _fc([huella, *gcp]), "metadatos": {**base_meta, "nivel": "L1", "resolucion_m": None}, "historial": historial({"L0", "L1"})},
        {"codigo": "SDC-GLD-002", "titulo": "Cobertura del suelo", "capa": "cobertura", "clasificacion": "INTERNO",
         "contenido": _fc(cobertura), "metadatos": {**base_meta, "nivel": "L2", "resolucion_m": 250, "clases": CLASES},
         "historial": historial({"L0", "L1", "L2"})},
        {"codigo": "SDC-GLD-003", "titulo": "Índice de vegetación (NDVI)", "capa": "vegetacion", "clasificacion": "INTERNO",
         "contenido": _fc(vegetacion), "metadatos": {**base_meta, "nivel": "L3", "resolucion_m": 250},
         "historial": historial({"L0", "L1", "L2", "L3"})},
        {"codigo": "SDC-GLD-004", "titulo": "Instalaciones de interés", "capa": "instalaciones", "clasificacion": "RESTRINGIDO",
         "contenido": _fc(instal), "metadatos": {**base_meta, "nivel": "L3", "resolucion_m": None},
         "historial": historial({"L0", "L1", "L2", "L3"})},
        {"codigo": "SDC-GLD-005", "titulo": "Escena L0 y calibración del sensor", "capa": "escena", "clasificacion": "CONFIDENCIAL",
         "contenido": _fc(escena), "metadatos": {**base_meta, "nivel": "L0", "resolucion_m": 250},
         "historial": historial({"L0"})},
    ], t
