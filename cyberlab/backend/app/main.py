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
from .routers import admin, auth, sim
from .semilla import sembrar
from .simulacion.servicio import gestor


@asynccontextmanager
async def ciclo(app: FastAPI):
    Base.metadata.create_all(motor)
    with SesionDB() as db:
        if sembrar(db):
            print(f"[cyberlab] Cuentas de demostración creadas: ver {ajustes.archivo_credenciales}")
    if ajustes.simulacion_activa:
        gestor.crear(Entorno.OPERACIONES).iniciar()
    yield
    await gestor.detener()


app = FastAPI(title="STRaND-1 Cybersecurity Lab", version="0.2.0", lifespan=ciclo)
app.add_middleware(CORSMiddleware, allow_origins=ajustes.cors_origenes, allow_credentials=True,
                   allow_methods=["GET", "POST", "PATCH", "DELETE"], allow_headers=["Content-Type", "X-Lab-Solicitud"])
app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(sim.router)


@app.get("/api/estado")
def estado():
    return {"sistema": "STRaND-1 Cybersecurity Lab", "fase": 2, "entorno": "virtual"}
