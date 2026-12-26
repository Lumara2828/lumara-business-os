"""Prazos e controlo de qualidade: só lotes aprovados e dentro do prazo se vendem ou usam."""
from datetime import timedelta
from decimal import Decimal

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.core.tempo import hoje
from app.modules.stock.models import Lote
from tests.conftest import aprovar_lotes


def dia(n):
    return (hoje() + timedelta(days=n)).isoformat()


@pytest.fixture
def sab(equipa):
    luisa, _, diana = equipa
    a = diana.post("/stock/artigos", {"codigo": "SAB", "nome": "Sabonete", "categoria": "produto_acabado", "unidade": "un",
                                      "stock_minimo": "5"}).json()
    luisa.post("/vendas/precos", {"artigo_id": a["id"], "preco_kz": "2500"})
    return a


def entrar(p, artigo, qtd, lote, validade=None):
    r = p.post("/stock/movimentos/entrada", {"artigo_id": artigo["id"], "quantidade": str(qtd), "lote_numero": lote, "validade": validade})
    assert r.status_code == 201, r.text
    return r.json()["lote"]["id"]


def expirar(db, lote_id):
    l = db.get(Lote, lote_id)
    l.data_producao, l.validade = hoje() - timedelta(days=30), hoje() - timedelta(days=1)
    db.commit()


def sair(p, artigo, qtd, **k):
    return p.post("/stock/movimentos/saida", {"artigo_id": artigo["id"], "quantidade": str(qtd), **k})


def ver(p, artigo):
    return p.get(f"/stock/artigos/{artigo['id']}").json()


def test_lote_expirado_e_saltado_e_so_sai_como_perda(equipa, sab, db):
    luisa, _, diana = equipa
    velho, novo = entrar(diana, sab, 10, "VELHO", dia(1)), entrar(diana, sab, 4, "NOVO", dia(100))
    aprovar_lotes(luisa, sab["id"])
    expirar(db, velho)
    a = ver(diana, sab)
    assert (Decimal(a["disponivel"]), Decimal(a["bloqueado"]), a["abaixo_minimo"]) == (4, 10, True)
    r = sair(diana, sab, 3)
    assert r.status_code == 201 and [m["lote"]["id"] for m in r.json()] == [novo]
    r = sair(diana, sab, 2)
    assert r.json()["codigo"] == "stock_retido" and "VELHO" in r.json()["mensagem"] and "expirou" in r.json()["mensagem"]
    assert sair(diana, sab, 1, lote_id=velho).json()["codigo"] == "lote_retido"
    assert sair(diana, sab, 1, lote_id=velho, tipo="consumo").json()["codigo"] == "lote_retido"
    assert sair(diana, sab, 10, lote_id=velho, tipo="perda", motivo="Fora de prazo").status_code == 201


def test_lote_que_expira_hoje_ainda_se_vende(equipa, sab):
    luisa, _, diana = equipa
    entrar(diana, sab, 1, "HOJE", dia(0))
    aprovar_lotes(luisa, sab["id"])
    assert sair(diana, sab, 1).status_code == 201


def test_encomenda_nao_usa_lote_expirado_nem_em_quarentena(equipa, sab, db):
    luisa, maira, diana = equipa
    lote = entrar(diana, sab, 10, "L1", dia(10))
    cli = maira.post("/vendas/clientes", {"nome": "Ana Teste"}).json()
    e = maira.post("/vendas/encomendas", {"cliente_id": cli["id"], "canal": "loja", "linhas": [{"artigo_id": sab["id"], "quantidade": "2"}]}).json()
    url = f"/vendas/encomendas/{e['id']}/estado"
    assert maira.post(url, {"estado": "pronta"}).json()["codigo"] == "stock_insuficiente"
    aprovar_lotes(luisa, sab["id"])
    assert maira.post(url, {"estado": "pronta"}).status_code == 200
    expirar(db, lote)  # expira entre a separação e a entrega
    assert maira.post(url, {"estado": "entregue"}).json()["codigo"] == "stock_retido"


def test_producao_cria_quarentena_e_intermedio_retido_nao_se_usa(equipa, sab):
    luisa, _, diana = equipa
    base = diana.post("/stock/artigos", {"codigo": "BASE", "nome": "Base", "categoria": "intermedio", "unidade": "g", "stock_minimo": "0"}).json()
    entrar(diana, base, 1000, "B1", dia(90))
    f = diana.post("/producao/fichas", {"codigo": "FT", "nome": "Sabonete", "produto_id": sab["id"], "rendimento": "10", "validade_dias": 365,
                                        "ingredientes": [{"artigo_id": base["id"], "quantidade": "1000"}]}).json()
    o = diana.post("/producao/ordens", {"ficha_id": f["id"], "quantidade_planeada": "10", "data_inicio": dia(0), "data_prevista": dia(1)}).json()
    url = f"/producao/ordens/{o['id']}/concluir"
    assert diana.post(url, {"quantidade_produzida": "10"}).json()["codigo"] == "materiais_insuficientes"
    aprovar_lotes(luisa, base["id"])
    assert diana.post(url, {"quantidade_produzida": "10"}).status_code == 200
    a = ver(diana, sab)
    assert (Decimal(a["disponivel"]), Decimal(a["em_quarentena"]), a["ruptura"], a["abaixo_minimo"]) == (0, 10, False, False)
    assert a["lotes"][0]["motivo_retido"] == "em quarentena"
    assert any("quarentena" in n["titulo"] for n in luisa.get("/notificacoes").json()["itens"])


def test_regras_de_decisao(equipa, sab):
    luisa, maira, diana = equipa
    url = f"/stock/lotes/{entrar(diana, sab, 10, 'L1', dia(90))}/controlos"
    ok = {"decisao": "aprovado", "aspecto": "Firme", "ph": "9.2", "ph_metodo": "Fitas, solução a 1%"}
    assert maira.post(url, {"observacoes": "x"}).status_code == 403
    assert diana.post(url, {}).json()["codigo"] == "controlo_vazio"
    assert diana.post(url, {"ph": "9"}).json()["codigo"] == "ph_sem_metodo"
    assert diana.post(url, {"ph": "15", "ph_metodo": "Fitas"}).status_code == 400
    assert diana.post(url, {"ph": "9", "ph_metodo": "Fitas", "peso_g": "98.5"}).status_code == 201
    assert diana.post(url, ok).status_code == 403
    assert luisa.post(url, {"decisao": "aprovado", "aspecto": "Firme"}).json()["codigo"] == "controlo_incompleto"
    assert luisa.post(url, ok).status_code == 201
    assert luisa.post(url, ok).json()["codigo"] == "sem_alteracao"
    assert diana.post(url, {"decisao": "rejeitado"}).json()["codigo"] == "motivo_obrigatorio"
    assert diana.post(url, {"decisao": "rejeitado", "observacoes": "Ranço"}).status_code == 201
    assert sair(diana, sab, 1).json()["codigo"] == "stock_retido"
    assert diana.post(url, {"decisao": "quarentena", "observacoes": "Rever"}).status_code == 403
    assert luisa.post(url, {"decisao": "quarentena", "observacoes": "Rever"}).status_code == 201


def test_nao_conformidade_aberta_impede_aprovacao(equipa, sab):
    luisa, _, diana = equipa
    lote = entrar(diana, sab, 10, "L1", dia(90))
    n = diana.post("/producao/nao-conformidades", {"lote_id": lote, "descricao": "Manchas", "gravidade": "media"}).json()
    corpo = {"decisao": "aprovado", "aspecto": "Firme", "ph_nao_aplicavel": True}
    assert luisa.post(f"/stock/lotes/{lote}/controlos", corpo).json()["codigo"] == "nao_conformidade_aberta"
    assert diana.post(f"/producao/nao-conformidades/{n['id']}/resolver", {"accao_correctiva": "Lote inspeccionado"}).status_code == 200
    assert luisa.post(f"/stock/lotes/{lote}/controlos", corpo).status_code == 201


def test_lote_expirado_nao_se_aprova_e_controlos_sao_imutaveis(equipa, sab, db):
    luisa, _, diana = equipa
    lote = entrar(diana, sab, 10, "L1", dia(90))
    diana.post(f"/stock/lotes/{lote}/controlos", {"aspecto": "Firme"})
    expirar(db, lote)
    r = luisa.post(f"/stock/lotes/{lote}/controlos", {"decisao": "aprovado", "aspecto": "Firme", "ph_nao_aplicavel": True})
    assert r.json()["codigo"] == "lote_expirado"
    assert len(luisa.get(f"/stock/lotes/{lote}/rastreabilidade").json()["controlos"]) == 1
    with pytest.raises(DBAPIError):
        db.execute(text("DELETE FROM controlos_qualidade"))
    db.rollback()


def test_materia_prima_entra_aprovada(equipa):
    _, _, diana = equipa
    mp = diana.post("/stock/artigos", {"codigo": "MP", "nome": "Óleo", "categoria": "materia_prima", "unidade": "ml", "stock_minimo": "0"}).json()
    entrar(diana, mp, 100, "O1", dia(5))
    assert Decimal(ver(diana, mp)["disponivel"]) == 100
