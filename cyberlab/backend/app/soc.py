"""Security Operations Center: métricas, investigación, respuesta e informes.

Las respuestas del Blue Team actúan sobre el sandbox (donde ocurren los
ataques) y sobre las cuentas del laboratorio; cada una queda en el registro
de seguridad y en el incidente al que responde.
"""
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from . import sandbox
from .ciencia.catalogo import verificar
from .models import (ConjuntoCientifico, CuentaVirtual, Entorno, EventoSeguridad, Exfiltracion, Incidente, Rol, Sesion,
                     Severidad, Usuario, ahora)
from .seguridad import hashear_contrasena, registrar_evento
from .simulacion.motor import Motor

ESTADOS = ["DETECTADO", "INVESTIGANDO", "CONTENIDO", "RESUELTO"]
SB = Entorno.SANDBOX_RED

# Qué categorías de evento del atacante corresponden a cada escenario (para el marcador).
CATEGORIAS = {
    "acceso": {"login_virtual_fallido", "identidad_desconocida", "acceso_cuenta_bloqueada", "login_virtual", "credencial_revocada"},
    "telemetria": {"escritura_telemetria"},
    "exfiltracion": {"transferencia_saliente", "exfiltracion_sin_acceso"},
    "inyeccion": {"comando_malformado", "comando_desconocido", "comando_rechazado", "comando_sin_sesion", "comando_incursion",
                  "comando_inyectado", "comando_privilegiado"},
    "interferencia": {"ruido_rf"},
    "integridad": {"escritura_datos"},
}
NOMBRES = {"acceso": "Unauthorized Access", "telemetria": "Telemetry Manipulation", "exfiltracion": "Data Exfiltration",
           "inyeccion": "Command Injection", "interferencia": "Communication Interference", "integridad": "Data Integrity Attack"}


def _utc(d: datetime | None) -> datetime | None:
    return d if d is None or d.tzinfo else d.replace(tzinfo=timezone.utc)


def _iso(d: datetime | None) -> str | None:
    return _utc(d).isoformat() if d else None


def resumen_incidente(i: Incidente, usuarios: dict[int, str]) -> dict:
    d = i.detalle or {}
    return {"id": i.id, "abierto": _iso(i.abierto), "actualizado": _iso(i.actualizado), "escenario": i.escenario,
            "nombre_escenario": NOMBRES.get(i.escenario, i.escenario), "titulo": i.titulo, "severidad": i.severidad.value,
            "estado": i.estado, "actor": usuarios.get(i.actor_id) if i.actor_id else None,
            "responsable": d.get("responsable"), "hechos": len(d.get("hechos", [])), "acciones": len(d.get("acciones", [])),
            "cerrado": d.get("cerrado")}


def _usuarios(db: Session) -> dict[int, str]:
    return {u.id: u.username for u in db.query(Usuario)}


def resumen(db: Session) -> dict:
    t = ahora()
    hace24 = t - timedelta(hours=24)
    ev = db.query(EventoSeguridad).filter(EventoSeguridad.ts >= hace24).all()
    por_sev = {s.value: 0 for s in Severidad}
    for e in ev:
        por_sev[e.severidad.value] += 1
    incs = db.query(Incidente).all()
    activos = [i for i in incs if i.estado != "RESUELTO"]
    exf = db.query(Exfiltracion).all()
    cuenta = lambda *cats: sum(1 for e in ev if e.categoria in cats)  # noqa: E731
    return {
        "eventos_24h": len(ev), "por_severidad": por_sev,
        "incidentes_activos": len(activos),
        "incidentes_activos_por_severidad": {s.value: sum(1 for i in activos if i.severidad == s) for s in Severidad},
        "incidentes_por_estado": {e: sum(1 for i in incs if i.estado == e) for e in ESTADOS},
        "accesos_fallidos": cuenta("login_fallido", "login_bloqueado", "cuenta_bloqueada", "login_virtual_fallido",
                                   "identidad_desconocida", "acceso_cuenta_bloqueada"),
        "eventos_sospechosos": sum(1 for e in ev if e.severidad in (Severidad.MEDIUM, Severidad.HIGH, Severidad.CRITICAL)),
        "alertas_integridad": cuenta("integridad_fallida", "incidente_integridad"),
        "exfiltracion_bytes": sum(min(x.bytes_total, sandbox.transferido(x)) if x.estado == "EN_CURSO" else
                                  (x.bytes_total if x.estado == "COMPLETADA" else 0) for x in exf),
        "exfiltraciones": len(exf),
        "cambios_configuracion": cuenta("configuracion", "usuario_creado", "usuario_modificado", "sandbox_restablecido"),
        "actividad_usuarios": cuenta("login", "logout"),
        "sesiones_activas": db.query(Sesion).filter_by(revocada=False).count(),
    }


def relacionados(db: Session, i: Incidente) -> list[EventoSeguridad]:
    """Eventos del incidente y actividad del mismo actor en la hora previa."""
    desde = _utc(i.abierto) - timedelta(hours=1)
    q = db.query(EventoSeguridad).filter(EventoSeguridad.ts >= desde).order_by(EventoSeguridad.ts, EventoSeguridad.id).all()
    cats = CATEGORIAS.get(i.escenario, set())
    out = []
    for e in q:
        propio = (e.datos or {}).get("incidente_id") == i.id
        del_actor = i.actor_id is not None and e.actor_id == i.actor_id and (e.categoria in cats or e.entorno == SB)
        if propio or del_actor or e.categoria.startswith("respuesta_") and (e.datos or {}).get("incidente_id") == i.id:
            out.append(e)
    return out[-200:]


def evidencia(db: Session, i: Incidente, sim) -> dict:
    ev: dict = {}
    if i.escenario == "telemetria":
        ev["manipulaciones_activas"] = [{"campo": f"{g}.{c}", "valor": m["valor"]} for (g, c), m in sim.manipulaciones.items()]
        ev["anomalias"] = [a["titulo"] for a in sim.anomalias.values()]
    elif i.escenario == "interferencia":
        ev["interferencia"] = {k: v for k, v in sim.interferencia.items() if k != "actor_id"}
        ev["enlace"] = {k: (sim.publicado or {}).get("enlace", {}).get(k) for k in ("contacto", "estacion", "ebn0_db", "ber", "perdida_paquetes")}
    elif i.escenario == "exfiltracion":
        conj = {c.id: c.codigo for c in db.query(ConjuntoCientifico).filter_by(entorno=SB)}
        ev["transferencias"] = [{"id": x.id, "codigo": conj.get(x.conjunto_id, "?"), "estado": x.estado,
                                 "bytes": x.bytes_total if x.estado == "COMPLETADA" else sandbox.transferido(x),
                                 "bytes_total": x.bytes_total} for x in db.query(Exfiltracion).filter_by(actor_id=i.actor_id)]
    elif i.escenario == "integridad":
        ev["copias"] = [{"codigo": c.codigo, "resultado": verificar(db, c)["resultado"]} for c in
                        db.query(ConjuntoCientifico).filter_by(entorno=SB).order_by(ConjuntoCientifico.codigo)]
    elif i.escenario in ("acceso", "inyeccion"):
        ev["incursion_activa"] = sandbox.INCURSIONES.get(i.actor_id) if i.actor_id else None
        ev["cuentas"] = [{"usuario": c.usuario, "intentos": c.intentos_fallidos, "revocada": c.revocada,
                          "bloqueada": bool(c.bloqueada_hasta and _utc(c.bloqueada_hasta) > ahora())}
                         for c in db.query(CuentaVirtual).order_by(CuentaVirtual.id)]
    return ev


def _anotar(i: Incidente, clave: str, item: dict) -> None:
    d = dict(i.detalle or {})
    d[clave] = [*d.get(clave, []), item][-100:]
    i.detalle = d
    i.actualizado = ahora()


def cambiar_estado(db: Session, i: Incidente, estado: str, analista: Usuario, nota: str | None) -> None:
    if estado not in ESTADOS:
        raise ValueError("estado no válido")
    anterior = i.estado
    i.estado = estado
    d = dict(i.detalle or {})
    d.setdefault("responsable", analista.username)
    if estado == "RESUELTO":
        d["cerrado"] = ahora().isoformat()
    i.detalle = d
    _anotar(i, "notas", {"ts": ahora().isoformat(), "autor": analista.username,
                         "texto": f"Estado {anterior} → {estado}" + (f". {nota}" if nota else "")})
    registrar_evento(db, Severidad.INFO, "incidente_estado", f"{analista.username}: incidente #{i.id} {anterior} → {estado}",
                     actor=analista, entorno=SB, datos={"incidente_id": i.id})


# Escenarios a los que responde cada acción cuando se lanza sin un incidente concreto.
CUBRE = {"cerrar_incursion": ("acceso", "inyeccion", "exfiltracion"), "bloquear_exfiltracion": ("exfiltracion",),
         "revocar_credencial": ("acceso", "inyeccion"), "purgar_manipulacion": ("telemetria",),
         "mitigar_interferencia": ("interferencia",), "restaurar_conjunto": ("integridad",),
         "restaurar_satelite": ("telemetria", "interferencia"), "bloquear_usuario": tuple(), "verificar_integridad": tuple()}

ACCIONES = {
    "cerrar_incursion": "Cerrar la sesión virtual del atacante en la estación",
    "bloquear_exfiltracion": "Bloquear las transferencias salientes en curso",
    "revocar_credencial": "Revocar una cuenta virtual y rotar su contraseña",
    "purgar_manipulacion": "Purgar los valores inyectados en la telemetría",
    "mitigar_interferencia": "Mitigar la interferencia (filtro y cambio de canal)",
    "restaurar_conjunto": "Restaurar un conjunto desde el original",
    "verificar_integridad": "Verificar la integridad de todas las copias",
    "restaurar_satelite": "Restaurar el estado original del satélite del sandbox",
    "bloquear_usuario": "Desactivar la cuenta del laboratorio del atacante (solo admin)",
}


def responder(db: Session, analista: Usuario, accion: str, sim, incidente: Incidente | None = None,
              objetivo: str | None = None) -> dict:
    actor_id = incidente.actor_id if incidente else None
    r: dict = {"accion": accion}
    if accion == "cerrar_incursion":
        if actor_id:
            r["cerradas"] = 1 if sandbox.INCURSIONES.pop(actor_id, None) else 0
        else:
            r["cerradas"] = len(sandbox.INCURSIONES)
            sandbox.INCURSIONES.clear()
    elif accion == "bloquear_exfiltracion":
        q = db.query(Exfiltracion).filter_by(estado="EN_CURSO")
        if actor_id:
            q = q.filter_by(actor_id=actor_id)
        xs = q.all()
        for x in xs:
            x.estado = "BLOQUEADA"
        r["bloqueadas"] = len(xs)
        r["bytes_salvados"] = sum(x.bytes_total - sandbox.transferido(x) for x in xs)
    elif accion == "revocar_credencial":
        cta = db.query(CuentaVirtual).filter_by(usuario=objetivo or "").one_or_none()
        if cta is None:
            raise ValueError("cuenta virtual no encontrada")
        cta.revocada, cta.hash_contrasena = True, hashear_contrasena(secrets.token_urlsafe(18))
        cta.intentos_fallidos, cta.bloqueada_hasta = 0, None
        for uid, inc in list(sandbox.INCURSIONES.items()):
            if inc["cuenta"] == cta.usuario:
                del sandbox.INCURSIONES[uid]
        r["cuenta"] = cta.usuario
    elif accion == "purgar_manipulacion":
        r["purgadas"] = len(sim.manipulaciones)
        sim.manipulaciones.clear()
    elif accion == "mitigar_interferencia":
        r["nivel_previo_db"] = sim.interferencia["nivel_db"]
        sim.interferencia = {"nivel_db": 0.0, "modo": "continuo", "actor_id": None}
    elif accion == "restaurar_conjunto":
        copia = db.query(ConjuntoCientifico).filter_by(entorno=SB, codigo=objetivo or "").one_or_none()
        orig = db.query(ConjuntoCientifico).filter_by(entorno=Entorno.OPERACIONES, codigo=objetivo or "").one_or_none()
        if not copia or not orig:
            raise ValueError("conjunto no encontrado")
        copia.contenido, copia.metadatos, copia.sha256 = orig.contenido, dict(orig.metadatos), orig.sha256
        copia.historial = [*orig.historial, {"nivel": "R", "paso": "Restaurado desde el original", "fecha": ahora().isoformat(),
                                             "operador": analista.username}]
        r["codigo"] = copia.codigo
        r["verificacion"] = verificar(db, copia)["resultado"]
    elif accion == "verificar_integridad":
        r["resultados"] = [{"codigo": c.codigo, "resultado": verificar(db, c)["resultado"]}
                           for c in db.query(ConjuntoCientifico).filter_by(entorno=SB).order_by(ConjuntoCientifico.codigo)]
    elif accion == "restaurar_satelite":
        sim.manipulaciones.clear()
        sim.interferencia = {"nivel_db": 0.0, "modo": "continuo", "actor_id": None}
        sim.anomalias.clear()
        sim.motor = Motor(semilla=1302)        # también vuelve a la configuración base
        sim.umbrales.clear()
        sim.publicado = None
        sim.buffer.clear()
        r["satelite"] = "estado inicial restaurado"
    elif accion == "bloquear_usuario":
        if analista.rol != Rol.ADMINISTRATOR:
            raise PermissionError("Solo el administrador puede desactivar cuentas del laboratorio.")
        u = db.get(Usuario, actor_id) if actor_id else db.query(Usuario).filter_by(username=objetivo or "").one_or_none()
        if u is None or u.id == analista.id:
            raise ValueError("usuario no válido")
        u.activo = False
        n = 0
        for s in db.query(Sesion).filter_by(usuario_id=u.id, revocada=False):
            s.revocada, s.motivo_cierre = True, f"bloqueado por el SOC ({analista.username})"
            n += 1
        sandbox.INCURSIONES.pop(u.id, None)
        r["usuario"], r["sesiones_cerradas"] = u.username, n
    else:
        raise ValueError("acción desconocida")

    texto = f"{analista.username}: {ACCIONES[accion]}" + (f" ({objetivo})" if objetivo else "")
    registrar_evento(db, Severidad.MEDIUM, f"respuesta_{accion}", texto, actor=analista, entorno=SB,
                     datos={"incidente_id": incidente.id if incidente else None, **{k: v for k, v in r.items() if k != "resultados"}})
    afectados = [incidente] if incidente else (
        db.query(Incidente).filter(Incidente.escenario.in_(CUBRE[accion]), Incidente.estado.in_(("DETECTADO", "INVESTIGANDO"))).all()
        if CUBRE[accion] else [])
    for inc in afectados:
        _anotar(inc, "acciones", {"ts": ahora().isoformat(), "autor": analista.username, "accion": accion,
                                  "objetivo": objetivo, "resultado": {k: v for k, v in r.items() if k not in ("accion", "resultados")}})
        if inc.estado in ("DETECTADO", "INVESTIGANDO"):
            cambiar_estado(db, inc, "CONTENIDO", analista, f"Contenido con «{ACCIONES[accion]}»")
    r["incidentes_contenidos"] = [i.id for i in afectados]
    return r


def marcador(db: Session) -> list[dict]:
    """Red Team frente a Blue Team, por escenario."""
    ev = db.query(EventoSeguridad).filter(EventoSeguridad.entorno == SB).order_by(EventoSeguridad.ts).all()
    incs = db.query(Incidente).all()
    out = []
    for esc, cats in CATEGORIAS.items():
        ataques = [e for e in ev if e.categoria in cats and e.actor_id is not None]
        propios = [i for i in incs if i.escenario == esc]
        mttd, mttr = [], []
        for i in propios:
            previos = [e for e in ataques if _utc(e.ts) <= _utc(i.abierto) and (i.actor_id is None or e.actor_id == i.actor_id)]
            if previos:
                mttd.append((_utc(i.abierto) - _utc(previos[0].ts)).total_seconds())
            if i.estado == "RESUELTO" and (i.detalle or {}).get("cerrado"):
                mttr.append((datetime.fromisoformat(i.detalle["cerrado"]) - _utc(i.abierto)).total_seconds())
        out.append({"escenario": esc, "nombre": NOMBRES[esc], "ataques": len(ataques), "detectados": len(propios),
                    "contenidos": sum(1 for i in propios if i.estado in ("CONTENIDO", "RESUELTO")),
                    "resueltos": sum(1 for i in propios if i.estado == "RESUELTO"),
                    "mttd_s": round(sum(mttd) / len(mttd), 1) if mttd else None,
                    "mttr_s": round(sum(mttr) / len(mttr), 1) if mttr else None})
    return out


def _fmt_ts(s: str | None) -> str:
    return datetime.fromisoformat(s).strftime("%Y-%m-%d %H:%M:%S UTC") if s else "—"


def informe_incidente(db: Session, i: Incidente) -> str:
    us = _usuarios(db)
    d = i.detalle or {}
    r = resumen_incidente(i, us)
    lineas = [
        f"# Informe de incidente #{i.id}", "",
        "> STRaND-1 Cybersecurity Lab · entorno simulado. Ningún sistema real fue afectado.", "",
        "| Campo | Valor |", "| --- | --- |",
        f"| Título | {i.titulo} |", f"| Escenario | {r['nombre_escenario']} |", f"| Severidad | {i.severidad.value} |",
        f"| Estado | {i.estado} |", f"| Abierto | {_fmt_ts(r['abierto'])} |", f"| Cerrado | {_fmt_ts(d.get('cerrado'))} |",
        f"| Actor | {r['actor'] or 'desconocido'} |", f"| Responsable | {d.get('responsable') or '—'} |", "",
        "## Cronología de hechos", "",
        *[f"- {_fmt_ts(h['ts'])} — {h['titulo']}" for h in d.get("hechos", [])], "",
        "## Acciones de respuesta", "",
        *([f"- {_fmt_ts(a['ts'])} — **{ACCIONES.get(a['accion'], a['accion'])}** por {a['autor']}"
           + (f" ({a['objetivo']})" if a.get("objetivo") else "") for a in d.get("acciones", [])] or ["- Ninguna."]), "",
        "## Notas del análisis", "",
        *([f"- {_fmt_ts(n['ts'])} — {n['autor']}: {n['texto']}" for n in d.get("notas", [])] or ["- Ninguna."]), "",
        "## Eventos relacionados", "",
        "| Hora | Severidad | Categoría | Descripción |", "| --- | --- | --- | --- |",
        *[f"| {_fmt_ts(_iso(e.ts))} | {e.severidad.value} | {e.categoria} | {e.descripcion.replace('|', '/')} |"
          for e in relacionados(db, i)], "",
        f"_Generado el {_fmt_ts(ahora().isoformat())}._",
    ]
    return "\n".join(lineas)


def informe_global(db: Session) -> str:
    us = _usuarios(db)
    res = resumen(db)
    incs = db.query(Incidente).order_by(Incidente.abierto).all()
    m = marcador(db)
    return "\n".join([
        "# Informe de seguridad · STRaND-1 Cybersecurity Lab", "",
        "> Entorno simulado con fines educativos. Satélite, datos, credenciales y ataques son virtuales.", "",
        "## Resumen (últimas 24 h)", "",
        f"- Eventos registrados: {res['eventos_24h']} (" + ", ".join(f"{k} {v}" for k, v in res["por_severidad"].items()) + ")",
        f"- Incidentes activos: {res['incidentes_activos']} · por estado: " + ", ".join(f"{k} {v}" for k, v in res["incidentes_por_estado"].items()),
        f"- Accesos fallidos: {res['accesos_fallidos']} · alertas de integridad: {res['alertas_integridad']}",
        f"- Datos extraídos (simulado): {res['exfiltracion_bytes']:,} bytes en {res['exfiltraciones']} transferencias",
        f"- Cambios de configuración: {res['cambios_configuracion']}", "",
        "## Red Team frente a Blue Team", "",
        "| Escenario | Acciones del atacante | Detectados | Contenidos | Resueltos | MTTD | MTTR |",
        "| --- | --- | --- | --- | --- | --- | --- |",
        *[f"| {x['nombre']} | {x['ataques']} | {x['detectados']} | {x['contenidos']} | {x['resueltos']} | "
          f"{x['mttd_s'] if x['mttd_s'] is not None else '—'} s | {x['mttr_s'] if x['mttr_s'] is not None else '—'} s |" for x in m], "",
        "## Incidentes", "",
        "| # | Abierto | Escenario | Severidad | Estado | Actor | Título |", "| --- | --- | --- | --- | --- | --- | --- |",
        *[f"| {i.id} | {_fmt_ts(_iso(i.abierto))} | {NOMBRES.get(i.escenario, i.escenario)} | {i.severidad.value} | {i.estado} | "
          f"{us.get(i.actor_id, '—') if i.actor_id else '—'} | {i.titulo.replace('|', '/')} |" for i in incs], "",
        f"_Generado el {_fmt_ts(ahora().isoformat())}._",
    ])
