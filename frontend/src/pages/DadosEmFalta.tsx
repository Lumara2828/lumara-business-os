import { Link } from "react-router-dom";
import { api } from "../api/client";
import { Carregando, ErroCaixa, Vazio } from "../components/ui";
import { pl } from "../lib/formato";
import { useDados } from "../lib/useDados";

interface Grupo { chave: string; titulo: string; porque: string; onde: string; ligacao: string; total: number; itens: string[] }

/** Melhoria nº 34: o que falta registar para os números do painel ficarem completos. */
export default function DadosEmFalta() {
  const { dados, erro, recarregar } = useDados(() => api.get<{ grupos: Grupo[]; total: number }>("/dados-em-falta"));
  if (erro) return <ErroCaixa texto={erro} aoTentar={recarregar} />;
  if (!dados) return <Carregando />;
  return (
    <div className="space-y-5">
      <div>
        <h1 className="titulo-pagina">Dados em falta</h1>
        <p className="text-sm text-terra-700">O que falta registar para que preços, margens, resultado e avisos fiquem completos. Cada ponto resolvido desaparece desta lista.</p>
      </div>
      {!dados.grupos.length ? <Vazio titulo="Nada em falta" texto="Todos os dados necessários estão registados." /> : (
        <div className="grid lg:grid-cols-2 gap-4">
          {dados.grupos.map((g) => (
            <section key={g.chave} className="cartao p-4 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-serif text-lg leading-tight">{g.titulo}</h2>
                <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-terra-700">{g.total}</span>
              </div>
              <p className="text-sm text-terra-700">{g.porque}</p>
              <ul className="list-disc pl-5 text-sm">
                {g.itens.slice(0, 8).map((x) => <li key={x}>{x.replace(/^\[DEMO\] /, "")}</li>)}
                {g.total > 8 && <li className="list-none -ml-5 text-terra-700">… e {pl(g.total - 8, "outro", "outros")}</li>}
              </ul>
              <p className="text-sm">Onde resolver: <Link to={g.ligacao} className="text-folha-700 underline">{g.onde}</Link></p>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
