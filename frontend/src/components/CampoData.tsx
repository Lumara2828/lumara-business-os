import { useEffect, useId, useRef, useState } from "react";
import { hojeIso } from "../lib/formato";

/**
 * Campo de data sempre em DD/MM/AAAA, independente da língua do telemóvel/computador
 * (o campo nativo mostra mm/dd/yyyy em aparelhos em inglês). O valor continua a ser
 * ISO (AAAA-MM-DD), por isso substitui directamente <input type="date">.
 */
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const DIAS = ["S", "T", "Q", "Q", "S", "S", "D"];

type Props = {
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  id?: string;
  min?: string;
  max?: string;
  className?: string;
  required?: boolean;
  disabled?: boolean;
  "aria-label"?: string;
};

const pad = (n: number) => String(n).padStart(2, "0");
const isoDe = (a: number, m: number, d: number) => `${a}-${pad(m + 1)}-${pad(d)}`;
const paraTexto = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

function paraIso(texto: string): string | null {
  const m = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [d, mes, a] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  const data = new Date(a, mes, d);
  if (data.getFullYear() !== a || data.getMonth() !== mes || data.getDate() !== d) return null;
  return isoDe(a, mes, d);
}

/** Insere as barras à medida que se escreve: 1103 → 11/03. */
function mascarar(t: string) {
  const n = t.replace(/\D/g, "").slice(0, 8);
  return [n.slice(0, 2), n.slice(2, 4), n.slice(4)].filter(Boolean).join("/");
}

export default function CampoData({ value, onChange, id, min, max, className = "campo", required, disabled, ...resto }: Props) {
  const [texto, setTexto] = useState(paraTexto(value));
  const [aberto, setAberto] = useState(false);
  const [invalido, setInvalido] = useState(false);
  const base = value || hojeIso();
  const [vista, setVista] = useState({ a: Number(base.slice(0, 4)), m: Number(base.slice(5, 7)) - 1 });
  const ref = useRef<HTMLDivElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const idGerado = useId();
  const idCampo = id ?? idGerado;

  useEffect(() => { setTexto(paraTexto(value)); setInvalido(false); }, [value]);
  // Posição fixa (não fica cortada dentro de janelas com scroll); abre para cima se não couber em baixo.
  useEffect(() => {
    if (!aberto) return;
    const colocar = () => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const altura = caixa.current?.offsetHeight ?? 340, largura = 288;
      const top = r.bottom + 4 + altura > window.innerHeight && r.top - 4 - altura > 0 ? r.top - 4 - altura : r.bottom + 4;
      setPos({ top, left: Math.max(8, Math.min(r.left, window.innerWidth - largura - 8)) });
    };
    colocar();
    const id = requestAnimationFrame(colocar);
    window.addEventListener("scroll", colocar, true);
    window.addEventListener("resize", colocar);
    return () => { cancelAnimationFrame(id); window.removeEventListener("scroll", colocar, true); window.removeEventListener("resize", colocar); };
  }, [aberto]);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", esc); };
  }, [aberto]);

  const foraDosLimites = (iso: string) => (!!min && iso < min) || (!!max && iso > max);
  const escolher = (iso: string) => { setTexto(paraTexto(iso)); setInvalido(false); onChange({ target: { value: iso } }); setAberto(false); };

  const aoEscrever = (t: string) => {
    const m = mascarar(t);
    setTexto(m);
    if (m === "") { setInvalido(false); onChange({ target: { value: "" } }); return; }
    const iso = paraIso(m);
    if (iso && !foraDosLimites(iso)) { setInvalido(false); onChange({ target: { value: iso } }); }
  };
  const aoSair = () => {
    if (texto === "") return;
    const iso = paraIso(texto);
    setInvalido(!iso || foraDosLimites(iso));
  };

  const abrir = () => {
    const b = value || hojeIso();
    setVista({ a: Number(b.slice(0, 4)), m: Number(b.slice(5, 7)) - 1 });
    setAberto(!aberto);
  };
  const mudarMes = (d: number) => setVista(({ a, m }) => { const n = new Date(a, m + d, 1); return { a: n.getFullYear(), m: n.getMonth() }; });

  const primeiro = (new Date(vista.a, vista.m, 1).getDay() + 6) % 7; // segunda-feira primeiro
  const diasNoMes = new Date(vista.a, vista.m + 1, 0).getDate();
  const hoje = hojeIso();
  const celulas = [...Array(primeiro).fill(null), ...Array.from({ length: diasNoMes }, (_, i) => i + 1)];

  return (
    <div className="relative" ref={ref}>
      <div className="flex">
        <input id={idCampo} type="text" inputMode="numeric" placeholder="DD/MM/AAAA" autoComplete="off" maxLength={10}
          className={`${className} !rounded-r-none ${invalido ? "!border-alerta" : ""}`} value={texto} required={required} disabled={disabled}
          aria-invalid={invalido || undefined} aria-label={resto["aria-label"]}
          onChange={(e) => aoEscrever(e.target.value)} onBlur={aoSair} />
        <button type="button" className="shrink-0 rounded-r-xl border border-l-0 border-linho bg-white px-2.5 text-terra-700 hover:bg-areia disabled:opacity-50"
          onClick={abrir} disabled={disabled} aria-label="Escolher no calendário" aria-expanded={aberto}>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M4 5h16v15H4zM4 9h16M8 3v4M16 3v4" /></svg>
        </button>
      </div>
      {invalido && <p className="mt-1 text-xs text-alerta">{paraIso(texto) ? "Data fora do intervalo permitido." : "Data inválida: use DD/MM/AAAA."}</p>}
      {aberto && (
        <div ref={caixa} role="dialog" aria-label="Calendário" style={pos ? { top: pos.top, left: pos.left } : { visibility: "hidden" }}
          className="fixed z-[60] w-72 cartao bg-white p-3 shadow-xl">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" className="btn-fantasma !px-2" onClick={() => mudarMes(-1)} aria-label="Mês anterior">‹</button>
            <p className="text-sm font-medium">{MESES[vista.m]} {vista.a}</p>
            <button type="button" className="btn-fantasma !px-2" onClick={() => mudarMes(1)} aria-label="Mês seguinte">›</button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-terra-500">{DIAS.map((d, i) => <span key={i}>{d}</span>)}</div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {celulas.map((d, i) => {
              if (d === null) return <span key={i} />;
              const iso = isoDe(vista.a, vista.m, d);
              const fora = foraDosLimites(iso);
              return (
                <button type="button" key={i} disabled={fora} onClick={() => escolher(iso)}
                  aria-label={`${pad(d)}/${pad(vista.m + 1)}/${vista.a}`}
                  className={`h-8 rounded-lg text-sm ${iso === value ? "bg-folha-600 text-white" : iso === hoje ? "ring-1 ring-folha-600" : "hover:bg-areia"} disabled:opacity-30 disabled:hover:bg-transparent`}>
                  {d}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex justify-between text-xs">
            {!foraDosLimites(hoje) ? <button type="button" className="text-folha-700 hover:underline" onClick={() => escolher(hoje)}>Hoje</button> : <span />}
            {!required && value && <button type="button" className="text-terra-700 hover:underline" onClick={() => { setTexto(""); onChange({ target: { value: "" } }); setAberto(false); }}>Limpar</button>}
          </div>
        </div>
      )}
    </div>
  );
}
