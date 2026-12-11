"""Servicio en tiempo real: hace avanzar el motor, detecta alertas, guarda el
historial y reparte cada muestra a los clientes WebSocket suscritos.

Un motor por entorno: OPERACIONES y la copia aislada SANDBOX_RED que usa el
Red Team.
"""
import asyncio
import contextlib
from collections import deque
from datetime import datetime, timedelta

import copy
import random
from collections.abc import Callable

from ..db import SesionDB
from ..incidentes import abrir as abrir_incidente
from ..models import AlertaOperacional, ComandoSimulado, Entorno, MuestraTelemetria, Severidad, ahora
from ..seguridad import registrar_evento
from .detectores import detectar
from .motor import Motor
from .configuracion import umbrales_vigentes

INTERVALO_S = 1.0          # un paso por segundo real
GUARDAR_CADA = 5           # una muestra en la base cada 5 pasos
RETENCION_H = 12
FACTOR_INICIAL = 20.0      # 1 s real = 20 s simulados (una órbita ≈ 5 min)


def _valor(estado: dict, ruta: tuple[str, str]):
    return estado.get(ruta[0], {}).get(ruta[1])


class Simulacion:
    def __init__(self, entorno: Entorno, motor: Motor | None = None):
        self.entorno = entorno
        self.motor = motor or Motor()
        self.factor = FACTOR_INICIAL
        self.pausada = False
        self.buffer: deque[dict] = deque(maxlen=900)      # últimos 15 min reales, para rellenar gráficas
        self.suscriptores: set[asyncio.Queue] = set()
        self.alertas_activas: dict[str, dict] = {}         # clave «subsistema/variable»
        self.umbrales: dict[str, tuple[float, float]] = {}  # umbrales cambiados por el administrador
        self.pasos = 0
        self._tarea: asyncio.Task | None = None
        # Solo en el sandbox: lo que el Red Team inyecta.
        self.manipulaciones: dict[tuple[str, str], dict] = {}      # (grupo, campo) → {valor, actor_id}
        self.interferencia = {"nivel_db": 0.0, "modo": "continuo", "actor_id": None}
        self.anomalias: dict[str, dict] = {}                       # anomalías activas de los detectores
        self.ganchos: list[Callable] = []                          # tareas extra por paso (exfiltración, integridad)
        self.publicado: dict | None = None
        self._rnd = random.Random(7)

    # ── Ciclo ────────────────────────────────────────────────────────────
    def iniciar(self) -> None:
        if self._tarea is None:
            self._restaurar_alertas()
            self._tarea = asyncio.create_task(self._ciclo(), name=f"sim-{self.entorno.value}")

    async def detener(self) -> None:
        if self._tarea:
            self._tarea.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._tarea
            self._tarea = None

    async def _ciclo(self) -> None:
        while True:
            await asyncio.sleep(INTERVALO_S)
            if self.pausada:
                continue
            try:
                self.avanzar(INTERVALO_S * self.factor)
            except Exception as exc:  # el ciclo no debe morir por un fallo puntual
                print(f"[cyberlab] error en la simulación {self.entorno.value}: {exc!r}")

    def avanzar(self, dt_sim: float) -> dict:
        """Un paso: motor → manipulación → detectores → comandos → alertas → historial → difusión."""
        i = self.interferencia
        activa = i["nivel_db"] > 0 and (i["modo"] == "continuo" or self._rnd.random() < 0.5)
        self.motor.e.interferencia_db = i["nivel_db"] if activa else 0.0
        anterior = self.publicado
        estado = self._publicar(self.motor.paso(dt_sim))
        self.publicado = estado
        self.pasos += 1
        with SesionDB() as db:
            self._volcar_comandos(db)
            self._detectar(db, anterior, estado, dt_sim)
            for g in self.ganchos:
                g(db, self)
            nuevas = self._evaluar_alertas(db, estado)
            if self.pasos % GUARDAR_CADA == 0:
                db.add(MuestraTelemetria(t_sim=datetime.fromisoformat(estado["t_sim"]), entorno=self.entorno,
                                         datos=estado))
                if self.pasos % (GUARDAR_CADA * 120) == 0:
                    db.query(MuestraTelemetria).filter(
                        MuestraTelemetria.ts < ahora() - timedelta(hours=RETENCION_H)).delete()
            db.commit()
        mensaje = self.mensaje(estado)
        if nuevas:
            mensaje["alertas_nuevas"] = nuevas
        if self.pasos % 10 == 1:
            mensaje["traza"] = self.motor.traza()
        self.buffer.append(mensaje)
        for q in list(self.suscriptores):
            if q.full():
                with contextlib.suppress(asyncio.QueueEmpty):
                    q.get_nowait()          # cliente lento: se descarta lo más viejo
            q.put_nowait(mensaje)
        return mensaje

    def mensaje(self, estado: dict | None = None) -> dict:
        base = estado or self.publicado or self._publicar(self.motor.ultimo)
        m = {**base, "entorno": self.entorno.value, "factor": self.factor,
             "pausada": self.pausada, "alertas_activas": list(self.alertas_activas.values())}
        if self.entorno == Entorno.SANDBOX_RED:
            m["interferencia"] = {k: v for k, v in self.interferencia.items() if k != "actor_id"}
            m["anomalias"] = [{"clave": k, "titulo": a["titulo"], "severidad": a["severidad"].value} for k, a in self.anomalias.items()]
        return m

    # ── Manipulación (solo sandbox) ──────────────────────────────────────
    def _publicar(self, real: dict) -> dict:
        """Aplica las manipulaciones sobre una copia; el motor sigue con los valores reales."""
        if not self.manipulaciones:
            return real
        pub = copy.deepcopy(real)
        diff = []
        for (g, c), m in self.manipulaciones.items():
            diff.append({"grupo": g, "campo": c, "original": real[g][c], "manipulado": m["valor"]})
            pub[g][c] = m["valor"]
        pub["manipulacion"] = diff
        return pub

    # ── Detectores ───────────────────────────────────────────────────────
    def _detectar(self, db, anterior: dict | None, estado: dict, dt: float) -> None:
        presentes = detectar(anterior, estado, self.motor, dt)
        for clave, a in presentes.items():
            if clave not in self.anomalias:
                actor = (self.interferencia["actor_id"] if a["escenario"] == "interferencia"
                         else next((m["actor_id"] for m in self.manipulaciones.values()), None))
                abrir_incidente(db, a["escenario"], a["titulo"], a["severidad"], actor,
                                {"detector": clave}, entorno=self.entorno)
        # Una anomalía puntual (un salto) se recuerda unos pasos para que se vea en el panel.
        for clave in list(self.anomalias):
            if clave not in presentes:
                self.anomalias[clave]["ttl"] -= 1
                if self.anomalias[clave]["ttl"] <= 0:
                    del self.anomalias[clave]
        for clave, a in presentes.items():
            self.anomalias[clave] = {**a, "ttl": 10}

    # ── Comandos ─────────────────────────────────────────────────────────
    def _volcar_comandos(self, db) -> None:
        for r in self.motor.registro:
            c = db.get(ComandoSimulado, r["origen_id"]) if r.get("origen_id") else None
            if c:
                c.estado = "RECHAZADO" if r["resultado"].startswith("RECHAZADO") else "EJECUTADO"
                c.resultado, c.ejecutado = r["resultado"], ahora()
        self.motor.registro.clear()

    # ── Alertas con histéresis: se abren al cruzar el umbral y se cierran al volver ──
    def _evaluar_alertas(self, db, estado: dict) -> list[dict]:
        nuevas = []
        t_sim = datetime.fromisoformat(estado["t_sim"])
        for sub, var, ruta, op, aviso, critico, unidad in umbrales_vigentes(self):
            x = _valor(estado, ruta)
            clave = f"{sub}/{var}"
            if x is None:
                nivel = None
            elif op == "<":
                nivel = "CRITICO" if x <= critico else "AVISO" if x <= aviso else None
            else:
                nivel = "CRITICO" if x >= critico else "AVISO" if x >= aviso else None
            activa = self.alertas_activas.get(clave)
            if nivel and (not activa or activa["nivel"] != nivel):
                if activa:
                    self._cerrar(db, activa)
                umbral = critico if nivel == "CRITICO" else aviso
                txt = f"{var} {self._fmt(x)}{unidad} ({'≤' if op == '<' else '≥'} {self._fmt(umbral)}{unidad})"
                a = AlertaOperacional(t_sim=t_sim, entorno=self.entorno, subsistema=sub, variable=var, nivel=nivel,
                                      valor=float(x), umbral=float(umbral), mensaje=txt)
                db.add(a)
                db.flush()
                d = {"id": a.id, "subsistema": sub, "variable": var, "nivel": nivel, "mensaje": txt,
                     "t_sim": estado["t_sim"], "ts": a.ts.isoformat() if a.ts else None}
                self.alertas_activas[clave] = d
                nuevas.append(d)
                if nivel == "CRITICO":
                    registrar_evento(db, Severidad.HIGH, "alerta_critica", f"[{sub}] {txt}", entorno=self.entorno,
                                     datos={"alerta_id": a.id})
            elif not nivel and activa:
                self._cerrar(db, activa)
                del self.alertas_activas[clave]
        return nuevas

    @staticmethod
    def _fmt(x: float) -> str:
        return f"{x:.1e}" if 0 < abs(x) < 0.01 else f"{x:.1f}"

    @staticmethod
    def _cerrar(db, d: dict) -> None:
        a = db.get(AlertaOperacional, d["id"])
        if a:
            a.activa, a.resuelta = False, ahora()

    def _restaurar_alertas(self) -> None:
        # Alertas abiertas de una ejecución anterior: el estado del motor es nuevo, se cierran.
        with SesionDB() as db:
            db.query(AlertaOperacional).filter_by(entorno=self.entorno, activa=True).update(
                {"activa": False, "resuelta": ahora()})
            db.commit()


class Gestor:
    """Las simulaciones activas, una por entorno."""

    def __init__(self):
        self.sims: dict[Entorno, Simulacion] = {}

    def crear(self, entorno: Entorno, motor: Motor | None = None) -> Simulacion:
        self.sims[entorno] = Simulacion(entorno, motor)
        return self.sims[entorno]

    def __getitem__(self, entorno: Entorno) -> Simulacion:
        return self.sims[entorno]

    async def detener(self) -> None:
        for s in self.sims.values():
            await s.detener()


gestor = Gestor()
