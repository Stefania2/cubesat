"""Administración: usuarios, sesiones, historial de accesos y registro de seguridad.
Solo el perfil ADMINISTRATOR."""
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from ..db import obtener_db
from ..deps import requiere_rol
from ..esquemas import (AccesoPublico, CambioUsuario, EventoPublico, NuevoUsuario, SesionPublica,
                        UsuarioPublico)
from ..models import Acceso, EventoSeguridad, Rol, Sesion, Severidad, Usuario
from ..seguridad import hashear_contrasena, registrar_evento, validar_politica

router = APIRouter(prefix="/api/admin", tags=["administración"])
solo_admin = requiere_rol(Rol.ADMINISTRATOR)


def _sesion_publica(s: Sesion) -> SesionPublica:
    return SesionPublica(id=s.id, usuario_id=s.usuario_id, username=s.usuario.username, rol=s.usuario.rol,
                         creada=s.creada, expira=s.expira, ultima_actividad=s.ultima_actividad, ip=s.ip,
                         agente=s.agente, revocada=s.revocada, motivo_cierre=s.motivo_cierre)


def _cerrar_sesiones(db: Session, usuario_id: int, motivo: str) -> int:
    abiertas = db.query(Sesion).filter_by(usuario_id=usuario_id, revocada=False).all()
    for s in abiertas:
        s.revocada, s.motivo_cierre = True, motivo
    return len(abiertas)


@router.get("/usuarios", response_model=list[UsuarioPublico])
def usuarios(_: Usuario = Depends(solo_admin), db: Session = Depends(obtener_db)):
    return db.query(Usuario).order_by(Usuario.id).all()


@router.post("/usuarios", response_model=UsuarioPublico, status_code=201)
def crear_usuario(datos: NuevoUsuario, admin: Usuario = Depends(solo_admin), db: Session = Depends(obtener_db)):
    if db.query(Usuario).filter_by(username=datos.username).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "Ese nombre de usuario ya existe.")
    if (motivo := validar_politica(datos.contrasena)):
        raise HTTPException(422, motivo)
    u = Usuario(username=datos.username, nombre=datos.nombre, rol=datos.rol,
                hash_contrasena=hashear_contrasena(datos.contrasena))
    db.add(u)
    db.flush()
    registrar_evento(db, Severidad.MEDIUM, "usuario_creado",
                     f"{admin.username} creó la cuenta {u.username} ({u.rol.value})", actor=admin,
                     datos={"usuario_id": u.id})
    db.commit()
    return u


@router.patch("/usuarios/{usuario_id}", response_model=UsuarioPublico)
def cambiar_usuario(usuario_id: int, datos: CambioUsuario, request: Request,
                    admin: Usuario = Depends(solo_admin), db: Session = Depends(obtener_db)):
    u = db.get(Usuario, usuario_id)
    if u is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Usuario no encontrado.")
    if u.id == admin.id and (datos.activo is False or (datos.rol and datos.rol != Rol.ADMINISTRATOR)):
        raise HTTPException(status.HTTP_400_BAD_REQUEST,
                            "No puedes desactivarte ni quitarte el rol de administrador a ti mismo.")
    cambios: list[str] = []
    if datos.nombre is not None and datos.nombre != u.nombre:
        u.nombre = datos.nombre
        cambios.append("nombre")
    if datos.rol is not None and datos.rol != u.rol:
        cambios.append(f"rol {u.rol.value}→{datos.rol.value}")
        u.rol = datos.rol
        _cerrar_sesiones(db, u.id, "cambio de rol")
    if datos.activo is not None and datos.activo != u.activo:
        u.activo = datos.activo
        cambios.append("activada" if datos.activo else "desactivada")
        if not datos.activo:
            _cerrar_sesiones(db, u.id, "cuenta desactivada")
    if datos.contrasena is not None:
        if (motivo := validar_politica(datos.contrasena)):
            raise HTTPException(422, motivo)
        u.hash_contrasena = hashear_contrasena(datos.contrasena)
        cambios.append("contraseña restablecida")
        _cerrar_sesiones(db, u.id, "contraseña restablecida")
    if datos.desbloquear and (u.bloqueado_hasta or u.intentos_fallidos):
        u.bloqueado_hasta, u.intentos_fallidos = None, 0
        cambios.append("desbloqueada")
    if cambios:
        registrar_evento(db, Severidad.MEDIUM, "usuario_modificado",
                         f"{admin.username} modificó {u.username}: {', '.join(cambios)}", actor=admin,
                         datos={"usuario_id": u.id, "cambios": cambios})
    db.commit()
    return u


@router.get("/sesiones", response_model=list[SesionPublica])
def sesiones(activas: bool = True, _: Usuario = Depends(solo_admin), db: Session = Depends(obtener_db)):
    q = db.query(Sesion)
    if activas:
        q = q.filter_by(revocada=False)
    return [_sesion_publica(s) for s in q.order_by(Sesion.creada.desc(), Sesion.id.desc()).limit(200)]


@router.post("/sesiones/{sesion_id}/revocar", response_model=SesionPublica)
def revocar(sesion_id: int, admin: Usuario = Depends(solo_admin), db: Session = Depends(obtener_db)):
    s = db.get(Sesion, sesion_id)
    if s is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Sesión no encontrada.")
    if not s.revocada:
        s.revocada, s.motivo_cierre = True, f"revocada por {admin.username}"
        registrar_evento(db, Severidad.MEDIUM, "sesion_revocada",
                         f"{admin.username} revocó la sesión #{s.id} de {s.usuario.username}", actor=admin,
                         datos={"sesion_id": s.id})
        db.commit()
    return _sesion_publica(s)


@router.get("/accesos", response_model=list[AccesoPublico])
def accesos(solo_fallidos: bool = False, limite: int = Query(200, ge=1, le=1000),
            _: Usuario = Depends(solo_admin), db: Session = Depends(obtener_db)):
    q = db.query(Acceso)
    if solo_fallidos:
        q = q.filter_by(exito=False)
    return q.order_by(Acceso.ts.desc(), Acceso.id.desc()).limit(limite).all()


@router.get("/eventos", response_model=list[EventoPublico])
def eventos(limite: int = Query(200, ge=1, le=1000), _: Usuario = Depends(solo_admin),
            db: Session = Depends(obtener_db)):
    return db.query(EventoSeguridad).order_by(EventoSeguridad.ts.desc(), EventoSeguridad.id.desc()).limit(limite).all()
