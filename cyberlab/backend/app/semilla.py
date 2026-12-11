"""Usuarios de demostración, uno por perfil.

Se crean solo si la tabla de usuarios está vacía. Las contraseñas se generan al
azar en cada instalación y se escriben en `backend/.credenciales_demo.txt`
(ignorado por git, permisos 600): nunca hay contraseñas fijas en el código.
"""
import os
import secrets
import string

from sqlalchemy.orm import Session

from .config import ajustes
from .models import Rol, Severidad, Usuario
from .seguridad import hashear_contrasena, registrar_evento

DEMO = [
    ("admin", "Administración del laboratorio", Rol.ADMINISTRATOR),
    ("operador", "Operación del satélite virtual", Rol.SATELLITE_OPERATOR),
    ("redteam", "Equipo rojo (entorno aislado)", Rol.RED_TEAM),
]


def _contrasena() -> str:
    # 14 caracteres con mayúscula, minúscula y dígito garantizados.
    abc = string.ascii_letters + string.digits
    while True:
        c = "".join(secrets.choice(abc) for _ in range(14))
        if any(x.islower() for x in c) and any(x.isupper() for x in c) and any(x.isdigit() for x in c):
            return c


def sembrar(db: Session) -> list[tuple[str, str, Rol]] | None:
    if not ajustes.sembrar_demo or db.query(Usuario).first():
        return None
    creadas = []
    for username, nombre, rol in DEMO:
        c = _contrasena()
        db.add(Usuario(username=username, nombre=nombre, rol=rol, hash_contrasena=hashear_contrasena(c)))
        creadas.append((username, c, rol))
    registrar_evento(db, Severidad.INFO, "instalacion", "Laboratorio inicializado con 3 cuentas de demostración")
    db.commit()

    ruta = ajustes.archivo_credenciales
    texto = "Credenciales de demostración del STRaND-1 Cybersecurity Lab (solo uso local)\n\n" + "".join(
        f"{rol.value:20} usuario: {u:10} contraseña: {c}\n" for u, c, rol in creadas)
    fd = os.open(ruta, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(texto)
    return creadas
