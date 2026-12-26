"""Contas de demonstração em produção e criação da primeira CEO real."""
import os
import subprocess
import sys

from sqlalchemy import select

from app.core.security import PASSWORDS_PUBLICADAS, hash_password, verificar_password
from app.modules.auditoria.models import RegistoActividade
from app.modules.equipa.models import Utilizador
from scripts.proteger_producao import criar_ceo_inicial, fechar_contas_demo

PUBLICADA = PASSWORDS_PUBLICADAS[0]


def _demo(db, email, password, is_demo=True):
    u = Utilizador(nome="Conta", email=email, funcao="ceo", is_demo=is_demo, password_hash=hash_password(password))
    db.add(u)
    db.commit()
    return u


def _entrar(api, email, password):
    return api.post("/auth/login", json={"email": email, "password": password})


def test_conta_demo_com_password_publicada_e_fechada_com_as_sessoes(api, db):
    exposta = _demo(db, "exposta@demo.ao", PUBLICADA)
    mudada = _demo(db, "mudada@demo.ao", "Outra-Senha-2027")
    h = {"Authorization": "Bearer " + _entrar(api, exposta.email, PUBLICADA).json()["token"]}
    assert api.get("/auth/me", headers=h).status_code == 200

    assert fechar_contas_demo(db) == 1
    assert api.get("/auth/me", headers=h).status_code == 401
    assert _entrar(api, exposta.email, PUBLICADA).status_code == 401
    assert _entrar(api, mudada.email, "Outra-Senha-2027").status_code == 200
    assert db.scalar(select(RegistoActividade).where(RegistoActividade.accao == "desactivar",
                                                     RegistoActividade.entidade_id == str(exposta.id)))
    assert fechar_contas_demo(db) == 0


def test_cria_ceo_real_uma_so_vez(api, db):
    _demo(db, "ceo@demo.ao", "Outra-Senha-2027")
    assert "AVISO" in criar_ceo_inicial(db, None, None, None)
    assert "AVISO" in criar_ceo_inicial(db, "Luisa", "ceo@lumara.ao", "fraca")
    assert "AVISO" in criar_ceo_inicial(db, "Luisa", "ceo@lumara.ao", PUBLICADA)
    assert "AVISO" in criar_ceo_inicial(db, "Luisa", "CEO@demo.ao", "Senha-Inicial-2027")
    assert "criada" in criar_ceo_inicial(db, "Luisa", "CEO@Lumara.ao ", "Senha-Inicial-2027")
    r = _entrar(api, "ceo@lumara.ao", "Senha-Inicial-2027").json()["utilizador"]
    assert r["funcao"] == "ceo" and r["deve_mudar_password"] is True
    # Um novo arranque não cria outra conta nem muda a palavra-passe.
    assert "Já existe" in criar_ceo_inicial(db, "Luisa", "outra@lumara.ao", "Senha-Diferente-2027")
    u = db.scalar(select(Utilizador).where(Utilizador.email == "ceo@lumara.ao"))
    assert verificar_password("Senha-Inicial-2027", u.password_hash)
    assert db.scalar(select(Utilizador).where(Utilizador.email == "outra@lumara.ao")) is None


def test_password_publicada_e_recusada(equipa):
    luisa, maira, _ = equipa
    r = luisa.post(f"/equipa/utilizadores/{maira.id}/redefinir-password", {"password_nova": PUBLICADA})
    assert r.status_code == 400 and "publicada" in r.json()["mensagem"]


def _correr(*args):
    env = {**os.environ, "AMBIENTE": "producao"}
    return subprocess.run([sys.executable, *args], env=env, capture_output=True, text=True, timeout=60)


def test_seed_demo_recusado_em_producao(db):
    r = _correr("-m", "scripts.seed_demo")
    assert r.returncode != 0 and "produção" in r.stderr
    assert db.scalar(select(Utilizador)) is None


def test_descricao_da_api_escondida_em_producao():
    r = _correr("-c", "from app.main import app; print(app.openapi_url, app.docs_url)")
    assert r.stdout.strip() == "None None", r.stderr
