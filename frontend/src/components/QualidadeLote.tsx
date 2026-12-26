import { useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { ControloQualidade, EstadoQualidade, Lote } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { fDataHora, fQtd } from "../lib/formato";
import { mensagemErro } from "../lib/useDados";
import { useToast } from "./Toast";

const COR: Record<EstadoQualidade, string> = {
  quarentena: "bg-amber-100 text-aviso", aprovado: "bg-folha-50 text-folha-700", rejeitado: "bg-alerta text-white",
};

export function QualidadeBadge({ lote }: { lote: Lote }) {
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${COR[lote.estado_qualidade]}`}>{lote.estado_qualidade_rotulo}</span>;
}

const VAZIO = { ph: "", ph_metodo: "", ph_nao_aplicavel: false, aspecto: "", peso_g: "", observacoes: "" };

/** Estado de qualidade do lote, histórico de controlos e registo de um novo controlo. Só a CEO aprova. */
export function QualidadeLote({ lote, controlos, aoMudar }: { lote: Lote; controlos: ControloQualidade[]; aoMudar: () => void }) {
  const { pode } = useAuth();
  const toast = useToast();
  const [aberto, setAberto] = useState(false);
  const [f, setF] = useState(VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const aprova = pode("qualidade.aprovar");
  const estado = lote.estado_qualidade;
  const m = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));

  const guardar = async (decisao: EstadoQualidade | null) => {
    setOcupado(true); setErro(null);
    try {
      await api.post(`/stock/lotes/${lote.id}/controlos`, { decisao, ph: f.ph_nao_aplicavel || f.ph === "" ? null : f.ph.replace(",", "."),
        ph_metodo: f.ph_nao_aplicavel ? null : f.ph_metodo || null, ph_nao_aplicavel: f.ph_nao_aplicavel, aspecto: f.aspecto || null,
        peso_g: f.peso_g === "" ? null : f.peso_g.replace(",", "."), observacoes: f.observacoes || null });
      toast(decisao === "aprovado" ? "Lote aprovado." : decisao === "rejeitado" ? "Lote rejeitado." : decisao ? "Lote em quarentena." : "Medição registada.");
      setF(VAZIO); setAberto(false); aoMudar();
    } catch (e) { setErro(mensagemErro(e)); } finally { setOcupado(false); }
  };

  return (
    <section>
      <div className="flex flex-wrap items-center gap-2 mb-1">
        <h3 className="font-serif text-lg">Qualidade</h3><QualidadeBadge lote={lote} /><span className="flex-1" />
        {pode("producao.ordens") && !aberto && <button className="btn-secundario" onClick={() => setAberto(true)}>Registar controlo</button>}
      </div>
      {lote.motivo_retido && <p className="text-alerta mb-2">Não pode ser vendido nem usado: {lote.motivo_retido}.</p>}
      {aberto && (
        <form className="rounded-xl border border-folha-300 bg-folha-50 p-4 grid sm:grid-cols-2 gap-3 mb-3" noValidate
          onSubmit={(e: FormEvent) => { e.preventDefault(); guardar(null); }}>
          <div><label className="rotulo" htmlFor="cq-ph">pH</label>
            <input id="cq-ph" inputMode="decimal" className="campo" disabled={f.ph_nao_aplicavel} value={f.ph} onChange={(e) => m("ph", e.target.value)} />
            <label className="mt-1 flex items-center gap-2 text-xs"><input type="checkbox" className="accent-folha-600" checked={f.ph_nao_aplicavel}
              onChange={(e) => m("ph_nao_aplicavel", e.target.checked)} />Não se aplica (ex.: óleos)</label></div>
          <div><label className="rotulo" htmlFor="cq-metodo">Como mediu o pH</label>
            <input id="cq-metodo" className="campo" placeholder="Ex.: fitas, solução a 1%" disabled={f.ph_nao_aplicavel} value={f.ph_metodo} onChange={(e) => m("ph_metodo", e.target.value)} /></div>
          <div><label className="rotulo" htmlFor="cq-aspecto">Aspecto (cor, cheiro, textura)</label>
            <input id="cq-aspecto" className="campo" value={f.aspecto} onChange={(e) => m("aspecto", e.target.value)} /></div>
          <div><label className="rotulo" htmlFor="cq-peso">Peso de uma unidade (g)</label>
            <input id="cq-peso" inputMode="decimal" className="campo" value={f.peso_g} onChange={(e) => m("peso_g", e.target.value)} /></div>
          <div className="sm:col-span-2"><label className="rotulo" htmlFor="cq-obs">Observações (obrigatórias para rejeitar ou pôr em quarentena)</label>
            <textarea id="cq-obs" rows={2} className="campo" value={f.observacoes} onChange={(e) => m("observacoes", e.target.value)} /></div>
          {!aprova && <p className="sm:col-span-2 text-xs text-terra-700">A aprovação é feita pela CEO.</p>}
          {erro && <p className="sm:col-span-2 text-alerta" role="alert">{erro}</p>}
          <div className="sm:col-span-2 flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-fantasma" onClick={() => setAberto(false)}>Fechar</button>
            {estado !== "rejeitado" && <button type="button" className="btn-secundario text-alerta" disabled={ocupado} onClick={() => guardar("rejeitado")}>Rejeitar</button>}
            {estado !== "quarentena" && (estado === "aprovado" || aprova) &&
              <button type="button" className="btn-secundario" disabled={ocupado} onClick={() => guardar("quarentena")}>Pôr em quarentena</button>}
            <button className="btn-secundario" disabled={ocupado}>Guardar só a medição</button>
            {aprova && estado !== "aprovado" && <button type="button" className="btn-primario" disabled={ocupado} onClick={() => guardar("aprovado")}>Aprovar</button>}
          </div>
        </form>
      )}
      {!controlos.length ? <p className="text-terra-700">Sem controlos registados.</p> : (
        <ul className="divide-y divide-linho/60">{controlos.map((c) => (
          <li key={c.id} className="py-2">
            <p><b>{c.decisao_rotulo ?? "Medição"}</b> <span className="text-xs text-terra-700">· {fDataHora(c.criado_em)} · {c.registado_por}</span></p>
            <p className="text-terra-700">{[c.ph !== null ? `pH ${fQtd(c.ph)}${c.ph_metodo ? ` (${c.ph_metodo})` : ""}` : c.ph_nao_aplicavel ? "pH não se aplica" : "",
              c.peso_g !== null ? `${fQtd(c.peso_g, "g")} por unidade` : "", c.aspecto, c.observacoes].filter(Boolean).join(" · ")}</p>
          </li>))}</ul>
      )}
    </section>
  );
}
