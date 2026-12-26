// Teste ponta-a-ponta (requer API em :8000 com dados DEMO e o Vite em :5173).
// Uso: node e2e/fluxo.mjs [pasta-capturas]
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import assert from "node:assert/strict";

const BASE = process.env.E2E_URL ?? "http://localhost:5173";
const PASTA = process.argv[2] ?? "e2e/capturas";
const PW = process.env.DEMO_PASSWORD;
if (!PW) throw new Error("Defina DEMO_PASSWORD (a mesma usada no seed_demo).");
const browser = await chromium.launch();
const erros = [];

async function sessao(email, viewport = { width: 1440, height: 900 }, locale = "pt-PT") {
  const ctx = await browser.newContext({ viewport, locale });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => erros.push(`${email}: ${e.message}`));
  p.on("console", (m) => m.type() === "error" && !m.text().includes("401") && erros.push(`${email}: ${m.text()}`));
  await p.goto(BASE);
  await p.fill("#email", email);
  await p.fill("#password", PW);
  await p.click("button:has-text('Entrar')");
  await p.waitForSelector("main");
  return p;
}
const foto = (p, n) => p.screenshot({ path: `${PASTA}/${n}.png`, fullPage: true });
// nº 30: o menu está agrupado; abre o grupo se a ligação estiver escondida.
async function menu(p, nome) {
  const abrirMenu = p.locator("button[aria-label='Abrir menu']");
  if (await abrirMenu.isVisible()) { await abrirMenu.click(); await p.waitForTimeout(300); }
  const ligacao = p.locator("nav a", { hasText: nome }).first();
  for (let i = 0; i < 6 && !(await ligacao.isVisible()); i++) {
    const fechado = p.locator("nav button[aria-expanded='false']").first();
    if (!(await fechado.count())) break;
    await fechado.click();
  }
  await ligacao.click();
}

// --- CEO ---
const luisa = await sessao("luisa@demo.lumara.ao");
await luisa.waitForSelector("text=Como está a Lumara?");
await foto(luisa, "01-painel-ceo");
await menu(luisa, "Tarefas");
await luisa.waitForSelector("section[aria-label='Bloqueada']");
await foto(luisa, "02-kanban");
await luisa.click("role=tab[name='Lista']");
await luisa.waitForSelector("table");
await foto(luisa, "03-lista");
await luisa.click("role=tab[name='Calendário']");
await luisa.waitForSelector("text=Segunda");
await foto(luisa, "04-calendario");
await luisa.click("role=tab[name='Kanban']");

// Criar e delegar uma tarefa à Maira, com aprovação
await luisa.click("text=+ Nova tarefa");
await luisa.fill("#t-titulo", "E2E: legenda para publicação de óleo corporal");
// nº 35: os campos de data escrevem-se em DD/MM/AAAA (o valor interno continua ISO).
const dataPt = (dias) => { const d = new Date(Date.now() + dias * 86400000); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`; };
const amanha = dataPt(2);
await luisa.fill("#t-prazo", amanha);
const opcaoMaira = await luisa.locator("#t-resp option", { hasText: "Maira" }).getAttribute("value");
await luisa.selectOption("#t-resp", opcaoMaira);
await luisa.check("text=Requer aprovação da CEO");
await luisa.click("button:has-text('Criar tarefa')");
await luisa.waitForSelector("role=dialog >> text=E2E: legenda");
await foto(luisa, "05-detalhe-tarefa");
await luisa.keyboard.press("Escape");

await menu(luisa, "Central de Excepções");
await luisa.waitForSelector("text=Tarefas bloqueadas");
await foto(luisa, "06-excepcoes");
await menu(luisa, "Rotina semanal");
await luisa.click("role=tab[name='Sexta · Revisão']");
await luisa.waitForSelector("text=Relatório semanal de execução");
await foto(luisa, "07-relatorio-semanal");
await menu(luisa, "Responsabilidades");
await luisa.waitForSelector("text=Matriz de decisões");
await foto(luisa, "08-responsabilidades");

// --- Marketing ---
const maira = await sessao("maira@demo.lumara.ao", { width: 390, height: 844 });
await maira.waitForSelector("text=Olá, Maira");
await foto(maira, "09-painel-maira-telemovel");
assert.equal(await maira.locator("text=Central de Excepções").count(), 0, "Maira não deve ver a Central de Excepções");
await maira.goto(`${BASE}/excepcoes`);
await maira.waitForSelector("text=Olá, Maira"); // redireccionada
await maira.goto(`${BASE}/tarefas`);
await maira.waitForSelector("text=As suas tarefas");
await maira.waitForSelector("section button p.font-medium");
const titulos = await maira.locator("section button p.font-medium").allTextContents();
assert.ok(titulos.length > 0 && !titulos.some((t) => t.includes("sabonetes")), "Maira só vê as suas tarefas");
await maira.click("text=E2E: legenda para publicação");
await maira.waitForSelector("role=dialog");
await maira.click("role=dialog >> button:has-text('Começar')"); // nº 26: acção principal em destaque
await maira.waitForSelector("text=Tarefa iniciada.");
await maira.click("role=dialog >> button:has-text('Submeter para aprovação')");
await maira.fill("role=dialog >> textarea[placeholder='Comentário (opcional)']", "Legenda pronta para revisão.");
await maira.click("role=dialog >> button:has-text('Confirmar')");
await maira.waitForSelector("role=dialog", { state: "detached" }); // a janela fecha depois de decidir
await maira.waitForSelector("text=Estado actualizado.");
await foto(maira, "10-maira-submete");

// --- CEO aprova a partir do painel ---
await luisa.goto(`${BASE}/`);
await luisa.waitForSelector("text=A aguardar a sua aprovação");
await foto(luisa, "10b-painel-a-aprovar");
const aAprovar = luisa.locator("section", { hasText: "A aguardar a sua aprovação" }).locator("li", { hasText: "E2E: legenda para publicação" });
const antes = await aAprovar.count();
await aAprovar.last().locator("button:has-text('Abrir e decidir')").click();
await luisa.waitForSelector("role=dialog >> button:has-text('Aprovar')");
await luisa.click("role=dialog >> button:has-text('Aprovar')");
await luisa.click("role=dialog >> button:has-text('Confirmar')");
await luisa.waitForSelector("role=dialog", { state: "detached" });
await luisa.waitForSelector("text=Trabalho aprovado.");
await luisa.waitForFunction((n) => [...document.querySelectorAll("li")].filter((l) => l.textContent.includes("E2E: legenda para publicação") && l.querySelector("button")).length === n - 1, antes);
await luisa.goto(`${BASE}/tarefas`);
await luisa.click("role=tab[name='Lista']");
await luisa.uncheck("text=Ocultar concluídas");
await luisa.fill("input[aria-label='Pesquisar']", "E2E: legenda");
await luisa.locator("table tr", { hasText: "Concluída" }).filter({ hasText: "E2E: legenda" }).first().click();
await luisa.waitForSelector("role=dialog >> text=Concluída");
await luisa.click("role=dialog >> role=tab[name='Histórico']");
await luisa.waitForSelector("text=Aprovou");
await foto(luisa, "11-aprovada-historico");

// --- Produção: comunicar ocorrência ---
const diana = await sessao("diana@demo.lumara.ao", { width: 820, height: 1180 });
await menu(diana, "Ocorrências");
await diana.click("text=+ Comunicar");
await diana.fill("#o-tit", "E2E: óleo de rícino abaixo do mínimo");
await diana.fill("#o-desc", "Restam 2 litros.");
await diana.click("role=dialog >> button:has-text('Comunicar')");
await diana.waitForSelector("text=E2E: óleo de rícino");
await foto(diana, "12-ocorrencias-tablet");

await luisa.goto(`${BASE}/`);
await luisa.click("button[aria-label^='Notificações']");
await luisa.waitForSelector("text=E2E: óleo de rícino");
await foto(luisa, "13-notificacoes");

// --- Melhoria nº 6: instruções passo a passo dentro da tarefa ---
await diana.goto(`${BASE}/tarefas`);
await diana.click("role=tab[name='Lista']");
await diana.locator("text=Produzir 20 un.").first().click();
await diana.waitForSelector("role=dialog >> text=Instruções passo a passo");
await diana.waitForSelector("role=dialog >> text=Lotes a usar");
await foto(diana, "32-instrucoes-na-tarefa");
await diana.click("role=dialog >> button:has-text('Li e vou cumprir estas regras')");
await diana.waitForSelector("role=dialog >> text=Leitura confirmada");
for (const cb of await diana.locator("role=dialog >> section[aria-label='Instruções da tarefa'] input[type=checkbox]").all()) await cb.check();
await diana.click("role=dialog >> button:has-text('Registar checklist')");
await diana.waitForSelector("role=dialog >> text=completa ✓");
await foto(diana, "33-checklist-na-tarefa");
await diana.keyboard.press("Escape");
// Sem a leitura confirmada a ordem não começaria; agora começa.

// --- Fase 2: produção e stock ---
await diana.goto(`${BASE}/producao`);
await diana.waitForSelector("text=Ordens de produção");
await foto(diana, "14-producao");
await diana.click("text=Óleo fortalecedor de unhas 30 ml >> nth=0");
await diana.waitForSelector("role=dialog >> text=Materiais necessários");
await diana.click("role=dialog >> button:has-text('Iniciar')");
await diana.waitForSelector("role=dialog >> text=Em curso");
await diana.click("role=dialog >> button:has-text('Concluir e registar lote')");
await diana.fill("#op-prod", "19");
await diana.click("role=dialog >> button:has-text('Confirmar conclusão')");
await diana.waitForSelector("role=dialog >> text=Rastreabilidade do lote");
await diana.click("role=dialog >> button:has-text('Rastreabilidade do lote')");
await diana.waitForSelector("text=Origem: OP-");
await foto(diana, "15-rastreabilidade");
await diana.keyboard.press("Escape");
await diana.keyboard.press("Escape");
await diana.goto(`${BASE}/stock`);
await diana.waitForSelector("text=Stock e inventário");
assert.equal(await diana.locator("th:has-text('Valor')").count(), 0, "Diana não vê valores do stock");
await diana.click("role=tab[name='Relatórios']");
await diana.waitForSelector("text=a comprar");
assert.equal(await diana.locator("text=Valor do inventário").count(), 0);
await foto(diana, "16-stock-relatorios");
await diana.click("text=+ Entrada");
await diana.selectOption("#mv-artigo", { label: await diana.locator("#mv-artigo option", { hasText: "Frasco âmbar" }).textContent() });
await diana.fill("#mv-qtd", "100");
await diana.click("role=dialog >> button:has-text('Registar')");
await diana.waitForSelector("text=Entrada registada");

await luisa.goto(`${BASE}/stock`);
await luisa.click("role=tab[name='Relatórios']");
await luisa.waitForSelector("text=Valor do inventário");
await luisa.goto(`${BASE}/`);
await luisa.waitForSelector("text=Estado da produção");
await foto(luisa, "17-painel-ceo-fase2");

await maira.goto(`${BASE}/stock`);
await maira.waitForSelector("text=Stock e inventário");
assert.equal(await maira.locator("button:has-text('+ Entrada')").count(), 0, "Maira só consulta o stock");

// --- Fase 3: marketing ---
const XLSX = process.env.E2E_XLSX;
await maira.goto(`${BASE}/marketing`);
await maira.waitForSelector("text=Marketing e conteúdos");
await maira.click("role=tab[name='Importar Excel']");
await maira.setInputFiles("input[type=file][accept='.xlsx,.xlsm']", XLSX);
await maira.waitForSelector("text=Pré-visualização");
await foto(maira, "18-importar-excel");
await maira.click("button:has-text('Importar linhas válidas')");
await maira.waitForSelector("text=Importação concluída");
assert.ok(await maira.locator("text=2 conteúdos criados").count() === 1, "Importa as 2 linhas válidas");
await maira.click("button:has-text('Ver no calendário')");
await maira.click("role=tab[name='Fluxo de trabalho']");
await maira.click("text=E2E: ingredientes naturais explicados");
await maira.waitForSelector("role=dialog");
await maira.fill("#ct-texto", "Conhece os ingredientes que usamos e porquê. Guarda este post. 🌿");
await maira.click("role=dialog >> button:has-text('Guardar')");
await maira.waitForSelector("text=Guardado.");
await maira.click("role=dialog >> role=tab[name='Assistente IA']");
await maira.waitForSelector("text=Assistente de IA não configurado");
await maira.click("role=dialog >> role=tab[name='Conteúdo']");
await maira.click("role=dialog >> button:has-text('Submeter para aprovação')");
await maira.waitForSelector("role=dialog >> text=Revisão");
await maira.keyboard.press("Escape");

await luisa.goto(`${BASE}/marketing`);
await luisa.waitForSelector("text=a aguardar a sua aprovação");
await luisa.click("role=tab[name='Fluxo de trabalho']");
await foto(luisa, "19-marketing-fluxo");
await luisa.click("text=E2E: ingredientes naturais explicados");
luisa.once("dialog", (d) => d.accept("Muito bom"));
await luisa.click("role=dialog >> button:has-text('Aprovar publicação')");
await luisa.waitForSelector("role=dialog >> text=Aprovado");
await luisa.keyboard.press("Escape");
await luisa.click("role=tab[name='Calendário']");
await foto(luisa, "20-marketing-calendario");
await luisa.click("role=tab[name='Integrações']");
await luisa.waitForSelector("text=Nenhuma integração é simulada");
assert.equal(await diana.locator("nav >> text=Marketing").count(), 0, "Diana não vê o marketing");

// --- Fase 4: vendas e eventos ---
await maira.goto(`${BASE}/vendas`);
await maira.waitForSelector("text=Vendas e clientes");
await maira.click("button:has-text('+ Encomenda')");
await maira.selectOption("#enc-cli", { label: await maira.locator("#enc-cli option", { hasText: "Cliente B (DEMO)" }).textContent() });
const optUnhas = await maira.locator("select[aria-label='Produto 1'] option", { hasText: "fortalecedor" }).textContent();
await maira.selectOption("select[aria-label='Produto 1']", { label: optUnhas });
await maira.fill("input[aria-label='Quantidade']", "2");
await maira.click("role=dialog >> button:has-text('Criar encomenda')");
await maira.waitForSelector("role=dialog >> text=Recebida");
const codigoEnc = (await maira.locator("role=dialog >> h2").first().textContent()).split(" · ")[0];
await foto(maira, "21-encomenda-telemovel");
await maira.keyboard.press("Escape");

await diana.goto(`${BASE}/vendas`);
await diana.waitForSelector(`text=${codigoEnc}`);
assert.equal(await diana.locator("text=Kz").count(), 0, "Diana não vê valores das encomendas");
await diana.click(`text=${codigoEnc}`);
await diana.click("role=dialog >> button:has-text('Marcar como pronta')");
await diana.waitForSelector("role=dialog >> text=Pronta");
diana.once("dialog", (d) => d.accept());
await diana.click("role=dialog >> button:has-text('Marcar como entregue')");
await diana.waitForSelector("role=dialog >> text=Lotes entregues");
await diana.keyboard.press("Escape");

await maira.reload();
await maira.selectOption("select[aria-label='Filtro']", "por_pagar");
await maira.click(`text=${codigoEnc}`);
await maira.click("role=dialog >> button:has-text('Registar pagamento')");
await maira.click("role=dialog >> button:has-text('Registar') >> nth=-1");
await maira.waitForSelector("role=dialog >> text=Pagamentos");
await maira.keyboard.press("Escape");

await maira.goto(`${BASE}/eventos`);
await maira.click("text=Feira de artesanato");
await maira.click("role=dialog >> button:has-text('Registar venda no evento')");
const opt2 = await maira.locator("select[aria-label='Produto 1'] >> nth=-1 >> option", { hasText: "fortalecedor" }).textContent();
await maira.locator("select[aria-label='Produto 1']").last().selectOption({ label: opt2 });
await maira.click("button:has-text('Registar venda') >> nth=-1");
await maira.waitForSelector("text=Vendas registadas");

await luisa.goto(`${BASE}/vendas`);
await luisa.click("role=tab[name='Relatórios']");
await luisa.waitForSelector("text=Contas a receber");
await foto(luisa, "22-vendas-relatorios");
await luisa.goto(`${BASE}/eventos`);
await luisa.click("text=Feira de artesanato");
await luisa.waitForSelector("text=Resultado do evento");
await foto(luisa, "23-evento");
await luisa.keyboard.press("Escape");
await luisa.goto(`${BASE}/`);
await luisa.waitForSelector("text=Facturação (entregues)");
await foto(luisa, "24-painel-ceo-fase4");

// --- Fase 5: finanças e procedimentos ---
await diana.goto(`${BASE}/financas`);
await diana.waitForSelector("text=Propostas de despesa");
await diana.click("button:has-text('+ Propor despesa')");
await diana.selectOption("#l-cat", { label: "Matérias-primas" });
await diana.fill("#l-desc", "E2E: óleo de rícino 2 L");
await diana.fill("#l-valor", "8000");
await diana.click("role=dialog >> button:has-text('Propor')");
await diana.waitForSelector("text=E2E: óleo de rícino 2 L");
await diana.goto(`${BASE}/procedimentos`);
await diana.click("text=Contagem semanal");
await diana.click("role=dialog >> button:has-text('Executar checklist')");
for (const cb of await diana.locator("role=dialog >> .bg-folha-50 input[type=checkbox]").all()) await cb.check();
await diana.click("role=dialog >> button:has-text('Registar') >> nth=-1");
await diana.waitForSelector("role=dialog >> text=Execuções registadas");
await foto(diana, "25-procedimento-tablet");
await diana.keyboard.press("Escape");

await luisa.goto(`${BASE}/excepcoes`);
await luisa.waitForSelector("text=Proposta");
await luisa.goto(`${BASE}/financas`);
await luisa.click("role=tab[name='Despesas e receitas']");
await luisa.click("text=E2E: óleo de rícino 2 L");
await luisa.click("role=dialog >> button:has-text('Aprovar')");
await luisa.waitForSelector("role=dialog >> text=Aprovada");
await luisa.keyboard.press("Escape");
await luisa.click("role=tab[name='Resultados']");
await luisa.waitForSelector("text=Demonstração de resultados");
await foto(luisa, "26-financas-resultados");
await luisa.click("role=tab[name='Custos por produto']");
await luisa.waitForSelector("text=Margem-alvo geral");
await foto(luisa, "27-custos-produto");
assert.equal(await maira.goto(`${BASE}/financas`).then(() => maira.locator("text=Finanças e rentabilidade").count()), 0, "Maira não vê as finanças");

// --- Fase 6: assistente, relatório mensal, automações ---
await diana.goto(`${BASE}/assistente`);
await diana.click("text=O que devo produzir esta semana?");
await diana.waitForSelector("section >> text=O que produzir");
await foto(diana, "28-assistente-producao");
assert.equal(await diana.locator("text=Resultado do mês").count(), 0, "Diana não tem consultas financeiras");
await luisa.goto(`${BASE}/assistente`);
await luisa.click("button:has-text('Clientes inactivas')");
await luisa.waitForSelector("text=sem compras há mais de");
await foto(luisa, "29-assistente-clientes");
await menu(luisa, "Relatório mensal");
await luisa.waitForSelector("text=Destaques");
await foto(luisa, "30-relatorio-mensal");
await menu(luisa, "Automações");
await luisa.click("button:has-text('Executar agora')");
await luisa.waitForSelector("text=Automações executadas.");
await foto(luisa, "31-automacoes");
assert.equal(await maira.goto(`${BASE}/relatorio`).then(() => maira.locator("text=Destaques").count()), 0, "Maira não vê o relatório mensal");

// --- Melhoria nº 19: agenda de reuniões ---
await luisa.goto(`${BASE}/agenda`);
await luisa.click("button:has-text('+ Nova reunião')");
await luisa.fill("#r-tit", "E2E: planeamento semanal");
await luisa.fill("#r-local", "Atelier");
for (const n of ["Maira", "Diana"]) await luisa.locator("role=dialog >> label", { hasText: n }).locator("input").check();
await luisa.fill("#r-ot", "1. Encomendas da semana\n2. Produção\n3. Conteúdos");
await luisa.click("role=dialog >> button:has-text('Marcar')");
await luisa.waitForSelector("text=Reunião marcada.");
await luisa.locator("li", { hasText: "E2E: planeamento semanal" }).first().click();
await luisa.click("role=dialog >> button:has-text('Registar acta')");
await luisa.fill("#r-acta", "Revimos as encomendas e a produção da semana.");
await luisa.click("role=dialog >> button:has-text('+ Decisão')");
await luisa.fill("role=dialog >> input[placeholder='Decisão']", "E2E: encomendar frascos âmbar");
await luisa.selectOption("role=dialog >> select[aria-label='Responsável']", { label: "Diana (DEMO)" });
await luisa.fill("role=dialog >> input[aria-label='Prazo']", dataPt(3));
await foto(luisa, "37-acta-reuniao");
await luisa.click("role=dialog >> button:has-text('Guardar acta')");
await luisa.waitForSelector("text=Acta registada.");
await foto(luisa, "38-agenda");
await diana.goto(`${BASE}/`);
await diana.waitForSelector("text=Próximas reuniões").catch(() => {});

// --- Melhoria nº 20: a minha função ---
await luisa.goto(`${BASE}/a-minha-funcao`);
await luisa.waitForSelector("text=Funções da equipa >> nth=-1");
const optDiana = await luisa.locator("select[aria-label='Pessoa'] option", { hasText: "Diana" }).getAttribute("value");
await luisa.selectOption("select[aria-label='Pessoa']", optDiana);
await luisa.waitForSelector("text=Rascunho — só a CEO vê");
await luisa.click("button:has-text('Aprovar')");
await luisa.waitForSelector("text=Descrição aprovada.");
await diana.goto(`${BASE}/a-minha-funcao`);
await diana.waitForSelector("text=Produzir as bases e os seus derivados >> nth=0");
await diana.waitForSelector("text=No sistema não pode");
await foto(diana, "34-a-minha-funcao");

// --- Melhoria nº 1: ausências e substituições ---
await diana.goto(`${BASE}/ausencias`);
await diana.click("button:has-text('+ Pedir ausência')");
const optMaira = await diana.locator("#a-sub option", { hasText: "Maira" }).getAttribute("value");
await diana.selectOption("#a-sub", optMaira);
await diana.selectOption("#a-mot", "doenca");
await diana.click("role=dialog >> button:has-text('Enviar pedido')");
await diana.waitForSelector("text=A aguardar decisão");
await luisa.goto(`${BASE}/ausencias`);
await luisa.locator("tr", { hasText: "Diana" }).locator("button:has-text('Decidir')").first().click();
await luisa.check("role=dialog >> input[type=checkbox]");
await luisa.click("role=dialog >> button:text-is('Aprovar')");
await luisa.waitForSelector("text=Ausentes hoje");
await foto(luisa, "35-ausencias-ceo");
await maira.goto(`${BASE}/ausencias`);
await maira.waitForSelector("text=Está a substituir");
await foto(maira, "36-substituta-telemovel");
luisa.once("dialog", (d) => d.accept());
await luisa.locator("tr", { hasText: "Em curso" }).locator("button:has-text('Terminar')").first().click();
await luisa.waitForSelector("text=Ausência cancelada.");

// --- Melhorias nº 7–10 e 12: custos, margem-alvo e catálogo ---
await luisa.goto(`${BASE}/catalogo`);
await luisa.waitForSelector("text=Preços em vigor a");
await foto(luisa, "40-catalogo-clientes");
await luisa.click("role=tab >> text=Interno (com custos)");
await luisa.waitForSelector("text=Catálogo interno — confidencial");
await foto(luisa, "41-catalogo-interno");
await maira.goto(`${BASE}/catalogo`);
await maira.waitForSelector("text=Preços em vigor a");
assert.equal(await maira.locator("text=Interno (com custos)").count(), 0, "Maira não vê o catálogo interno");
await diana.goto(`${BASE}/stock`);
await diana.click("button:has-text('+ Entrada')");
await diana.waitForSelector("text=Compra importada em euros");
await foto(diana, "42-entrada-importacao");
await diana.keyboard.press("Escape");

// --- Melhoria nº 11: pilares de conteúdo ---
await maira.goto(`${BASE}/marketing`);
await maira.waitForSelector("text=Pilares de conteúdo em");
await foto(maira, "43-pilares-calendario");

// --- Melhoria nº 2: pedidos entre colegas ---
await maira.goto(`${BASE}/tarefas`);
await maira.click("button:has-text('+ Nova tarefa')");
await maira.fill("#t-titulo", "E2E: fotografar os kits");
const optD = await maira.locator("#t-resp option", { hasText: "Diana" }).getAttribute("value");
await maira.selectOption("#t-resp", optD);
await maira.waitForSelector("text=Será um pedido");
await maira.fill("#t-prazo", dataPt(4));
await maira.click("role=dialog >> button:has-text('Criar')");
await diana.goto(`${BASE}/tarefas`);
await diana.click("text=E2E: fotografar os kits");
await diana.waitForSelector("text=pede-lhe esta tarefa");
await foto(diana, "44-pedido-colega");
await diana.click("role=dialog >> button:has-text('Aceitar pedido')");
await diana.click("role=dialog >> button:has-text('Confirmar')");
await diana.waitForSelector("text=Pedido aceite.");

// --- Melhoria nº 4: contactos no rodapé ---
await luisa.goto(`${BASE}/definicoes`);
await luisa.fill("#contacto_morada", "Luanda (exemplo E2E)");
await luisa.locator("li", { has: luisa.locator("#contacto_morada") }).locator("button:has-text('Guardar')").click();
await luisa.waitForSelector("text=Contacto actualizado.");
const anon = await browser.newPage();
await anon.goto(BASE);
await anon.waitForSelector("text=Luanda (exemplo E2E) >> visible=true");
await anon.close();
await luisa.fill("#contacto_morada", "");
await luisa.locator("li", { has: luisa.locator("#contacto_morada") }).locator("button:has-text('Guardar')").click();

// --- Melhoria nº 3: avisos por email ---
await diana.goto(`${BASE}/definicoes`);
await diana.selectOption("#email-avisos", "urgentes_resumo");
await diana.waitForSelector("text=Preferência guardada.");
await diana.waitForSelector("text=O envio de emails ainda não está ligado");
await foto(diana, "45-avisos-email");

// --- Teste crítico de 08/12 (nº 26–35) ---
// nº 34: página de dados em falta (CEO) e nº 30: menu agrupado
await menu(luisa, "Dados em falta");
await luisa.waitForSelector("h1:has-text('Dados em falta')");
await foto(luisa, "46-dados-em-falta");
// nº 33: criar ordem a partir do alerta «A produzir», com quantidade sugerida
await diana.goto(`${BASE}/producao`);
await diana.waitForSelector("h1:has-text('Produção')");
await diana.waitForSelector("text=A produzir (abaixo do stock mínimo)", { timeout: 8000 }).catch(() => {});
const criarOrdem = diana.locator("button:has-text('Criar ordem de')").first();
if (await criarOrdem.count()) {
  await criarOrdem.click();
  await diana.waitForSelector("role=dialog >> text=Nova ordem de produção");
  assert.ok(Number(await diana.locator("#op-qtd").first().inputValue()) > 0, "A ordem abre com a quantidade sugerida");
  await foto(diana, "47-ordem-sugerida");
  await diana.keyboard.press("Escape");
}
// nº 35: datas em DD/MM/AAAA mesmo num aparelho em inglês
const en = await sessao("maira@demo.lumara.ao", { width: 390, height: 844 }, "en-US");
await en.goto(`${BASE}/tarefas`);
await en.click("button:has-text('+ Nova tarefa')");
await en.waitForSelector("role=dialog >> #t-prazo");
const prazo = en.locator("#t-prazo");
await prazo.click();
await prazo.pressSequentially("25122030", { delay: 30 });
await en.waitForFunction(() => document.querySelector("#t-prazo")?.value === "25/12/2030", null, { timeout: 5000 }).catch(() => {});
assert.equal(await prazo.inputValue(), "25/12/2030", "A data escreve-se como DD/MM/AAAA");
await en.click("role=dialog >> button[aria-label='Escolher no calendário'] >> nth=1");
await en.waitForSelector("role=dialog[name='Calendário'] >> text=Dezembro 2030");
await foto(en, "48-calendario-en");
await en.context().close();

await browser.close();
assert.deepEqual(erros, [], `Erros na consola: ${erros.join("\n")}`);
console.log("E2E OK");
