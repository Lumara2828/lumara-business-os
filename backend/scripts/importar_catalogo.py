"""Importa o catálogo real (matérias-primas, embalagens, produtos, fichas técnicas, custos e preços)
a partir de um ficheiro JSON PRIVADO, através da própria API — com login da CEO, auditoria e validações.

As receitas e os custos da Lumara são confidenciais: o ficheiro de dados NUNCA entra no repositório.
Este script só contém a lógica.

Uso:
    LUMARA_SENHA=... python -m scripts.importar_catalogo catalogo.json --url https://.../api --email ceo@...
    (sem LUMARA_SENHA, a senha é pedida no terminal; --simular mostra o que faria sem gravar nada)

Idempotente: artigos e fichas são procurados pelo código. Um artigo existente só tem o custo actualizado;
uma ficha existente é actualizada (se já tiver ordens, a API cria uma nova versão); um preço só é gravado
se for diferente do actual.

Formato do JSON:
{
  "artigos": [{"codigo", "nome", "categoria", "unidade", "custo_unitario"?, "stock_minimo"?, "descricao"?}],
  "fichas":  [{"codigo", "nome", "produto", "rendimento", "tempo_producao_min"?, "validade_dias"?,
               "mao_obra_lote_kz"?, "outros_custos_unidade_kz"?, "ingredientes": [[codigo, quantidade], ...]}],
  "precos":  [{"produto", "preco_kz", "motivo"?}]
}
"""
import argparse
import getpass
import json
import os
import sys
import urllib.error
import urllib.request
from decimal import Decimal


class Api:
    def __init__(self, url: str, simular: bool):
        self.url, self.token, self.simular = url.rstrip("/"), None, simular

    def pedido(self, metodo: str, caminho: str, corpo=None, escrita=False):
        if escrita and self.simular:
            print(f"   (simulação) {metodo} {caminho}")
            return {}
        dados = None if corpo is None else json.dumps(corpo, default=str).encode()
        req = urllib.request.Request(self.url + caminho, data=dados, method=metodo,
                                     headers={"Content-Type": "application/json",
                                              **({"Authorization": f"Bearer {self.token}"} if self.token else {})})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                texto = r.read().decode()
                return json.loads(texto) if texto else None
        except urllib.error.HTTPError as e:
            raise SystemExit(f"Erro {e.code} em {metodo} {caminho}: {e.read().decode()[:500]}") from None


def dec(v) -> Decimal:
    return Decimal(str(v))


def _igual(existe: dict, corpo: dict) -> bool:
    """A ficha no sistema já corresponde ao ficheiro? (evita versões e registos de auditoria desnecessários)"""
    if any(existe.get(k) != corpo[k] for k in ("nome", "tempo_producao_min", "validade_dias", "instrucoes", "requisitos_qualidade")):
        return False
    if existe["produto"]["id"] != corpo["produto_id"] or dec(existe["rendimento"]) != dec(corpo["rendimento"]):
        return False
    return sorted((i["artigo"]["id"], dec(i["quantidade"])) for i in existe["ingredientes"]) == \
        sorted((i["artigo_id"], dec(i["quantidade"])) for i in corpo["ingredientes"])


def importar(api: Api, dados: dict) -> None:
    artigos = {a["codigo"].lower(): a for a in api.pedido("GET", "/stock/artigos?incluir_inactivos=true")}
    print("Artigos:")
    for a in dados.get("artigos", []):
        existe = artigos.get(a["codigo"].lower())
        corpo = {"codigo": a["codigo"], "nome": a["nome"], "categoria": a["categoria"], "unidade": a["unidade"],
                 "stock_minimo": str(a.get("stock_minimo", 0)), "controla_lotes": a.get("controla_lotes", True),
                 "descricao": a.get("descricao"), "activo": True,
                 "custo_unitario": None if a.get("custo_unitario") is None else str(dec(a["custo_unitario"]).quantize(Decimal("0.0001")))}
        if existe is None:
            print(f" + {a['codigo']} {a['nome']}")
            novo = api.pedido("POST", "/stock/artigos", corpo, escrita=True)
            artigos[a["codigo"].lower()] = novo or {"id": f"<{a['codigo']}>", **corpo}
        elif corpo["custo_unitario"] is not None and (existe.get("custo_unitario") is None
                                                       or dec(existe["custo_unitario"]) != dec(corpo["custo_unitario"])):
            print(f" ~ {a['codigo']}: custo {existe.get('custo_unitario')} → {corpo['custo_unitario']}")
            mant = {k: existe.get(k) for k in ("codigo", "nome", "categoria", "unidade", "stock_minimo", "controla_lotes",
                                                "descricao", "activo", "margem_alvo_pct", "kit_limite")}
            mant["fornecedor_id"] = (existe.get("fornecedor") or {}).get("id")
            api.pedido("PUT", f"/stock/artigos/{existe['id']}", {**mant, "custo_unitario": corpo["custo_unitario"]}, escrita=True)
        else:
            print(f" = {a['codigo']} (sem alterações)")

    def aid(codigo: str) -> str:
        a = artigos.get(codigo.lower())
        if a is None:
            raise SystemExit(f"Artigo «{codigo}» não existe nem está no ficheiro.")
        return a["id"]

    fichas = {}
    for f in api.pedido("GET", "/producao/fichas"):
        fichas[f["codigo"].lower()] = f
    custos_actuais = {c["ficha_id"]: c for c in api.pedido("GET", "/financas/custos-produtos")["produtos"]}
    print("Fichas técnicas:")
    for f in dados.get("fichas", []):
        corpo = {"codigo": f["codigo"], "nome": f["nome"], "produto_id": aid(f["produto"]), "rendimento": str(f["rendimento"]),
                 "tempo_producao_min": f.get("tempo_producao_min"), "validade_dias": f.get("validade_dias"),
                 "instrucoes": f.get("instrucoes"), "requisitos_qualidade": f.get("requisitos_qualidade"), "activa": True,
                 "ingredientes": [{"artigo_id": aid(c), "quantidade": str(q)} for c, q in f["ingredientes"]]}
        existe = fichas.get(f["codigo"].lower())
        if existe is None:
            print(f" + {f['codigo']} {f['nome']}")
            res = api.pedido("POST", "/producao/fichas", corpo, escrita=True)
        elif _igual(existe, corpo):
            print(f" = {f['codigo']} (sem alterações)")
            res = existe
        else:
            print(f" ~ {f['codigo']} (actualizada; se já tiver ordens, fica uma nova versão)")
            res = api.pedido("PUT", f"/producao/fichas/{existe['id']}", corpo, escrita=True)
        custos = {k: str(f[k]) for k in ("mao_obra_lote_kz", "outros_custos_unidade_kz")
                  if f.get(k) is not None and (res is not existe or custos_actuais.get(res["id"], {}).get(k) is None
                                               or dec(custos_actuais[res["id"]][k]) != dec(f[k]))}
        if custos and res:
            print(f"   custos: {custos}")
            api.pedido("PUT", f"/financas/custos-produtos/{res['id']}", custos, escrita=True)

    print("Preços:")
    actuais = {p["artigo"]["id"]: p.get("preco_kz") for p in api.pedido("GET", "/vendas/precos")}
    for p in dados.get("precos", []):
        i = aid(p["produto"])
        if actuais.get(i) is not None and dec(actuais[i]) == dec(p["preco_kz"]):
            print(f" = {p['produto']} {p['preco_kz']} (já em vigor)")
            continue
        print(f" ~ {p['produto']}: {actuais.get(i)} → {p['preco_kz']}")
        api.pedido("POST", "/vendas/precos", {"artigo_id": i, "preco_kz": str(p["preco_kz"]), "motivo": p.get("motivo")}, escrita=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("ficheiro")
    ap.add_argument("--url", required=True, help="endereço da API, p. ex. https://exemplo.onrender.com/api")
    ap.add_argument("--email", required=True)
    ap.add_argument("--simular", action="store_true")
    a = ap.parse_args()
    with open(a.ficheiro, encoding="utf-8") as fh:
        dados = json.load(fh)
    api = Api(a.url, a.simular)
    senha = os.environ.get("LUMARA_SENHA") or getpass.getpass("Senha da CEO: ")
    api.token = api.pedido("POST", "/auth/login", {"email": a.email, "password": senha})["token"]
    importar(api, dados)
    print("Concluído." if not a.simular else "Simulação concluída: nada foi gravado.")


if __name__ == "__main__":
    sys.exit(main())
