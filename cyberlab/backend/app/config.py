"""Configuración del laboratorio, leída del entorno o de `backend/.env`.

Todo es local: el laboratorio no se conecta con ningún satélite, estación ni
servicio externo. Ver `cyberlab/README.md`.
"""
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

RAIZ_BACKEND = Path(__file__).resolve().parents[1]


class Ajustes(BaseSettings):
    model_config = SettingsConfigDict(env_file=RAIZ_BACKEND / ".env", env_prefix="LAB_", extra="ignore")

    # Base propia del laboratorio: nunca la de la plataforma de telemetría.
    database_url: str = "postgresql+psycopg://strand:strand@localhost:5432/cyberlab"

    # Sesiones
    sesion_minutos: int = 480          # vida máxima de una sesión
    inactividad_minutos: int = 60      # se cierra si no se usa en este tiempo
    cookie_nombre: str = "lab_sesion"
    cookie_segura: bool = False        # True detrás de HTTPS

    # Bloqueo tras intentos fallidos (por cuenta)
    max_intentos: int = 5
    bloqueo_minutos: int = 5

    # Usuarios de demostración: se crean solo si la tabla de usuarios está vacía.
    # Sus contraseñas se generan al azar y se escriben en este archivo (ignorado por git).
    archivo_credenciales: Path = RAIZ_BACKEND / ".credenciales_demo.txt"
    sembrar_demo: bool = True

    # Clave HMAC del registro de integridad de los datos científicos (se genera sola).
    archivo_clave_integridad: Path = RAIZ_BACKEND / ".clave_integridad"

    # El ciclo de simulación en segundo plano (las pruebas lo desactivan y avanzan a mano).
    simulacion_activa: bool = True

    cors_origenes: list[str] = ["http://localhost:5180", "http://127.0.0.1:5180"]


ajustes = Ajustes()
