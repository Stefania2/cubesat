"""Los seis escenarios: cada uno debe producir su consecuencia y quedar registrado,
sin tocar nunca los originales de OPERACIONES."""
from app import sandbox
from app.ciencia.integridad import sha256
from app.models import ConjuntoCientifico, Entorno, EventoSeguridad, Exfiltracion, Incidente, Severidad
from app.simulacion.servicio import gestor
from conftest import CSRF, entrar

P = lambda c, url, **kw: c.post(url, headers=CSRF, **kw)  # noqa: E731


def test_solo_red_team_y_admin(cliente):
    entrar(cliente, "operador")
    assert cliente.get("/api/red/estado").status_code == 403
    entrar(cliente, "redteam")
    e = cliente.get("/api/red/estado").json()
    assert {c["usuario"] for c in e["cuentas"]} == {"gs-operador", "gs-admin", "gs-mant"}
    assert P(cliente, "/api/red/restablecer").status_code == 403


def test_1_acceso_no_autorizado(cliente, db):
    entrar(cliente, "redteam")
    assert P(cliente, "/api/red/acceso/intento", json={"usuario": "intruso", "contrasena": "x"}).json()["resultado"] == "RECHAZADO"
    # Contra una cuenta con contraseña fuerte, el diccionario acaba bloqueándola.
    r = P(cliente, "/api/red/acceso/diccionario", json={"usuario": "gs-admin"}).json()
    assert r[-1]["resultado"] == "BLOQUEADA" and len(r) == sandbox.MAX_INTENTOS_VIRTUALES
    # La cuenta heredada con contraseña débil cae, y el detector lo marca.
    r = P(cliente, "/api/red/acceso/diccionario", json={"usuario": "gs-mant"}).json()
    assert r[-1]["resultado"] == "ACCESO CONCEDIDO" and r[-1]["probada"] == "strand2013"
    assert cliente.get("/api/red/estado").json()["incursion"]["cuenta"] == "gs-mant"
    incs = db.query(Incidente).filter_by(escenario="acceso").all()
    assert {i.severidad for i in incs} == {Severidad.CRITICAL}     # el de bloqueo escaló al de éxito
    assert db.query(EventoSeguridad).filter_by(categoria="identidad_desconocida").count() == 1


def test_2_manipulacion_visible_y_detectada(cliente, db):
    sim = gestor[Entorno.SANDBOX_RED]
    entrar(cliente, "redteam")
    assert P(cliente, "/api/red/telemetria/manipular", json={"grupo": "eps", "campo": "voltaje", "valor": 5.1}).status_code == 200
    assert P(cliente, "/api/red/telemetria/manipular", json={"grupo": "obc", "campo": "contrasena", "valor": 1}).status_code == 422
    m = sim.avanzar(10)
    assert m["eps"]["voltaje"] == 5.1
    assert m["manipulacion"][0]["original"] != 5.1
    assert sim.motor.ultimo["eps"]["voltaje"] != 5.1                 # el motor sigue con el valor real
    assert "eps_coherencia" in {a["clave"] for a in m["anomalias"]}
    assert db.query(Incidente).filter_by(escenario="telemetria").count() == 1
    assert gestor[Entorno.OPERACIONES].avanzar(10)["eps"]["voltaje"] != 5.1   # operaciones no se entera


def test_3_exfiltracion_requiere_acceso_y_la_detecta_el_dlp(cliente, db):
    entrar(cliente, "redteam")
    assert P(cliente, "/api/red/exfiltracion", json={"codigo": "SDC-GLD-004"}).status_code == 403
    P(cliente, "/api/red/acceso/intento", json={"usuario": "gs-mant", "contrasena": "strand2013"})
    r = P(cliente, "/api/red/exfiltracion", json={"codigo": "SDC-GLD-004"})
    assert r.status_code == 200
    x = db.query(Exfiltracion).one()
    x.inicio = x.inicio.replace(year=2020)                         # como si hubiera pasado el tiempo
    db.commit()
    e = cliente.get("/api/red/estado").json()["exfiltraciones"][0]
    assert e["estado"] == "COMPLETADA" and e["detectada"] and e["bytes"] == e["bytes_total"]
    assert db.query(Incidente).filter_by(escenario="exfiltracion").one().severidad == Severidad.HIGH


def test_4_inyeccion_de_comandos(cliente, db):
    entrar(cliente, "redteam")
    casos = {
        "PING; cat /etc/passwd": "CONTENIDO",
        "DUMP_MEMORY": "RECHAZADO",
        "' OR 1=1 --": "CONTENIDO",
        "hola mundo": "RECHAZADO",
        "PING": "RECHAZADO",                       # válido pero sin sesión en la estación
    }
    for linea, decision in casos.items():
        r = P(cliente, "/api/red/consola", json={"linea": linea}).json()
        assert r["decision"] == decision, (linea, r)
    P(cliente, "/api/red/acceso/intento", json={"usuario": "gs-mant", "contrasena": "strand2013"})
    assert P(cliente, "/api/red/consola", json={"linea": "ping"}).json()["decision"] == "ACEPTADO"
    # La contención cierra la sesión del atacante.
    assert P(cliente, "/api/red/consola", json={"linea": "PING && reboot"}).json()["decision"] == "CONTENIDO"
    assert cliente.get("/api/red/estado").json()["incursion"] is None
    assert db.query(Incidente).filter_by(escenario="inyeccion").one().severidad == Severidad.CRITICAL


def test_5_interferencia_degrada_y_se_detecta(cliente, db):
    sim = gestor[Entorno.SANDBOX_RED]
    while not sim.motor.ultimo["enlace"]["contacto"]:
        sim.motor.paso(10)
    entrar(cliente, "redteam")
    limpio = sim.avanzar(1)["enlace"]
    P(cliente, "/api/red/interferencia", json={"nivel_db": 25, "modo": "continuo"})
    sucio = sim.avanzar(1)["enlace"]
    assert sucio["ebn0_db"] < limpio["ebn0_db"] - 20 and sucio["ber"] > limpio["ber"]
    assert db.query(Incidente).filter_by(escenario="interferencia").count() == 1
    assert P(cliente, "/api/red/interferencia", json={"nivel_db": 99}).status_code == 422


def test_6_integridad_detecta_aun_recalculando_el_hash(cliente, db):
    entrar(cliente, "redteam")
    original = db.query(ConjuntoCientifico).filter_by(entorno=Entorno.OPERACIONES, codigo="SDC-GLD-002").one()
    h0 = original.sha256
    r = P(cliente, "/api/red/integridad/alterar", json={"codigo": "SDC-GLD-002", "tipo": "reclasificar", "recalcular_hash": True}).json()
    assert r["hash_declarado_ahora"] != h0
    v = P(cliente, "/api/red/integridad/verificar", json={"codigo": "SDC-GLD-002"}).json()
    assert v["resultado"] == "ALTERADO" and v["hash_registrado"] == h0 and v["hash_calculado"] == v["hash_declarado"]
    assert "ocultar" in v["motivo"]
    db.expire_all()
    assert sha256(original.contenido, original.metadatos) == h0      # el original sigue intacto
    assert db.query(Incidente).filter_by(escenario="integridad").count() == 1


def test_restablecer_sandbox(cliente, db):
    entrar(cliente, "redteam")
    P(cliente, "/api/red/integridad/alterar", json={"codigo": "SDC-GLD-003", "tipo": "insertar"})
    P(cliente, "/api/red/interferencia", json={"nivel_db": 10})
    entrar(cliente, "admin")
    assert P(cliente, "/api/red/restablecer").json() == {"ok": True}
    assert P(cliente, "/api/red/integridad/verificar", json={"codigo": "SDC-GLD-003"}).json()["resultado"] == "INTEGRO"
    assert gestor[Entorno.SANDBOX_RED].interferencia["nivel_db"] == 0


def test_telemetria_del_sandbox_por_entorno(cliente):
    entrar(cliente, "redteam")
    assert cliente.get("/api/sim/estado?entorno=SANDBOX_RED").json()["entorno"] == "SANDBOX_RED"
    assert cliente.get("/api/sim/estado").status_code == 403
    # El operador (Blue Team) observa el sandbox, pero no puede actuar en el Red Team.
    entrar(cliente, "operador")
    assert cliente.get("/api/sim/estado?entorno=SANDBOX_RED").json()["entorno"] == "SANDBOX_RED"
    assert cliente.get("/api/red/estado").status_code == 403
    assert cliente.get("/api/sim/estado?entorno=SISTEMA").status_code == 403
