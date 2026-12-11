"""Modelo de datos de la fase 1: usuarios, sesiones, historial de accesos y
eventos de seguridad.

Los tipos son genéricos de SQLAlchemy (funcionan en PostgreSQL y en el SQLite
de las pruebas). Las fases siguientes añadirán telemetría simulada, conjuntos
de datos científicos sintéticos e incidentes.
"""
import enum
from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, Enum, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def ahora() -> datetime:
    return datetime.now(timezone.utc)


class Rol(str, enum.Enum):
    ADMINISTRATOR = "ADMINISTRATOR"
    SATELLITE_OPERATOR = "SATELLITE_OPERATOR"
    RED_TEAM = "RED_TEAM"


class Severidad(str, enum.Enum):
    INFO = "INFO"
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class Entorno(str, enum.Enum):
    """Separación de entornos: el Red Team solo actúa sobre su copia aislada."""
    OPERACIONES = "OPERACIONES"   # satélite virtual «de referencia»
    SANDBOX_RED = "SANDBOX_RED"   # copia de pruebas para los escenarios de ataque
    SISTEMA = "SISTEMA"           # autenticación y administración


class Usuario(Base):
    __tablename__ = "usuarios"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    nombre: Mapped[str] = mapped_column(String(120))
    rol: Mapped[Rol] = mapped_column(Enum(Rol, name="rol_lab"))
    hash_contrasena: Mapped[str] = mapped_column(String(255))
    activo: Mapped[bool] = mapped_column(Boolean, default=True)
    creado: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=ahora)
    ultimo_acceso: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    intentos_fallidos: Mapped[int] = mapped_column(Integer, default=0)
    bloqueado_hasta: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    sesiones: Mapped[list["Sesion"]] = relationship(back_populates="usuario")


class Sesion(Base):
    __tablename__ = "sesiones"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Solo se guarda el SHA-256 del token: una copia de la base no da sesiones válidas.
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id"), index=True)
    creada: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=ahora)
    expira: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ultima_actividad: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=ahora)
    ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    agente: Mapped[str | None] = mapped_column(String(255), nullable=True)
    revocada: Mapped[bool] = mapped_column(Boolean, default=False)
    motivo_cierre: Mapped[str | None] = mapped_column(String(120), nullable=True)

    usuario: Mapped[Usuario] = relationship(back_populates="sesiones")


class Acceso(Base):
    """Historial de accesos: cada intento de inicio de sesión, con o sin éxito."""
    __tablename__ = "accesos"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=ahora, index=True)
    username_intentado: Mapped[str] = mapped_column(String(80))
    usuario_id: Mapped[int | None] = mapped_column(ForeignKey("usuarios.id"), nullable=True, index=True)
    exito: Mapped[bool] = mapped_column(Boolean)
    motivo: Mapped[str] = mapped_column(String(60))
    ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    agente: Mapped[str | None] = mapped_column(String(255), nullable=True)


class EventoSeguridad(Base):
    """Registro de auditoría. Será la fuente del SOC (fase 4)."""
    __tablename__ = "eventos_seguridad"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=ahora, index=True)
    severidad: Mapped[Severidad] = mapped_column(Enum(Severidad, name="severidad_lab"), index=True)
    categoria: Mapped[str] = mapped_column(String(40), index=True)
    entorno: Mapped[Entorno] = mapped_column(Enum(Entorno, name="entorno_lab"), default=Entorno.SISTEMA)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("usuarios.id"), nullable=True)
    descripcion: Mapped[str] = mapped_column(Text)
    datos: Mapped[dict | None] = mapped_column(JSON, nullable=True)


# ── Fase 2: telemetría simulada, alertas operacionales y comandos ─────────────

class MuestraTelemetria(Base):
    """Historial de telemetría SIMULADA (una muestra cada pocos segundos reales)."""
    __tablename__ = "telemetria_simulada"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=ahora, index=True)
    t_sim: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    entorno: Mapped[Entorno] = mapped_column(Enum(Entorno, name="entorno_lab"), index=True)
    datos: Mapped[dict] = mapped_column(JSON)


class AlertaOperacional(Base):
    """Alerta de un subsistema al cruzar un umbral (supuesto) de operación."""
    __tablename__ = "alertas_operacionales"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=ahora, index=True)
    t_sim: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    entorno: Mapped[Entorno] = mapped_column(Enum(Entorno, name="entorno_lab"), index=True)
    subsistema: Mapped[str] = mapped_column(String(20), index=True)
    variable: Mapped[str] = mapped_column(String(60))
    nivel: Mapped[str] = mapped_column(String(10))          # AVISO | CRITICO
    valor: Mapped[float] = mapped_column()
    umbral: Mapped[float] = mapped_column()
    mensaje: Mapped[str] = mapped_column(Text)
    activa: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    resuelta: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ComandoSimulado(Base):
    """Comando de la consola del satélite virtual. Nunca sale de este proceso."""
    __tablename__ = "comandos_simulados"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=ahora, index=True)
    entorno: Mapped[Entorno] = mapped_column(Enum(Entorno, name="entorno_lab"))
    usuario_id: Mapped[int | None] = mapped_column(ForeignKey("usuarios.id"), nullable=True)
    comando: Mapped[str] = mapped_column(String(80))
    estado: Mapped[str] = mapped_column(String(12))          # EN_COLA | EJECUTADO | RECHAZADO
    resultado: Mapped[str | None] = mapped_column(String(200), nullable=True)
    ejecutado: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


# ── Fase 3: datos científicos sintéticos, sandbox del Red Team e incidentes ───

class Clasificacion(str, enum.Enum):
    PUBLICO = "PUBLICO"
    INTERNO = "INTERNO"
    RESTRINGIDO = "RESTRINGIDO"
    CONFIDENCIAL = "CONFIDENCIAL"


class ConjuntoCientifico(Base):
    """Conjunto de observación SINTÉTICO. Los originales viven en OPERACIONES;
    el Red Team solo toca copias en SANDBOX_RED (`origen_id` apunta al original)."""
    __tablename__ = "conjuntos_cientificos"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    entorno: Mapped[Entorno] = mapped_column(Enum(Entorno, name="entorno_lab"), index=True)
    codigo: Mapped[str] = mapped_column(String(40), index=True)
    titulo: Mapped[str] = mapped_column(String(160))
    mision: Mapped[str] = mapped_column(String(60))
    capa: Mapped[str] = mapped_column(String(40))
    clasificacion: Mapped[Clasificacion] = mapped_column(Enum(Clasificacion, name="clasificacion_lab"))
    adquirido: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    metadatos: Mapped[dict] = mapped_column(JSON)
    contenido: Mapped[dict] = mapped_column(JSON)          # GeoJSON FeatureCollection
    sha256: Mapped[str] = mapped_column(String(64))        # hash declarado en la ficha (alterable)
    historial: Mapped[list] = mapped_column(JSON)
    origen_id: Mapped[int | None] = mapped_column(ForeignKey("conjuntos_cientificos.id"), nullable=True)


class RegistroIntegridad(Base):
    """Registro de integridad de los originales: hash + firma HMAC con la clave
    del servidor. Solo se escribe al publicar un original; nunca desde el sandbox."""
    __tablename__ = "registro_integridad"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    codigo: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    sha256: Mapped[str] = mapped_column(String(64))
    firma: Mapped[str] = mapped_column(String(64))
    registrado: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=ahora)


class CuentaVirtual(Base):
    """Cuentas de la consola de la estación terrena VIRTUAL del sandbox. No son
    cuentas del laboratorio: no dan acceso a nada fuera del escenario."""
    __tablename__ = "cuentas_virtuales"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    usuario: Mapped[str] = mapped_column(String(40), unique=True)
    descripcion: Mapped[str] = mapped_column(String(120))
    hash_contrasena: Mapped[str] = mapped_column(String(255))
    intentos_fallidos: Mapped[int] = mapped_column(Integer, default=0)
    bloqueada_hasta: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revocada: Mapped[bool] = mapped_column(Boolean, default=False)


class Incidente(Base):
    """Incidente de seguridad abierto por un detector. Fuente del SOC (fase 4)."""
    __tablename__ = "incidentes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    abierto: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=ahora, index=True)
    actualizado: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=ahora)
    escenario: Mapped[str] = mapped_column(String(40), index=True)
    titulo: Mapped[str] = mapped_column(String(200))
    severidad: Mapped[Severidad] = mapped_column(Enum(Severidad, name="severidad_lab"))
    estado: Mapped[str] = mapped_column(String(14), default="DETECTADO")   # DETECTADO | CONTENIDO | RESUELTO
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("usuarios.id"), nullable=True)
    detalle: Mapped[dict] = mapped_column(JSON, default=dict)


class Exfiltracion(Base):
    """Transferencia simulada de un conjunto del sandbox. No se envía ningún byte:
    el progreso se calcula a partir del tiempo y de una tasa supuesta."""
    __tablename__ = "exfiltraciones"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    actor_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id"))
    conjunto_id: Mapped[int] = mapped_column(ForeignKey("conjuntos_cientificos.id"))
    incidente_id: Mapped[int | None] = mapped_column(ForeignKey("incidentes.id"), nullable=True)
    bytes_total: Mapped[int] = mapped_column(Integer)
    tasa_bps: Mapped[int] = mapped_column(Integer)
    inicio: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=ahora)
    estado: Mapped[str] = mapped_column(String(14), default="EN_CURSO")     # EN_CURSO | COMPLETADA | BLOQUEADA
    detectada: Mapped[bool] = mapped_column(Boolean, default=False)
