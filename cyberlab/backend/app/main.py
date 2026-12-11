"""STRaND-1 Cybersecurity Lab — API.

Laboratorio educativo de operaciones satelitales y ciberseguridad. Todo lo que
ocurre aquí es virtual: no hay conexión con ningún satélite, estación terrena
ni transmisor, y no se ejecuta nada fuera de este proceso.
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import ajustes
from .db import Base, SesionDB, motor
from .models import Entorno
from . import sandbox
from .ciencia.catalogo import copiar_a_sandbox, sembrar_originales
from .models import ConjuntoCientifico
from .routers import admin, auth, ciencia, red, sim, soc
from .semilla import sembrar
from .simulacion.servicio import gestor


@asynccontextmanager
async def ciclo(app: FastAPI):
    Base.metadata.create_all(motor)
    with SesionDB() as db:
        if sembrar(db):
            print(f"[cyberlab] Cuentas de demostración creadas: ver {ajustes.archivo_credenciales}")
        sembrar_originales(db)
        sandbox.sembrar_cuentas(db)
        if not db.query(ConjuntoCientifico).filter_by(entorno=Entorno.SANDBOX_RED).first():
            copiar_a_sandbox(db)
    preparar_simulaciones()
    if ajustes.simulacion_activa:
        for s in gestor.sims.values():
            s.iniciar()
    yield
    await gestor.detener()


def preparar_simulaciones():
    """Satélite de operaciones y su copia aislada para el Red Team (semilla distinta)."""
    from .simulacion.motor import Motor
    gestor.crear(Entorno.OPERACIONES)
    sb = gestor.crear(Entorno.SANDBOX_RED, Motor(semilla=1302))
    sb.ganchos += [sandbox.actualizar_exfiltraciones, sandbox.monitor_integridad]


app = FastAPI(title="STRaND-1 Cybersecurity Lab", version="0.4.0", lifespan=ciclo)
app.add_middleware(CORSMiddleware, allow_origins=ajustes.cors_origenes, allow_credentials=True,
                   allow_methods=["GET", "POST", "PATCH", "DELETE"], allow_headers=["Content-Type", "X-Lab-Solicitud"])
app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(sim.router)
app.include_router(ciencia.router)
app.include_router(red.router)
app.include_router(soc.router)


@app.get("/api/estado")
def estado():
    return {"sistema": "STRaND-1 Cybersecurity Lab", "fase": 4, "entorno": "virtual"}
