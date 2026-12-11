"""Inicio y cierre de sesión."""
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from ..config import ajustes
from ..db import obtener_db
from ..deps import ip_de, usuario_actual
from ..esquemas import AccesoPublico, Credenciales, UsuarioPublico, Yo
from ..models import Acceso, Sesion, Severidad, Usuario, ahora
from ..seguridad import (abrir_sesion, esta_bloqueado, hash_token, registrar_acceso, registrar_evento,
                         verificar_contrasena, verificar_relleno)

router = APIRouter(prefix="/api/auth", tags=["autenticación"])

# Un único mensaje para todos los fallos: no revela si el usuario existe.
FALLO = "Usuario o contraseña incorrectos."


@router.post("/login", response_model=Yo)
def login(datos: Credenciales, request: Request, response: Response, db: Session = Depends(obtener_db)):
    ip, agente = ip_de(request), request.headers.get("user-agent")
    username = datos.username.strip().lower()
    u = db.query(Usuario).filter_by(username=username).one_or_none()

    if u is None:
        verificar_relleno(datos.contrasena)
        registrar_acceso(db, username, None, False, "usuario_inexistente", ip, agente)
        registrar_evento(db, Severidad.LOW, "login_fallido", f"Intento con usuario inexistente «{username}»",
                         datos={"ip": ip})
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, FALLO)

    if esta_bloqueado(u):
        verificar_relleno(datos.contrasena)
        registrar_acceso(db, username, u, False, "cuenta_bloqueada", ip, agente)
        registrar_evento(db, Severidad.MEDIUM, "login_bloqueado", f"Intento sobre la cuenta bloqueada {username}",
                         actor=u, datos={"ip": ip})
        db.commit()
        raise HTTPException(status.HTTP_423_LOCKED,
                            "Cuenta bloqueada temporalmente por intentos fallidos. Inténtalo más tarde.")

    if not verificar_contrasena(datos.contrasena, u.hash_contrasena):
        u.intentos_fallidos += 1
        registrar_acceso(db, username, u, False, "contrasena_incorrecta", ip, agente)
        if u.intentos_fallidos >= ajustes.max_intentos:
            u.bloqueado_hasta = ahora() + timedelta(minutes=ajustes.bloqueo_minutos)
            registrar_evento(db, Severidad.HIGH, "cuenta_bloqueada",
                             f"{username}: {u.intentos_fallidos} intentos fallidos; bloqueada "
                             f"{ajustes.bloqueo_minutos} min", actor=u, datos={"ip": ip})
        else:
            registrar_evento(db, Severidad.LOW, "login_fallido", f"Contraseña incorrecta para {username}",
                             actor=u, datos={"ip": ip, "intentos": u.intentos_fallidos})
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, FALLO)

    if not u.activo:
        registrar_acceso(db, username, u, False, "cuenta_desactivada", ip, agente)
        registrar_evento(db, Severidad.MEDIUM, "login_fallido", f"Intento sobre la cuenta desactivada {username}",
                         actor=u, datos={"ip": ip})
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, FALLO)

    u.intentos_fallidos, u.bloqueado_hasta, u.ultimo_acceso = 0, None, ahora()
    token = abrir_sesion(db, u, ip, agente)
    registrar_acceso(db, username, u, True, "ok", ip, agente)
    registrar_evento(db, Severidad.INFO, "login", f"{username} inició sesión como {u.rol.value}", actor=u,
                     datos={"ip": ip})
    db.commit()

    response.set_cookie(ajustes.cookie_nombre, token, httponly=True, samesite="strict",
                        secure=ajustes.cookie_segura, max_age=ajustes.sesion_minutos * 60, path="/")
    s = db.query(Sesion).filter_by(token_hash=hash_token(token)).one()
    return Yo(usuario=UsuarioPublico.model_validate(u), sesion_id=s.id, sesion_expira=s.expira)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, u: Usuario = Depends(usuario_actual),
           db: Session = Depends(obtener_db)):
    s = db.get(Sesion, request.state.sesion_id)
    s.revocada, s.motivo_cierre = True, "cierre por el usuario"
    registrar_evento(db, Severidad.INFO, "logout", f"{u.username} cerró sesión", actor=u)
    db.commit()
    response.delete_cookie(ajustes.cookie_nombre, path="/")


@router.get("/yo", response_model=Yo)
def yo(request: Request, u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_db)):
    s = db.get(Sesion, request.state.sesion_id)
    return Yo(usuario=UsuarioPublico.model_validate(u), sesion_id=s.id, sesion_expira=s.expira)


@router.get("/mis-accesos", response_model=list[AccesoPublico])
def mis_accesos(u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_db)):
    """Historial de accesos de la propia cuenta (todos los perfiles)."""
    return db.query(Acceso).filter_by(usuario_id=u.id).order_by(Acceso.ts.desc(), Acceso.id.desc()).limit(50).all()
