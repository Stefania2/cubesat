"""Dependencias de FastAPI: sesión actual, control de roles y protección CSRF."""
from collections.abc import Callable

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from .config import ajustes
from .db import obtener_db
from .models import Entorno, Rol, Severidad, Usuario
from .seguridad import registrar_evento, sesion_valida

CABECERA_CSRF = "X-Lab-Solicitud"


def ip_de(request: Request) -> str | None:
    return request.client.host if request.client else None


def usuario_actual(request: Request, db: Session = Depends(obtener_db)) -> Usuario:
    s = sesion_valida(db, request.cookies.get(ajustes.cookie_nombre))
    if s is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sesión no válida o caducada.")
    # Toda petición que cambia estado debe traer la cabecera propia del cliente:
    # un formulario de otro sitio no puede añadirla (defensa CSRF junto a SameSite).
    if request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get(CABECERA_CSRF) != "1":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Falta la cabecera de solicitud del laboratorio.")
    request.state.sesion_id = s.id
    return s.usuario


def requiere_rol(*roles: Rol) -> Callable[..., Usuario]:
    def _dep(request: Request, u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_db)) -> Usuario:
        if u.rol not in roles:
            registrar_evento(db, Severidad.MEDIUM, "acceso_denegado",
                             f"{u.username} ({u.rol.value}) intentó usar {request.method} {request.url.path}",
                             actor=u, entorno=Entorno.SISTEMA, datos={"ruta": request.url.path})
            db.commit()
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Tu perfil no tiene permiso para esta acción.")
        return u
    return _dep
