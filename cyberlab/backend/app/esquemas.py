from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from .models import Entorno, Rol, Severidad


class Credenciales(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    contrasena: str = Field(min_length=1, max_length=256)


class UsuarioPublico(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    username: str
    nombre: str
    rol: Rol
    activo: bool
    creado: datetime
    ultimo_acceso: datetime | None
    intentos_fallidos: int
    bloqueado_hasta: datetime | None


class Yo(BaseModel):
    usuario: UsuarioPublico
    sesion_id: int
    sesion_expira: datetime


class NuevoUsuario(BaseModel):
    username: str = Field(min_length=3, max_length=40, pattern=r"^[a-z0-9._-]+$")
    nombre: str = Field(min_length=1, max_length=120)
    rol: Rol
    contrasena: str = Field(min_length=1, max_length=256)


class CambioUsuario(BaseModel):
    nombre: str | None = Field(default=None, min_length=1, max_length=120)
    rol: Rol | None = None
    activo: bool | None = None
    contrasena: str | None = Field(default=None, min_length=1, max_length=256)
    desbloquear: bool = False


class SesionPublica(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    usuario_id: int
    username: str
    rol: Rol
    creada: datetime
    expira: datetime
    ultima_actividad: datetime
    ip: str | None
    agente: str | None
    revocada: bool
    motivo_cierre: str | None


class AccesoPublico(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    ts: datetime
    username_intentado: str
    usuario_id: int | None
    exito: bool
    motivo: str
    ip: str | None
    agente: str | None


class EventoPublico(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    ts: datetime
    severidad: Severidad
    categoria: str
    entorno: Entorno
    actor_id: int | None
    descripcion: str
    datos: dict | None
