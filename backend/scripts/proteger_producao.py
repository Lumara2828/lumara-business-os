"""Protecção das contas no arranque em produção. Idempotente; corre antes de o servidor abrir.

1. Cria a conta real de CEO a partir de CEO_NOME, CEO_EMAIL e CEO_PASSWORD_INICIAL (se ainda não
   houver nenhuma CEO real activa). A palavra-passe inicial tem de ser mudada na primeira entrada.
2. Desactiva as contas DEMO que ainda usem a palavra-passe já publicada e termina as suas sessões.
   Contas DEMO cuja palavra-passe já foi mudada não são tocadas.

Uso: python -m scripts.proteger_producao   (só actua com AMBIENTE=producao)
"""
import os

from sqlalchemy import func, select, update

import app.models  # noqa: F401
from app.core.audit import registar
from app.core.config import settings
from app.core.database import SessionLocal
from app.core.security import hash_password, usa_password_publicada, validar_forca_password
from app.core.tempo import agora
from app.modules.equipa.models import Sessao, Utilizador


def criar_ceo_inicial(db, nome: str | None, email: str | None, password: str | None) -> str:
    if db.scalar(select(Utilizador.id).where(Utilizador.funcao == "ceo", Utilizador.is_demo.is_(False),
                                             Utilizador.activo.is_(True)).limit(1)):
        return "Já existe uma conta real de CEO."
    if not (nome and email and password):
        return ("AVISO: não há conta real de CEO. Defina CEO_NOME, CEO_EMAIL e CEO_PASSWORD_INICIAL no servidor "
                "e reinicie.")
    if msg := validar_forca_password(password):
        return f"AVISO: a conta real de CEO não foi criada. {msg}"
    email = email.strip().lower()
    if db.scalar(select(Utilizador.id).where(func.lower(Utilizador.email) == email)):
        return "AVISO: a conta real de CEO não foi criada: já existe uma conta com o email indicado."
    u = Utilizador(nome=nome.strip(), email=email, funcao="ceo", cargo="CEO", password_hash=hash_password(password),
                   deve_mudar_password=True)
    db.add(u)
    db.flush()
    registar(db, utilizador_id=u.id, accao="criar", entidade="utilizador", entidade_id=u.id,
             resumo="Conta real de CEO criada no arranque do servidor")
    db.commit()
    return "Conta real de CEO criada. Retire CEO_PASSWORD_INICIAL do servidor depois da primeira entrada."


def fechar_contas_demo(db) -> int:
    n = 0
    for u in db.scalars(select(Utilizador).where(Utilizador.is_demo.is_(True), Utilizador.activo.is_(True))):
        if not usa_password_publicada(u.password_hash):
            continue
        u.activo = False
        db.execute(update(Sessao).where(Sessao.utilizador_id == u.id, Sessao.revogada_em.is_(None))
                   .values(revogada_em=agora()))
        registar(db, utilizador_id=u.id, accao="desactivar", entidade="utilizador", entidade_id=u.id,
                 resumo=f"Conta de demonstração {u.nome} desactivada: usava uma palavra-passe publicada")
        n += 1
    db.commit()
    return n


def main() -> None:
    if settings.ambiente != "producao":
        print("Protecção das contas: só actua em produção.")
        return
    with SessionLocal() as db:
        print(criar_ceo_inicial(db, os.environ.get("CEO_NOME"), os.environ.get("CEO_EMAIL"),
                                os.environ.get("CEO_PASSWORD_INICIAL")))
        print(f"Contas de demonstração desactivadas agora: {fechar_contas_demo(db)}.")


if __name__ == "__main__":
    main()
