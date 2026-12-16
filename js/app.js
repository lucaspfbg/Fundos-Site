// Análise de Fundos — página principal (etapas 2 e 3)
// Chart.js chega em paralelo: a página abre sem esperar por ele; quem desenha gráfico espera chartPronto
let Chart = null;
const chartPronto = import("https://cdn.jsdelivr.net/npm/chart.js@4.5.1/auto/+esm").then((m) => (Chart = m.default));
import * as D from "./dados.js";
import { COLUNAS, PERIODOS, calcularFundo, prepararFundo, serieAcumulada, fmtData, diaDe, diaYMD, partes, lowerBound, upperBound, somarMeses } from "./calculos.js";
import { INDICES, corIndice, nomeIndice, serieIndice, retornoVol, nivelEm, diasUteis } from "./indices.js";
import { janelaMovel, resumoJanela, retornosFundo, retornosDiarios, matrizCorrelacao } from "./analises.js";
import { simularCarteira, estatisticas, curvaDrawdown } from "./carteira.js";
import { EQUIPE_URL, PORTAL_URL } from "./config.js";
import { GRUPOS_RANK, METRICAS_RANK, metricaRank, grupoMetrica, MODELOS_RANK, JM_ANOS, indiceObjetivo, pontuar, ordenarRanking, COMPARACOES, ROTULO_VAR, dataComparacao, METRICAS_JM, somaPesos, escalaPesos } from "./ranking.js";

// ============================== CONFIGURAÇÃO (único lugar para editar) ==============================
const HF_REPO = "Shote/fundos-cvm";
const DADOS_URL = `https://huggingface.co/datasets/${HF_REPO}/resolve/main/`;
const MINIGRAFICOS = true;                 // minigráfico ao passar o mouse sobre um fundo (false desliga)
// =====================================================================================================

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const semAcento = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();   // base de todas as buscas
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nf = (c) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: c, maximumFractionDigits: c });
const NF = [0, 1, 2, 4, 6].reduce((o, c) => ((o[c] = nf(c)), o), {});
const br = (v, c = 2) => (v == null || Number.isNaN(v) ? "" : (NF[c] ||= nf(c)).format(v));     // cria o formato que faltar (qualquer nº de casas)
const brPct = (v, c = 2) => (typeof v !== "number" || Number.isNaN(v) ? "" : br(v * 100, c) + "%");
const cnpjFmt = (c) => (c || "").replace(/^([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})(\d{2})$/, "$1.$2.$3/$4-$5");
const normCnpj = (c) => String(c).toUpperCase().replace(/[^0-9A-Z]/g, "").padStart(14, "0");     // aceita o CNPJ alfanumérico (2026+)
const pl = (n) => (Number(n) === 1 ? "" : "s");                                   // plural: `${n} fundo${pl(n)}`
const rotPer = (p) => (p === "Vida Toda" ? "Desde o início" : p === "60 Meses" ? "5 anos" : p.replace(" Meses", " meses"));     // rótulo do período na tela (a chave interna continua "12 Meses")
const ico = (n) => `<svg class="ico" aria-hidden="true"><use href="#i-${n}"/></svg>`;      // ícones do <svg> no topo do index.html

// ---------- dados de fora (conta da equipe, arquivos importados, backup e o que ficou guardado no navegador): só entra o formato esperado.
// Um item compartilhado com código no lugar de um número ou de um CNPJ não chega à página. Nomes continuam texto livre e são escapados ao mostrar.
const txtSeguro = (s, max = 120) => (typeof s === "string" || typeof s === "number" ? String(s).slice(0, max) : "");
const numSeguro = (v, padrao = 0) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : padrao);
const idSeguro = (s) => (/^[^\s<>"'&`]{1,100}$/.test(String(s ?? "")) ? String(s) : "");     // ids da conta e dos tipos de cálculo: sem espaço nem caractere de HTML
const dataSegura = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s ?? "")) ? String(s) : "");
const instanteSeguro = (s) => (/^[\d\-T:.Z+]{10,40}$/.test(String(s ?? "")) ? String(s) : "");
const cnpjSeguro = (c) => { const v = normCnpj(c ?? ""); return /^[0-9A-Z]{14}$/.test(v) && /[1-9A-Z]/.test(v) ? v : ""; };
const cnpjsSeguros = (a) => (Array.isArray(a) ? [...new Set(a.map(cnpjSeguro).filter(Boolean))] : []);
const objSeguro = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
// mapa nome → item (grupos, rankings, carteiras e tipos de cálculo guardados): descarta o que não tiver o formato certo
const mapaSeguro = (obj, limpar) => Object.fromEntries(Object.entries(objSeguro(obj)).map(([n, x]) => [txtSeguro(n), limpar(x)]).filter(([n, x]) => n && x));
// ativo da carteira: fundo (CNPJ válido) ou índice conhecido; "n" = sem referência
function ativoSeguro(it) {
  if (it?.tipo === "f") { const v = cnpjSeguro(it.v); return v ? { tipo: "f", v, peso: numSeguro(it.peso) } : null; }
  if (it?.tipo === "i" && Object.hasOwn(INDICES, it.v)) return { tipo: "i", v: it.v, peso: numSeguro(it.peso) };
  return null;
}
function cartSegura(c) {
  c = objSeguro(c);
  const r = c.ref?.tipo === "n" ? { tipo: "n", v: "" } : ativoSeguro(c.ref);
  return { itens: (Array.isArray(c.itens) ? c.itens : []).map(ativoSeguro).filter(Boolean),
    ref: r ? { tipo: r.tipo, v: r.v, rot: txtSeguro(c.ref.rot) || (r.tipo === "i" ? nomeIndice(r.v) : cnpjFmt(r.v)) } : { tipo: "i", v: "CDI", rot: "CDI" },
    rebal: [0, 1, 3, 6, 12].includes(Number(c.rebal)) ? Number(c.rebal) : 0, valor: Math.max(0, numSeguro(c.valor, 10000)), ini: dataSegura(c.ini), fim: dataSegura(c.fim),
    nome: txtSeguro(c.nome, 80) || "",                                     // nome da carteira salva que foi carregada (vazio: montada aqui)
    perMeses: perCartSeguro(c.perMeses) };
}
// período da carteira: N meses (3, 12, 24, 36, 60), "mes", "mesant" (mês anterior), "ano", "inicio" ou "otimo"; 0 = datas escolhidas à mão (Personalizado)
const PER_CART = [3, 12, 24, 36, 60, "mes", "mesant", "ano", "inicio", "otimo"];
function perCartSeguro(p) { const n = Number(p); return PER_CART.includes(n) ? n : PER_CART.includes(p) ? p : 0; }
// datas [início, fim] (em dias) de um período da carteira; Mês e Ano usam a referência escolhida na lateral da análise
function datasPerCart(p) {
  const f = fimBase();
  if (p === "mes" || p === "mesant") { const [a, m] = ($("#refMes").value || "").split("-").map(Number); if (!a) return null;
    const i = p === "mes" ? diaYMD(a, m, 1) : somarMeses(diaYMD(a, m, 1), -1); return [i, Math.min(f, somarMeses(i, 1) - 1)]; }
  if (p === "ano") { const a = Number($("#refAno").value); if (!a) return null; return [diaYMD(a, 1, 1), Math.min(f, diaYMD(a, 12, 31))]; }
  // "inicio": desde a 1ª cota do ativo mais antigo (os outros entram quando começam); "otimo": desde que todos têm cotas
  if (p === "inicio" || p === "otimo") {
    const prim = st.cart.itens.map(serieItem).filter(Boolean).map((s) => s.d[0]);
    return [prim.length ? (p === "inicio" ? Math.min : Math.max)(...prim) : diaYMD(2000, 1, 1), f];
  }
  return [somarMeses(f, -p), f];
}
// tipo de cálculo: só métricas que existem, pesos numéricos, grupos conhecidos, índice conhecido e período em meses
function modeloSeguro(M) {
  M = objSeguro(M);
  const pesos = {}, grupos = {}, dirs = {};
  for (const [k, v] of Object.entries(objSeguro(M.pesos))) if (metricaRank(k)) pesos[k] = numSeguro(v);
  if (!Object.keys(pesos).length) return null;
  for (const [k, g] of Object.entries(objSeguro(M.grupos))) if (k in pesos && GRUPOS_RANK.includes(g)) grupos[k] = g;
  for (const [k, d] of Object.entries(objSeguro(M.dirs))) if (k in pesos) dirs[k] = Number(d) < 0 ? -1 : 1;
  const meses = String(M.periodo ?? "").match(/^(\d{1,3}) Meses$/);
  return { nome: txtSeguro(M.nome, 60) || "Tipo de cálculo", periodo: meses ? `${meses[1]} Meses` : "36 Meses",
    jmMeses: Math.max(1, Math.min(120, Math.round(numSeguro(M.jmMeses, 12)))), bench: Object.hasOwn(INDICES, M.bench) ? M.bench : "CDI", pesos,
    ...(Object.keys(grupos).length ? { grupos } : {}), ...(Object.keys(dirs).length ? { dirs } : {}), ...(M.jmProporcional ? { jmProporcional: true } : {}) };
}
const grupoSeguro = (x) => (Array.isArray(x?.cnpjs) ? { cnpjs: cnpjsSeguros(x.cnpjs), atualizado: instanteSeguro(x.atualizado) } : null);
const rankingSeguro = (x) => (Array.isArray(x?.cnpjs) ? { modelo: idSeguro(x.modelo) || "MM", ...(x.comparar ? { comparar: idSeguro(x.comparar) } : {}),
  cnpjs: cnpjsSeguros(x.cnpjs), atualizado: instanteSeguro(x.atualizado) } : null);
const carteiraSalvaSegura = (x) => (x?.cart ? { cart: cartSegura(x.cart), atualizado: instanteSeguro(x.atualizado) } : null);
// item salvo na conta da equipe (o Apps Script devolve o que cada um gravou, inclusive os colegas)
function itemNuvemSeguro(it) {
  if (!["grupo", "carteira", "ranking", "favoritos", "modelo"].includes(it?.tipo)) return null;
  if (it.tipo === "modelo" && !modeloSeguro(objSeguro(it.conteudo).modelo)) return null;     // tipo de cálculo sem formato válido não entra
  const c = objSeguro(it.conteudo), def = c.modeloDef ? modeloSeguro(c.modeloDef) : null;
  const conteudo = it.tipo === "grupo" ? { cnpjs: cnpjsSeguros(c.cnpjs) }
    : it.tipo === "carteira" ? { cart: cartSegura(c.cart || c) }
    : it.tipo === "ranking" ? { modelo: idSeguro(c.modelo) || "MM", cnpjs: cnpjsSeguros(c.cnpjs), ...(def ? { modeloDef: def } : {}), ...(c.fixo === true ? { fixo: true } : {}) }
    : it.tipo === "modelo" ? { modelo: modeloSeguro(c.modelo) }
    : { chaves: (Array.isArray(c.chaves) ? c.chaves : []).map(String).filter((k) => k.startsWith("id:") && idSeguro(k.slice(3))) };
  return { id: idSeguro(it.id), tipo: it.tipo, nome: txtSeguro(it.nome) || "(sem nome)", autor: txtSeguro(it.autor), meu: !!it.meu, compartilhado: !!it.compartilhado,
    atualizado: instanteSeguro(it.atualizado), conteudo, fixoEquipe: it.tipo === "ranking" && it.fixoEquipe === true };    // fixado pelo administrador (conferido no servidor)
}
const curto = (s, n = 45) => (s.length <= n ? s : s.slice(0, n - 1) + "…");
const barraPct = (el, pct) => { el.style.transform = `translateX(${Math.min(100, Math.max(0, pct)) - 100}%)`; };   // barra de progresso: anda com transform
const VERDE = "#0c8a4e", VERMELHO = "#d0262c", OURO = "#c9a23a", ANIL = "#2b2c78";
const PALETA = ["#2E91E5", "#E15F99", "#1CA71C", "#FB0D0D", "#DA16FF", "#B68100", "#750D86", "#EB663B", "#511CFB",
  "#00A08B", "#FB00D1", "#FC0080", "#B2828D", "#6C7C32", "#778AAE", "#862A16", "#A777F1", "#620042", "#1616A7",
  "#DA60CA", "#6C4516", "#0D2A63", "#AF0038", "#AA0DFE", "#3283FE", "#85660D", "#782AB6", "#565656", "#1C8356",
  "#16FF32", "#F7E1A0", "#1CBE4F", "#C4451C", "#DEA0FD", "#FE00FA", "#325A9B", "#FEAF16", "#F8A19F", "#90AD1C",
  "#F6222E", "#1CFFCE", "#2ED9FF", "#B10DA1", "#C075A6", "#FC1CBF", "#B00068", "#FBE426", "#FA0087"];

// ---------- preferências guardadas neste navegador (prefixo "fundos.")
const pref = (k, padrao) => { try { const v = localStorage.getItem("fundos." + k); return v == null ? padrao : JSON.parse(v); } catch { return padrao; } };
const salvar = (k, v) => { try { localStorage.setItem("fundos." + k, JSON.stringify(v)); } catch { /* sem armazenamento */ } };

const st = {
  meta: null, lista: [], porCnpj: new Map(), idx: null, sel: [], periodos: new Set(["12 Meses"]),
  res: null, perAtivo: null, zoom: {}, destaque: "",
  ord: {},                                              // tabela -> { col, dir } (sem entrada = ordem padrão)
  agrupar: pref("agrupar", ""), fechados: new Set(pref("gruposFechados", [])),
  minimizados: new Set(pref("minimizados", [])), travar: pref("travar", false),
  idxSel: new Set(pref("indices", ["CDI", "IBOV"])), riscoEixo: pref("riscoEixo", "ret"),
  rel: { on: false, alvo: "CDI", modo: "dif" }, todos: {}, graficos: {},
  jmBench: { tipo: "i", v: "CDI", rot: "CDI" },
  cart: cartSegura(pref("carteira", {})),
  ctx: null,                                            // contexto do último cálculo exibido (período, cores, datas)
  cartRes: null,                                        // último cálculo da carteira
  cartUI: { rel: { on: false, alvo: "CDI", modo: "dif" }, eixo: "ret", jmBench: { tipo: "i", v: "CDI", rot: "CDI" }, jmMeses: 12, pts: null },
};
const log = (t) => { const el = $("#log"); if (el) el.textContent = t; };

// ============================== inicialização ==============================
async function iniciar() {
  const paginaUrl = new URLSearchParams(location.search).get("pagina");      // lida antes: o endereço é reescrito durante a carga
  try {
    $("#status").innerHTML = "carregando…";
    st.meta = await D.iniciar(DADOS_URL);
    D.definirGrupos(st.meta.grupos, st.meta.formato);
    desenharStatus();
    const [lista, idx] = await Promise.all([D.carregarLista(), D.carregarIndices()]);
    st.lista = lista; st.idx = idx;
    for (const f of lista) st.porCnpj.set(f.CNPJ, f);
    const ultimo = st.idx.cdi.d[st.idx.cdi.d.length - 1];
    const [a, m] = partes(ultimo);
    $("#refMes").value = `${a}-${String(m).padStart(2, "0")}`;   // mês atual (incompleto); o "Mês anterior" é o fechado antes dele
    $("#refAno").value = a;
    $("#pIni").value = `${a - 3}-${String(m).padStart(2, "0")}-01`;
    $("#pFim").value = isoDe(ultimo);
    for (const k of [...st.idxSel]) if (!st.idx.niveis[k]) st.idxSel.delete(k);
    desenharChipsIndices();
    montarCombos();
    lerUrl();
    $("#app").classList.remove("carregando");
    atualizarSidebar();
    atualizarEspaco();
    renderCarteira();
    iniciarEquipe();
    mostrarPagina(paginaUrl || pref("pagina", "analise"), { rolar: false });
  } catch (e) {
    $("#status").textContent = "Não foi possível carregar a base. Recarregue a página.";
    log("ERRO: " + e.message);
    console.error(e);
  }
}
const isoDe = (dia) => new Date(dia * 86400000).toISOString().slice(0, 10);

// horário dos dados em destaque no topo: data dos dados da CVM e "atualizado há X"
function desenharStatus() {
  const m = st.meta; if (!m) return;
  const s = String(m.gerado_em || "");
  const ms = Date.parse(/([+-]\d\d:\d\d|Z)$/.test(s) ? s : s + "Z");   // versões antigas gravavam em UTC sem fuso
  let rel = "";
  if (ms) {
    const min = Math.round((Date.now() - ms) / 60000);
    rel = min < 60 ? `há ${Math.max(1, min)} min` : min < 2880 ? `há ${Math.floor(min / 60)} h` : `há ${Math.floor(min / 1440)} dias`;
    rel += " · " + new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }
  $("#status").innerHTML = `<span class="rot">Dados da CVM até</span><span class="dt">${fmtData(diaDe(new Date(m.ultimo_dado)))}</span>
    <span class="rel">${rel ? "base atualizada " + rel : ""}</span>`;
}
setInterval(desenharStatus, 60000);

function desenharChipsIndices() {
  if (!st.idx) return;
  $("#idxChips").innerHTML = st.idx.disponiveis.map((k) =>
    `<button data-idx="${k}" aria-pressed="${st.idxSel.has(k)}"><span class="sw" style="background:${corIndice(k)}"></span>${esc(nomeIndice(k))}</button>`).join("");
}

// ============================== seleção de fundos ==============================
function adicionar(cnpjs) {
  let ok = 0; const faltam = [];
  for (const c of cnpjs) {
    if (!st.porCnpj.has(c)) { faltam.push(c); continue; }
    if (!st.sel.includes(c)) { st.sel.push(c); ok++; }
  }
  atualizarSidebar();
  return { ok, faltam };
}
function remover(c) { st.sel = st.sel.filter((x) => x !== c); atualizarSidebar(); }
function avisoSel(html) {
  const el = $("#avisoSel"); el.innerHTML = html; el.dataset.aberto = ""; recolhivel(el); clearTimeout(avisoSel.t);
  avisoSel.t = setTimeout(() => { el.innerHTML = ""; el.dataset.aberto = ""; recolhivel(el); }, el.textContent.length > 160 ? 30000 : 9000);   // aviso longo fica mais tempo
}

// ---------- busca de texto: uma regra para o site todo — sem diferença de acento nem de maiúsculas ("credito" acha "CRÉDITO").
// Cada busca mantém as próprias regras (quantos dígitos do CNPJ, termos "-exclui", limite de resultados).
// chave de busca do fundo, sem acento: nome + gestor (+ nome comercial da XP); refeita quando os dados da XP mudam
const chaveNome = (f) => (f._buscaSA ??= semAcento(f._busca));
const contemTexto = (texto, termo) => semAcento(texto).includes(termo);           // termo já sem acento (semAcento)
function buscar(texto, limite, filtroExtra) {
  const q = semAcento(texto).trim();
  if (q.length < 3) return [];
  const dig = q.replace(/\D/g, "");
  const out = [];
  for (const f of st.lista) {                    // a lista já vem ordenada por patrimônio (maiores primeiro)
    if ((chaveNome(f).includes(q) || (dig.length >= 3 && f.CNPJ.includes(dig))) && (!filtroExtra || filtroExtra(f))) {
      out.push(f);
      if (out.length >= limite) break;
    }
  }
  return out;
}

function atualizarSidebar() {
  // resultados da busca rápida
  // os já selecionados também aparecem, com ✓ e a mesma cor do chip deles na lista de baixo (clicar leva até o chip)
  const caixa = $("#resBusca"), q = $("#busca").value, selSet = new Set(st.sel);
  const achados = buscar(q, 8), jaSel = new Set(buscar(q, Infinity, (f) => selSet.has(f.CNPJ)).map((f) => f.CNPJ));
  caixa.innerHTML = q.trim().length < 3 ? "" : achados.length
    ? achados.map((f) => selSet.has(f.CNPJ)
      ? `<button class="add ja" type="button" data-ja="${f.CNPJ}" title="${esc(f.NOME)} · já está nos selecionados (clique para ver na lista)">✓ ${esc(curto(f.NOME, 38))}<small>${cnpjFmt(f.CNPJ)} · já selecionado</small></button>`
      : `<button class="add" type="button" data-c="${f.CNPJ}" title="${esc(f.NOME)}">＋ ${esc(curto(f.NOME, 38))}<small>${cnpjFmt(f.CNPJ)}</small></button>`).join("")
    : `<p class="nota">Nada encontrado.</p>`;
  // selecionados
  $("#nSel").textContent = st.sel.length;
  $("#selecionados").innerHTML = st.sel.map((c) => `<span class="chip${jaSel.has(c) ? " ja" : ""}" data-chip="${c}" title="${esc(st.porCnpj.get(c)?.NOME)}">
      <span class="lk-fundo" data-pf="${c}" tabindex="0" role="button" title="Abrir o painel do fundo">${esc(st.porCnpj.get(c)?.NOME || cnpjFmt(c))}</span><button data-rm="${c}" type="button" aria-label="Remover ${esc(st.porCnpj.get(c)?.NOME || cnpjFmt(c))}">×</button></span>`).join("")
    || `<p class="nota">Nenhum fundo selecionado.</p>`;
  $("#limpar").hidden = !st.sel.length;
  // lista dos selecionados: o título mostra a quantidade e o botão abre/fecha
  redesenharFiltrosXP();                                                  // "+N fora dos filtros" da página XP acompanha a seleção
  const xpi = $("#xpSelInfo"); if (xpi) xpi.textContent = st.sel.length ? `${st.sel.length} fundo${pl(st.sel.length)} selecionado${pl(st.sel.length)}` : "";
  $("#selMostrar").hidden = !st.sel.length;
  $("#selecionados").hidden = !st.sel.length || !st.selAberta;
  $("#selMostrar").textContent = st.selAberta ? "Ocultar" : "Mostrar"; $("#selMostrar").setAttribute("aria-expanded", String(!!st.selAberta));
  // períodos
  $$("#periodos button").forEach((b) => b.setAttribute("aria-pressed", st.periodos.has(b.dataset.p)));
  $("#campoMes").hidden = !st.periodos.has("Mês") && !st.periodos.has("Mês anterior");
  $("#campoAno").hidden = !st.periodos.has("Ano");
  $("#campoPers").hidden = !st.periodos.has("Personalizado");
  const pronto = st.sel.length && st.periodos.size && (!st.periodos.has("Personalizado") || ($("#pIni").value && $("#pFim").value));
  $("#calcular").disabled = !pronto;
  $("#limparTela").disabled = !st.res;
  avisoDesatualizado();
  if (st.idx) sincronizarUrl();
}

// ---------- janela de pergunta com botões (substitui o confirm do navegador)
// os dois tipos mais comuns de janela, com os mesmos valores de perguntar(): aviso com OK (1, ou null se fechar)
// e confirmação Cancelar + ação (true, false ou null); perigo = botão vermelho e foco em Cancelar
const avisar = (titulo, texto) => perguntar(titulo, texto, [{ rot: "OK", v: 1, classe: "prim" }]);
const confirmar = (titulo, texto, acao, { perigo = false } = {}) => perguntar(titulo, texto, [{ rot: "Cancelar", v: false }, { rot: acao, v: true, classe: perigo ? "perigo" : "prim" }]);
function perguntar(titulo, texto, botoes) {
  const d = $("#dlgPergunta");
  $("#pergTit").textContent = titulo; $("#pergTexto").innerHTML = texto;
  $("#pergBotoes").innerHTML = botoes.map((b, i) => `<button type="button" class="${b.classe || "sec"}" data-i="${i}">${esc(b.rot)}</button>`).join("");
  d.showModal();
  $(botoes.some((b) => b.classe === "perigo") ? "#pergBotoes button:first-child" : "#pergBotoes button:last-child").focus();   // apagar: o foco fica em Cancelar
  return new Promise((ok) => {
    const fim = (v) => { d.close(); d.onclick = null; d.oncancel = null; ok(v); };
    d.onclick = (e) => { const b = e.target.closest("#pergBotoes button"); if (b) fim(botoes[Number(b.dataset.i)].v); else if (e.target === d) fim(null); };
    d.oncancel = () => fim(null);
  });
}

// ---------- tabela de fundos (lista, colar CNPJs e janela de seleção)
// tipo do fundo: previdência pela XP (aba "Previdencia XP"), pela classificação ANBIMA ("Previdência …") ou pelo nome (PREV, PREVIDÊNCIA, FIE)
const RE_PREV_NOME = /\bPREV\b|PREVID|\bFIE\b|\bPGBL\b|\bVGBL\b/i;
function tipoFundo(c) {
  if (st.xp?.get(c)?.some((o) => o._prev)) return "Previdência";
  const cad = st.porCnpj.get(c);
  if (/previd/i.test(cad?.CLASSIFICACAO_ANBIMA || "") || RE_PREV_NOME.test(cad?.NOME || "")) return "Previdência";
  return "Fundo de investimento";
}
const seloTipo = (t) => (t === "Previdência" ? `<span class="xp-tag xp-tag-prev" title="Fundo de previdência">Previdência</span>` : `<span class="tipo-fi" title="Fundo de investimento">Investimento</span>`);
const COLS_BASE = [
  { k: "NOME", nome: "Fundo", tipo: "txt", filtro: "txt" },
  { k: "CNPJ", nome: "CNPJ", tipo: "cnpj", filtro: "txt" },
  { k: "CLASSIFICACAO_CVM", nome: "Classificação CVM", tipo: "txt", filtro: "lista" },
  { k: "CLASSIFICACAO_ANBIMA", nome: "Classificação ANBIMA", tipo: "txt", filtro: "lista" },
  { k: "_tipo", nome: "Tipo", tipo: "tipo", filtro: "lista", dica: "Fundo de investimento ou de previdência (pela XP, pela classificação ANBIMA ou pelo nome)" },
  { k: "GESTOR", nome: "Gestor", tipo: "txt", filtro: "txt" },
  { k: "_ini", nome: "1ª cota", tipo: "data", filtro: "data" },
  { k: "_dia", nome: "Última cota", tipo: "data", filtro: "data" },
  { k: "RET_12M", nome: "12 meses", tipo: "pct", filtro: "num" },
  // calculadas na rotina diária (Python), nos últimos 12 meses de cada fundo; só aparecem quando a base já as tem
  { k: "VOL_12M", nome: "Vol. 12m", tipo: "pct", filtro: "num", opcional: true, dica: "Volatilidade anualizada dos últimos 12 meses" },
  { k: "SHARPE_12M", nome: "Sharpe 12m", tipo: "num", filtro: "num", un: "", opcional: true, dica: "Sharpe sobre o CDI dos últimos 12 meses" },
  { k: "QUEDA_12M", nome: "Maior queda 12m", tipo: "pct", filtro: "num", opcional: true, dica: "Maior queda desde um pico nos últimos 12 meses (negativa: -10 = queda de 10%)" },
  { k: "ACUMULADO", nome: "Desde a 1ª cota", tipo: "pct", filtro: "num" },
  { k: "VL_PATRIM_LIQ", nome: "PL (R$ mi)", tipo: "mi", filtro: "num" },
];
// com login, as colunas seguem o formato da tabela de métricas: nome da XP, cadeado, classificação única, investidor e prazo de resgate
// colunas opcionais (métricas de 12 meses) só quando a base publicada já as tem
const temColLista = (k) => ((st._temCol ??= {})[k] ??= !!st.lista?.some((f) => f[k] != null));
function colsFundo() {
  const base = COLS_BASE.filter((c) => !c.opcional || temColLista(c.k));
  if (!st.xp) return base;
  const b = Object.fromEntries(COLS_BASE.map((c) => [c.k, c]));
  return [b.NOME, { k: "_xpCap", nome: "Capt.", dica: "Captação: aberto ou fechado para aplicação (e dinheiro novo)", tipo: "xpcap", filtro: "lista" },
    { k: "_xpInv", nome: "Inv.", dica: "Tipo de investidor", tipo: "xpinv", filtro: "lista" }, b.CNPJ,
    { k: "_xpClassif", nome: "Classificação", tipo: "xpclassif", filtro: "lista" }, b._tipo,
    { k: "_xpResg", nome: "Resgate (Dias)", dica: "Prazo de resgate: cotização + liquidação (C = corridos, U = úteis)", tipo: "xpresg", filtro: "faixa", un: "dias" }, b.GESTOR, b._ini, b._dia, b.RET_12M,
    ...base.filter((c) => c.opcional), b.ACUMULADO, b.VL_PATRIM_LIQ];
}
// campos da XP por CNPJ, guardados enquanto os dados da equipe não mudam
const xpDe = (c) => { const m = (st._xpMemo ??= new Map()); if (!m.has(c)) m.set(c, camposXP(c)); return m.get(c); };
const valFundo = (f, k) => {
  if (k === "_tipo") return tipoFundo(f.CNPJ);
  if (k === "_ini") return (f._ini ??= f.DATA_PRIMEIRA_COTA ? diaDe(f.DATA_PRIMEIRA_COTA) : null);
  if (k[0] === "_" && k.startsWith("_xp")) { const q = st.xp ? xpDe(f.CNPJ) : {};
    if (k === "_xpClassif") return q["Classificação XP"] || f.CLASSIFICACAO_ANBIMA || f.CLASSIFICACAO_CVM || "";
    if (k === "_xpCap") return q["Captação"] || "";
    if (k === "_xpInv") return q.Investidor || "";
    if (k === "_xpResg") { const a = prazoDias(q["Cotização"]), d = prazoDias(q["Liquidação"]); return a == null && d == null ? null : (a || 0) + (d || 0); } }
  return f[k];
};
// cancelado, em liquidação ou sem cota nos 10 dias antes da data mais recente da base: fica fora de rankings e aparece com ⊘
function situacaoCadastro(f) {
  if (!f) return null;
  const sit = String(f.SITUACAO || ""), base = st.meta ? diaDe(new Date(st.meta.ultimo_dado)) : null;
  if (/cancel/i.test(sit)) return { rot: "Cancelado", txt: `Cancelado na CVM${f._dia ? ` · última cota em ${fmtData(f._dia)}` : ""}` };
  if (/liquida/i.test(sit)) return { rot: "Em liquidação", txt: `Em liquidação${f._dia ? ` · última cota em ${fmtData(f._dia)}` : ""}` };
  if (!f._dia) return { rot: "Sem cotas", txt: "Sem cotas na base" };
  if (base != null && base - f._dia > 10) return { rot: "Sem cota recente", txt: `Última cota em ${fmtData(f._dia)} (a base vai até ${fmtData(base)})` };
  return null;
}
function celFundo(f, c) {
  if (c.tipo === "tipo") return `<td>${seloTipo(valFundo(f, c.k))}</td>`;
  const v = valFundo(f, c.k);
  if (c.tipo === "cnpj") return `<td>${cnpjFmt(v)}</td>`;
  if (c.tipo === "data") return `<td>${v ? fmtData(v) : ""}</td>`;
  if (c.tipo === "pct") return `<td style="${corSinal(v)}">${brPct(v)}</td>`;
  if (c.tipo === "mi") return `<td>${v != null ? br(v / 1e6, 1) : ""}</td>`;
  if (c.tipo === "num") return `<td style="${corSinal(v)}">${v != null ? br(v, 2) : ""}</td>`;
  if (c.k === "NOME" && f._soXP) {
    const t = "Só na XP: sem cotas na base da CVM usada pelo site (ex.: FIDC, FII, FIP, FIAGRO ou fundo novo). Aparece com os dados da XP, mas não dá para calcular métricas.";
    return `<td class="t" title="${esc((v || "") + " · " + t)}"><span class="so-xp" title="${esc(t)}">⚠</span><span class="lk-fundo" data-pf="${f.CNPJ}" tabindex="0" role="button">${esc(v || "")}</span></td>`;
  }
  if (c.tipo === "xpcap") { const q = xpDe(f.CNPJ); return `<td class="xp-capcel">${cadeado(valFundo(f, c.k), q._motivoFechado)}${dinheiroNovo(q._dinheiroNovo)}</td>`; }
  if (c.tipo === "xpinv") return `<td>${badgeInv(valFundo(f, c.k))}</td>`;
  if (c.tipo === "xpclassif") { const q = xpDe(f.CNPJ);
    return `<td class="t" title="${esc(`XP: ${q["Classificação XP"] || "–"}\nANBIMA: ${f.CLASSIFICACAO_ANBIMA || "–"}\nCVM: ${f.CLASSIFICACAO_CVM || "–"}`)}">${esc(valFundo(f, c.k))}</td>`; }
  if (c.tipo === "xpresg") { const q = xpDe(f.CNPJ);
    return q._naXP ? `<td title="${esc(`Cotização: ${q["Cotização"] || "–"}\nLiquidação: ${q["Liquidação"] || "–"}`)}">${esc(q.Resgate || "")}</td>` : `<td class="fora-xp">não está na XP</td>`; }
  if (c.k === "NOME") { const sp = situacaoCadastro(f), oXP = st.xp && xpDe(f.CNPJ)["XP Nome"];
    const nome = oXP ? String(oXP).toLocaleUpperCase("pt-BR") : v || "";
    const dica = (oXP ? `XP: ${nome}\nCVM: ${v || ""}` : v || "") + (sp ? `\n${sp.txt}` : "");
    return `<td class="t" title="${esc(dica)}">${sp ? `<span class="parado" title="${esc(sp.txt)}">⊘</span>` : ""}<span class="lk-fundo" data-pf="${f.CNPJ}" tabindex="0" role="button">${esc(nome)}</span></td>`; }
  return `<td class="t" title="${esc(v || "")}">${esc(v || "")}</td>`;
}
// cabeçalho clicável (ordenar: 1º clique maior primeiro / A→Z, 2º inverte, 3º volta ao padrão por PL)
function cabFundos(tab, comFiltros, extraIni = "", extraFim = "") {
  const o = st.ord[tab];
  let h = `<thead><tr>${extraIni ? `<th><span class="sr-only">Remover</span></th>` : ""}${colsFundo().map((c) => {
    const at = o && o.col === c.k;
    return `<th class="${c.tipo === "txt" || c.tipo === "xpclassif" ? "t" : ""}"${at ? ` aria-sort="${o.dir > 0 ? "ascending" : "descending"}"` : ""}><button class="ord-f" data-tab="${tab}" data-col="${c.k}"
      data-txt="${c.tipo === "txt" || c.tipo === "cnpj" || c.tipo === "xpclassif" || c.tipo === "xpresg" ? 1 : 0}" title="${c.dica ? esc(c.dica) + " · clique para ordenar" : "Ordenar"}">${tituloQuebrado(c.nome)}${at ? (o.dir > 0 ? " ▲" : " ▼") : ""}</button></th>`; }).join("")}${extraFim ? `<th><span class="sr-only">Remover</span></th>` : ""}</tr>`;
  if (comFiltros) {
    const f = dlg.f;
    h += `<tr class="filtros">${colsFundo().map((c) => {
      const rot = esc(c.nome);
      if (c.filtro === "txt") return `<th><input data-filtro="${c.k}" type="search" placeholder="filtrar… (-exclui)" aria-label="Filtrar por ${rot}" title="Contém o texto. Para excluir, comece com - (ex.: -renda fixa). Vários: separe com ; (ex.: crédito; -renda fixa)" autocomplete="off" spellcheck="false" value="${esc(f[c.k] || "")}"></th>`;
      if (c.filtro === "lista") return `<th><button type="button" class="fl-btn${f[c.k]?.length ? " ativo" : ""}" data-fmulti="${c.k}" aria-haspopup="dialog" aria-label="Filtrar por ${rot}: ${esc(rotuloMulti(c.k))}">${esc(rotuloMulti(c.k))} ▾</button></th>`;
      if (c.filtro === "num") { const un = c.un ?? (c.tipo === "mi" ? "R$ mi" : "%");
        return `<th><input data-filtro="${c.k}" type="text" inputmode="decimal" placeholder="mín. ${un}" aria-label="Filtrar ${rot} (${un}): número = mínimo, <5 = máximo, 5 a 10 = entre" title="Número = mínimo · <5 = até 5 · 5 a 10 = entre 5 e 10 (em ${un})" autocomplete="off" value="${esc(f[c.k] ?? "")}"></th>`; }
      if (c.filtro === "faixa") return `<th><button type="button" class="fl-btn${f[c.k] ? " ativo" : ""}" data-ffaixa="${c.k}" aria-haspopup="dialog" aria-label="Filtrar ${rot} (mínimo e máximo): ${esc(rotuloFaixa(f[c.k], c.un))}">${esc(rotuloFaixa(f[c.k], c.un))} ▾</button></th>`;
      if (c.filtro === "data") return `<th><button type="button" class="fl-btn${f[c.k] ? " ativo" : ""}" data-fdata="${c.k}" aria-haspopup="dialog" aria-label="Filtrar ${rot} por data: ${esc(rotuloData(f[c.k]))}">${esc(rotuloData(f[c.k]))} ▾</button></th>`;
      return `<th><span class="sr-only">Sem filtro</span></th>`;
    }).join("")}</tr>`;
  }
  return h + "</thead>";
}
function ordenarFundos(lista, tab) {
  const o = st.ord[tab]; if (!o) return lista;
  return [...lista].sort((a, b) => {
    const x = valFundo(a, o.col), y = valFundo(b, o.col);
    if (x == null || x === "") return 1; if (y == null || y === "") return -1;
    return (typeof x === "number" ? x - y : String(x).localeCompare(String(y), "pt-BR")) * o.dir;
  });
}

// ---------- janela "Lista de fundos": filtros por coluna, ordenação e clique na linha para selecionar
const dlg = { sel: [], f: {}, opcoes: {} };
const LIMITE_LISTA = 300;
// inicial / aoAplicar: usados quando a lista serve a outra coisa (ex.: os fundos de um ranking); sem eles, mexe na seleção principal
function abrirSeletor(inicial = null, aoAplicar = null, titulo = "Lista de fundos") {
  dlg.sel = [...(inicial || st.sel)]; dlg.aoAplicar = aoAplicar;
  $("#selTit").textContent = titulo;
  if (!dlg.opcoes.CLASSIFICACAO_CVM) for (const k of ["CLASSIFICACAO_CVM", "CLASSIFICACAO_ANBIMA"])
    dlg.opcoes[k] = [...new Set(st.lista.map((f) => f[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  dlg.opcoes._tipo = ["Fundo de investimento", "Previdência"];
  dlg.opcoes._xpCap = ["Aberto", "Fechado"]; dlg.opcoes._xpInv = ["IG", "IQ", "IP"]; dlg.limite = LIMITE_LISTA;
  if (st.xp) dlg.opcoes._xpClassif = [...new Set(st.lista.map((f) => valFundo(f, "_xpClassif")).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  $("#dlgSoSel").checked = false;
  renderSeletor(); renderSelDialogo();
  $("#seletor").showModal(); $("#dlgBusca").focus();
}
// texto com exclusão: "crédito; -renda fixa" = contém "crédito" e não contém "renda fixa" (sem diferença de acento e maiúscula)
const termosBusca = (q) => String(q || "").split(";").map((t) => t.trim()).filter(Boolean)
  .map((t) => { const neg = /^(-|!|n[ãa]o\s)/i.test(t); return { neg, v: semAcento(t.replace(/^(-|!|n[ãa]o\s)\s*/i, "")).trim() }; }).filter((t) => t.v);
const casaTermos = (texto, ts) => { const s = semAcento(texto); return ts.every((t) => (t.neg ? !s.includes(t.v) : s.includes(t.v))); };
// números como no Excel: "10" = mínimo 10 · "<5" (ou "até 5") = máximo · ">5" = mínimo · "5 a 10" = entre
function faixaNum(txt) {
  const s = String(txt ?? "").trim().toLowerCase(); if (!s) return null;
  const n = (x) => { const t = String(x).trim(); const v = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t); return Number.isFinite(v) ? v : null; };
  let m;
  if ((m = s.match(/^(?:<=?|≤|até|ate)\s*(-?[\d.,]+)$/))) return n(m[1]) == null ? null : { max: n(m[1]) };
  if ((m = s.match(/^(?:>=?|≥)\s*(-?[\d.,]+)$/))) return n(m[1]) == null ? null : { min: n(m[1]) };
  if ((m = s.match(/^(-?[\d.,]+)\s*(?:a|até|ate|\.\.|–|—|\s-\s)\s*(-?[\d.,]+)$/))) { const a = n(m[1]), b = n(m[2]); return a == null || b == null ? null : { min: Math.min(a, b), max: Math.max(a, b) }; }
  return n(s) == null ? null : { min: n(s) };
}
const escalaFiltroLista = (c) => (c.tipo === "pct" ? 0.01 : c.tipo === "mi" ? 1e6 : 1);
function rotuloMulti(k) { const a = dlg.f[k] || []; return !a.length ? "Todas" : a.length === 1 ? curto(a[0], 22) : `${a.length} selecionadas`; }
// prazo de resgate para o filtro: a soma que aparece na tela (cotização + liquidação), sem o meio dia que a ordenação
// soma aos dias úteis para desempatar
function diasResgateTela(cnpj) {
  const q = st.xp ? xpDe(cnpj) : {}, n = (v) => { const m = String(v ?? "").match(/D\s*\+\s*(\d+)/i); return m ? Number(m[1]) : null; };
  const a = n(q["Cotização"]), d = n(q["Liquidação"]);
  return a == null && d == null ? null : (a || 0) + (d || 0);
}
function rotuloFaixa(v, un = "") {
  if (!v || (v.de == null && v.ate == null)) return "mín. e máx.";
  const n = (x) => br(x, Number.isInteger(x) ? 0 : 1);
  return v.de != null && v.ate != null ? `${n(v.de)} a ${n(v.ate)} ${un}` : v.de != null ? `desde ${n(v.de)} ${un}` : `até ${n(v.ate)} ${un}`;
}
function rotuloData(v) {
  if (!v || (v.de == null && v.ate == null)) return "datas";
  return v.de != null && v.ate != null ? `${fmtData(v.de)} a ${fmtData(v.ate)}` : v.de != null ? `desde ${fmtData(v.de)}` : `até ${fmtData(v.ate)}`;
}
function filtrarLista() {
  const f = dlg.f, q = $("#dlgBusca").value.trim(), tsBusca = termosBusca(q).filter((t) => t.neg || t.v.length >= 3 || /\d{3}/.test(t.v));
  const limiteDia = st.idx.cdi.d[st.idx.cdi.d.length - 1] - 30, ativos = $("#dlgAtivos").checked;
  const soSel = $("#dlgSoSel").checked, marcados = new Set(dlg.sel), cols = colsFundo();
  const txt = cols.filter((c) => c.filtro === "txt" && f[c.k]).map((c) => [c.k, termosBusca(f[c.k])]);
  const lst = cols.filter((c) => c.filtro === "lista" && f[c.k]?.length).map((c) => [c.k, new Set(f[c.k])]);
  const nums = cols.filter((c) => c.filtro === "num" && faixaNum(f[c.k])).map((c) => { const fx = faixaNum(f[c.k]), e = escalaFiltroLista(c);
    return [c.k, fx.min != null ? fx.min * e : -Infinity, fx.max != null ? fx.max * e : Infinity]; });
  const datas = cols.filter((c) => (c.filtro === "data" || c.filtro === "faixa") && f[c.k]).map((c) => [c.k, f[c.k].de ?? -Infinity, f[c.k].ate ?? Infinity]);
  const soXP = st.xp && $("#dlgXP").checked, soAberto = st.xp && $("#dlgXPAberto").checked;
  const textoCol = (x, k) => k === "NOME" ? `${x.NOME || ""} ${st.xp ? xpDe(x.CNPJ)["XP Nome"] || "" : ""}` : k === "CNPJ" ? `${x.CNPJ} ${cnpjFmt(x.CNPJ)}` : String(valFundo(x, k) ?? "");
  return st.lista.filter((x) => {
    if (soSel) return marcados.has(x.CNPJ);
    if (x._soXP && !soXP) return false;                       // fundos sem dados na CVM só aparecem com o filtro da XP
    if (soXP && !st.xp.has(x.CNPJ)) return false;
    if (soAberto && !xpAberto(x.CNPJ)) return false;
    if (ativos && !x._soXP && !(x._dia && x._dia >= limiteDia)) return false;
    if (tsBusca.length) {                                       // busca do topo: nome, gestor ou CNPJ; "-texto" exclui
      const b = (x._buscaN ??= semAcento(`${x._busca} ${x.CNPJ}`));
      for (const t of tsBusca) { const d = t.v.replace(/\D/g, ""), tem = b.includes(t.v) || (d.length >= 3 && x.CNPJ.includes(d)); if (t.neg ? tem : !tem) return false; }
    }
    for (const [k, ts] of txt) if (!casaTermos(textoCol(x, k), ts)) return false;
    for (const [k, vs] of lst) if (!vs.has(valFundo(x, k))) return false;
    for (const [k, a, b] of nums) { const v = valFundo(x, k); if (!(typeof v === "number" && v >= a && v <= b)) return false; }
    for (const [k, a, b] of datas) { const v = k === "_xpResg" ? diasResgateTela(x.CNPJ) : valFundo(x, k); if (!(typeof v === "number" && v >= a && v <= b)) return false; }
    return true;
  });
}
function renderSeletor(soLinhas = false) {
  const soXP = !!st.xp && $("#dlgXP").checked;
  const todos = ordenarFundos(filtrarLista(), "sel"), limite = soXP && dlg.xpTodos ? Infinity : (dlg.limite ||= LIMITE_LISTA);
  const linhas = todos.slice(0, limite), marcados = new Set(dlg.sel);
  // fundos da XP: aviso de quantos ficam de fora do limite, com botões para mostrar todos ou voltar ao padrão
  const av = $("#dlgXPAviso");
  av.hidden = !soXP || todos.length <= LIMITE_LISTA;
  if (!av.hidden) av.innerHTML = (dlg.xpTodos ? `Mostrando todos os <b>${br(todos.length, 0)}</b> fundos da XP.`
      : `Mostrando ${br(linhas.length, 0)} de <b>${br(todos.length, 0)}</b> fundos da XP.`) +
    ` <button class="link" type="button" data-xp-todos="1" ${dlg.xpTodos ? "disabled" : ""}>Mostrar todos</button> · <button class="link" type="button" data-xp-todos="0" ${dlg.xpTodos ? "" : "disabled"}>Voltar a ${LIMITE_LISTA}</button>`;
  dlg.visiveis = linhas.map((f) => f.CNPJ);
  const nSoXP = todos.filter((f) => f._soXP).length, faltam = todos.length - linhas.length;
  $("#dlgInfo").innerHTML = `<b>${br(todos.length, 0)}</b> fundo${pl(todos.length)}` + (nSoXP ? ` · <span class="so-xp">⚠</span> ${br(nSoXP, 0)} só na XP (sem dados na CVM: não dá para calcular)` : "") + (faltam ? ` · mostrando ${br(linhas.length, 0)}` : "") +
    ` · clique no título da coluna para ordenar`;
  const corpo = linhas.map((f) =>
    `<tr class="linha-f${marcados.has(f.CNPJ) ? " marcado" : ""}" data-c="${f.CNPJ}" tabindex="0" title="${marcados.has(f.CNPJ) ? "Selecionado · clique para tirar" : "Clique para selecionar"}">` +
    colsFundo().map((c) => celFundo(f, c)).join("") + "</tr>").join("");
  const rodape = (linhas.length ? "" : `<p class="nota" style="padding:12px">Nenhum fundo com esses filtros.</p>`) +
    (faltam ? `<div class="dlg-mais"><button type="button" class="sec" id="dlgCarregarMais">Carregar mais ${br(Math.min(LIMITE_LISTA, faltam), 0)} <small>(faltam ${br(faltam, 0)})</small></button></div>` : "");
  const tb = $("#dlgTabela tbody");
  if (soLinhas && tb) {                                        // filtros mudaram: troca só as linhas (os campos de filtro ficam intactos)
    tb.innerHTML = corpo;
    $("#dlgTabela .dlg-rodape").innerHTML = rodape;
  } else {
    $("#dlgTabela").innerHTML = `<table class="tb tab-fundos">${cabFundos("sel", true)}<tbody>${corpo}</tbody></table><div class="dlg-rodape">${rodape}</div>`;
    ajustarFiltrosFixos($("#dlgTabela"));
  }
  $("#dlgMarcarVis").textContent = `Selecionar todos os mostrados (${linhas.length})`;
  const selVis = linhas.filter((f) => marcados.has(f.CNPJ)).length;
  $("#dlgTirarVis").textContent = `Tirar os mostrados (${selVis})`; $("#dlgTirarVis").disabled = !selVis;
}
function renderSelDialogo() {
  const lista = ordenarFundos(dlg.sel.map((c) => st.porCnpj.get(c)).filter(Boolean), "selB");
  $("#dlgSel").innerHTML = lista.length ? `<table class="tb tab-fundos rm-ini">${cabFundos("selB", false, "x", "")}<tbody>${lista.map((f) =>
    `<tr><td><button class="cart-rm" data-dlgrm="${f.CNPJ}" type="button" title="Tirar da seleção" aria-label="Tirar ${esc(f.NOME)} da seleção">×</button></td>${colsFundo().map((c) => celFundo(f, c)).join("")}</tr>`).join("")}</tbody></table>`
    : `<p class="nota" style="padding:10px">Nenhum fundo selecionado. Clique nas linhas da tabela de cima.</p>`;
  $("#dlgN").textContent = dlg.sel.length;
  $("#dlgAplicar").textContent = `Aplicar seleção (${dlg.sel.length} fundo${dlg.sel.length === 1 ? "" : "s"})`;
}
// listas com marcação (janela da lista de fundos e janela de envio): clicar e arrastar marca (ou desmarca) as linhas do intervalo,
// como numa planilha. A 1ª linha decide: se estava desmarcada, o arrasto marca; se estava marcada, desmarca. Um clique sem arrastar segue o clique normal.
// Cada lista diz: as linhas (seletor), a caixa que rola, a chave da linha, o que já está marcado e o que fazer ao soltar.
const LISTAS_ARRASTO = [
  { linhas: "#dlgTabela tr.linha-f", caixa: "#dlgTabela", chave: (tr) => tr.dataset.c, marcados: () => new Set(dlg.sel), aplicar: (sel) => {
    dlg.sel = [...dlg.sel.filter((c) => sel.has(c)), ...[...sel].filter((c) => !dlg.sel.includes(c))];      // mantém a ordem; os novos entram no fim
    for (const el of $$("#dlgTabela tr.linha-f")) el.title = dlg.sel.includes(el.dataset.c) ? "Selecionado · clique para tirar" : "Clique para selecionar";
    if ($("#dlgSoSel").checked) renderSeletor();
    renderSelDialogo(); } },
  { linhas: "#envLista tr[data-env]:not(.env-bloq)", caixa: "#envLista", chave: (tr) => tr.dataset.env, marcados: () => new Set(env.marcados),
    aplicar: (sel) => { env.marcados = sel; renderEnviar(); } },
];
const arrasto = { lista: null, moveu: false, recente: false };
const intervaloArrasto = () => (arrasto.ini <= arrasto.fim ? [arrasto.ini, arrasto.fim] : [arrasto.fim, arrasto.ini]);
document.addEventListener("pointerdown", (e) => {
  const L = LISTAS_ARRASTO.find((x) => e.target.closest?.(x.linhas)), tr = L && e.target.closest(L.linhas);
  if (!tr || e.pointerType !== "mouse" || e.button !== 0 || e.target.closest("input, select, button, a, [data-pf]")) return;
  e.preventDefault();                                                    // não seleciona o texto das linhas
  const linhas = [...tr.parentElement.querySelectorAll(L.linhas)], i = linhas.indexOf(tr), base = L.marcados();
  Object.assign(arrasto, { lista: L, moveu: false, linhas, ini: i, fim: i, marcar: !base.has(L.chave(tr)), base });
});
document.addEventListener("pointermove", (e) => {
  const L = arrasto.lista; if (!L) return;
  const box = $(L.caixa), r = box.getBoundingClientRect();              // perto da borda, a lista rola sozinha
  if (e.clientY > r.bottom - 28) box.scrollTop += 14; else if (e.clientY < r.top + 70) box.scrollTop -= 14;
  const tr = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(L.linhas);
  const i = tr ? arrasto.linhas.indexOf(tr) : -1; if (i < 0 || i === arrasto.fim) return;
  arrasto.fim = i; arrasto.moveu = true;
  const [a, b] = intervaloArrasto();
  arrasto.linhas.forEach((el, k) => { const on = k >= a && k <= b ? arrasto.marcar : arrasto.base.has(L.chave(el));
    el.classList.toggle("marcado", on); const cb = el.querySelector("input[type=checkbox]"); if (cb) cb.checked = on; });
});
document.addEventListener("pointerup", () => {
  const L = arrasto.lista; if (!L) return;
  arrasto.lista = null;
  if (!arrasto.moveu) return;
  const [a, b] = intervaloArrasto(), sel = new Set(arrasto.base);
  for (const el of arrasto.linhas.slice(a, b + 1)) arrasto.marcar ? sel.add(L.chave(el)) : sel.delete(L.chave(el));
  arrasto.recente = true; setTimeout(() => { arrasto.recente = false; }, 0);                              // o "click" que vem depois não desfaz
  L.aplicar(sel);
});
function alternarDlg(c) {
  dlg.sel = dlg.sel.includes(c) ? dlg.sel.filter((x) => x !== c) : [...dlg.sel, c];
  const tr = $(`#dlgTabela tr[data-c="${c}"]`);
  if (tr) { tr.classList.toggle("marcado", dlg.sel.includes(c)); tr.title = dlg.sel.includes(c) ? "Selecionado · clique para tirar" : "Clique para selecionar"; }
  if ($("#dlgSoSel").checked && !dlg.sel.includes(c)) renderSeletor();
  renderSelDialogo();
}

// ---------- janela "Colar CNPJs": confere os fundos antes de importar
const col = { lista: [], faltam: [] };
// base / aoConfirmar: para importar em outro lugar (ex.: os fundos de um ranking) em vez da seleção principal
function abrirColar(base = null, aoConfirmar = null) {
  col.base = base; col.aoConfirmar = aoConfirmar;
  $("#colPasso1").hidden = false; $("#colPasso2").hidden = true; $("#colTexto").value = ""; $("#dlgColar").showModal(); $("#colTexto").focus();
}
function lerCnpjs(txt) {
  const out = [];
  for (const m of txt.matchAll(/\d[\d.\/\-]{6,20}\d/g)) { const d = m[0].replace(/\D/g, ""); if (d.length >= 8 && d.length <= 14) out.push(d.padStart(14, "0")); }
  for (const m of txt.toUpperCase().matchAll(/\b[0-9A-Z]{2}\.?[0-9A-Z]{3}\.?[0-9A-Z]{3}\/?[0-9A-Z]{4}-?\d{2}\b/g))      // alfanumérico: só com alguma letra
    if (/[A-Z]/.test(m[0])) out.push(normCnpj(m[0]));
  return [...new Set(out)];
}
function buscarColagem() {
  const cnpjs = lerCnpjs($("#colTexto").value);
  if (!cnpjs.length) { $("#colTexto").focus(); return; }
  col.lista = cnpjs.filter((c) => st.porCnpj.has(c)); col.faltam = cnpjs.filter((c) => !st.porCnpj.has(c));
  $("#colPasso1").hidden = true; $("#colPasso2").hidden = false; $("#colBusca").value = ""; $("#colRes").innerHTML = "";
  renderColagem();
}
function renderColagem() {
  const lista = ordenarFundos(col.lista.map((c) => st.porCnpj.get(c)), "col"), jaSel = new Set(col.base || st.sel);
  $("#colInfo").innerHTML = `<b>${col.lista.length}</b> fundo${pl(col.lista.length)} encontrado${pl(col.lista.length)}` + (col.lista.some((c) => jaSel.has(c)) ? ` · ${col.lista.filter((c) => jaSel.has(c)).length} já estão ${col.aoConfirmar ? "no ranking" : "selecionados"}` : "") +
    (col.faltam.length ? `<br><span class="neg">Não encontrados na base (${col.faltam.length}): ${col.faltam.map(cnpjFmt).join(", ")}</span>` : "");
  recolhivel($("#colInfo"));
  $("#colTabela").innerHTML = lista.length ? `<table class="tb tab-fundos rm-ini">${cabFundos("col", false, "x", "")}<tbody>${lista.map((f) =>
    `<tr${jaSel.has(f.CNPJ) ? ' class="marcado" title="Já está selecionado"' : ""}><td><button class="cart-rm" data-colrm="${f.CNPJ}" type="button" title="Tirar desta importação" aria-label="Tirar ${esc(f.NOME)} desta importação">×</button></td>${colsFundo().map((c) => celFundo(f, c)).join("")}</tr>`).join("")}</tbody></table>`
    : `<p class="nota" style="padding:10px">Nenhum fundo para importar.</p>`;
  $("#colAcrescentar").disabled = $("#colSubstituir").disabled = !col.lista.length;
  const doRk = !!col.aoConfirmar;
  $("#colAcrescentar").innerHTML = `${ico("mais")}Adicionar ${doRk ? "ao ranking" : "aos selecionados"} (${col.lista.length})`;
  $("#colSubstituir").textContent = `${doRk ? "Substituir os fundos do ranking" : "Substituir a seleção"} (${col.lista.length})`;
}

// ---------- grupos salvos (neste navegador)
// grupos de três origens: deste computador (local), meus na conta (meu) e compartilhados pelos colegas (equipe)
const lerGruposLocais = () => mapaSeguro(pref("grupos", {}), grupoSeguro);
function lerGrupos() {
  return juntarSalvos(lerGruposLocais(), "grupo", (it) => ({ cnpjs: it.conteudo?.cnpjs || [] }));
}
// grava só os deste computador (os da conta ficam no Apps Script)
const semInternos = (x) => Object.fromEntries(Object.entries(x).filter(([k]) => !k.startsWith("_")));
const gravarGrupos = (g) => salvar("grupos", Object.fromEntries(Object.entries(g).filter(([, x]) => !x._origem || x._origem === "local").map(([n, x]) => [n, semInternos(x)])));
// ---------- itens salvos (grupos, carteiras, rankings e tipos de cálculo): o que é igual entre eles, num lugar só
// Três origens: deste navegador (local), meus na conta (meu) e compartilhados pelos colegas (equipe).
// juntarSalvos: mapa nome → item; os da conta entram depois dos locais; os dos colegas ganham " · autor" e nomes repetidos "(2)", "(3)"…
function juntarSalvos(locais, tipo, campos) {
  const out = {};
  for (const [n, x] of Object.entries(locais)) out[n] = { ...x, _origem: "local", _nome: n };
  for (const it of st.nuvem?.itens || []) {
    if (it.tipo !== tipo) continue;
    const base = it.meu ? it.nome : `${it.nome} · ${it.autor}`; let k = base, i = 2; while (out[k]) k = `${base} (${i++})`;
    out[k] = { ...campos(it), atualizado: it.atualizado, _origem: it.meu ? "meu" : "equipe", _id: it.id, _autor: it.autor, _comp: it.compartilhado, _nome: it.nome };
  }
  return out;
}
// ordem das listas: favoritos primeiro, depois deste navegador, meus na conta e dos colegas (por autor), e por nome
const ORDEM_ORIGEM = { local: 0, meu: 1, equipe: 2 };
function nomesOrdenados(g, tipoFav, soFav) {
  const fav = (n) => ehFav(tipoFav, g[n]);
  return Object.keys(g).filter((n) => !soFav || fav(n))
    .sort((a, b) => fav(b) - fav(a) || ORDEM_ORIGEM[g[a]._origem] - ORDEM_ORIGEM[g[b]._origem] || (g[a]._autor || "").localeCompare(g[b]._autor || "", "pt-BR") || a.localeCompare(b, "pt-BR"));
}
// nome da cópia de um item de colega: o mesmo nome, ou "nome (de autor)" se eu já tenho um com esse nome
function nomeDaCopia(x, g) {
  const meus = Object.values(g).filter((y) => y._origem !== "equipe").map((y) => y._nome.toLowerCase());
  return meus.includes(x._nome.toLowerCase()) ? `${x._nome} (de ${x._autor})` : x._nome;
}
// salvar na conta não deu certo: oferece guardar só neste computador
const salvarAquiEmVezDaConta = (erro) => confirmar("Não foi possível salvar na conta", `${esc(erro)}<br>Salvar só neste computador?`, "Salvar neste computador");
const erroNeg = (m) => `<span class="neg">${esc(m)}</span>`;
// o que muda entre grupos, carteiras e rankings nas ações da lista (os tipos de cálculo têm ações próprias)
const SALVOS = {
  grupo: { ler: () => lerGrupos(), lerLocais: () => lerGruposLocais(), chave: "grupos", conteudo: (x) => ({ cnpjs: x.cnpjs }), redesenhar: () => renderGrupos(),
    erro: (m) => avisoSel(erroNeg(m)), erroRedesenha: true, copiado: (nome) => avisoSel(`<span class="ok">Grupo "${esc(nome)}" copiado para a sua conta.</span>`),
    excluir: { titulo: "Excluir o grupo?", o: "o grupo", nota: " Os fundos selecionados agora não mudam." } },
  carteira: { ler: () => lerCarteiras(), lerLocais: () => lerCarteirasLocais(), chave: "carteirasSalvas", conteudo: (x) => ({ cart: x.cart }), redesenhar: () => renderCarteirasSalvas(),
    erro: (m) => { $("#cartAviso").innerHTML = erroNeg(m); }, erroRedesenha: true,
    excluir: { titulo: "Excluir a carteira?", o: "a carteira", nota: " A carteira montada agora não muda." } },
  ranking: { ler: () => lerRankings(), lerLocais: () => lerRankingsLocais(), chave: "rankings", conteudo: (x) => conteudoRanking(x.modelo, x.cnpjs, { fixo: x._origem === "meu" && x.fixo }), redesenhar: () => renderRkLista(),
    erro: (m) => avisoSel(erroNeg(m)), erroRedesenha: false, aoExcluir: (n) => rkSel.delete(n),
    excluir: { titulo: "Excluir o ranking?", o: "o ranking", nota: "" } },
};
// item deste navegador → conta (sai do navegador; a estrela de favorito vai junto)
async function salvoParaConta(tipo, n) {
  const S = SALVOS[tipo], x = S.ler()[n]; if (!x) return;
  const r = await salvarNaNuvem({ tipo, nome: x._nome, compartilhado: true, conteudo: S.conteudo(x) });
  if (!r.ok) return S.erro(r.erro);
  moverFav(tipo, x._nome, r.item.id);
  const loc = S.lerLocais(); delete loc[n]; salvar(S.chave, loc); return S.redesenhar();
}
// compartilhar com a equipe / deixar só meu
async function alternarCompartilhado(tipo, n) {
  const S = SALVOS[tipo], x = S.ler()[n]; if (!x) return;
  const r = await salvarNaNuvem({ id: x._id, tipo, nome: x._nome, compartilhado: !x._comp, conteudo: S.conteudo(x) });
  if (!r.ok) S.erro(r.erro); return S.redesenhar();
}
// item de um colega → cópia minha na conta (só minha)
async function copiarSalvo(tipo, n) {
  const S = SALVOS[tipo], g = S.ler(), x = g[n]; if (!x) return;
  const nome = nomeDaCopia(x, g);
  const r = await salvarNaNuvem({ tipo, nome, compartilhado: false, conteudo: S.conteudo(x) });
  if (!r.ok) S.erro(r.erro); else S.copiado?.(nome);
  return S.redesenhar();
}
// excluir: da conta (some de todos os computadores, e da equipe se compartilhado) ou deste navegador
async function excluirSalvo(tipo, n) {
  const S = SALVOS[tipo], E = S.excluir, x = S.ler()[n]; if (!x) return;
  if (!(await confirmar(E.titulo, `Excluir ${E.o} <b>${esc(x._nome)}</b>${x._origem === "meu" ? " da sua conta (some de todos os computadores" + (x._comp ? " e da equipe" : "") + ")" : ""}?${E.nota}`, "Excluir", { perigo: true }))) return;
  if (x._origem === "meu") {
    const r = await apagarDaNuvem(x._id);
    if (!r.ok) { S.erro(r.erro); return S.erroRedesenha ? S.redesenhar() : undefined; }
  } else { const loc = S.lerLocais(); delete loc[n]; salvar(S.chave, loc); }
  S.aoExcluir?.(n); return S.redesenhar();
}
function abrirGrupos() { renderGrupos(); $("#dlgGrupos").showModal(); }
function renderGrupos() {
  const g = lerGrupos(), logado = !!st.nuvem;
  const nomes = nomesOrdenados(g, "grupo", $("#grSoFav").checked);
  $("#grN").textContent = st.sel.length;
  $("#grSalvar").disabled = !st.sel.length; $("#grSalvar").textContent = logado ? "Salvar grupo na conta" : "Salvar grupo";
  $("#grCompBox").hidden = !logado;
  $("#grNomes").innerHTML = nomes.filter((n) => g[n]._origem !== "equipe").map((n) => `<option value="${esc(g[n]._nome)}">`).join("");
  $("#grLista").innerHTML = (logado ? "" : `<p class="nota">Entre na área da equipe para salvar na sua conta (aparece em qualquer computador) e ver os grupos dos colegas.</p>`) +
    (!nomes.length ? `<p class="nota">${$("#grSoFav").checked ? "Nenhum grupo favorito. Clique na estrela ☆ ao lado de um grupo." : "Nenhum grupo salvo ainda. Selecione fundos e salve acima."}</p>` :
    `<table class="tb gr-tab"><thead><tr><th class="t">Grupo</th><th class="t">Onde está</th><th>Fundos</th><th>Atualizado em</th><th class="t">Carregar</th><th class="t"><span class="sr-only">Ações</span></th></tr></thead><tbody>${nomes.map((n) => {
      const x = g[n], aberto = renderGrupos.aberto === n, k = esc(n);
      const acoes = x._origem === "local" ? (logado ? `<button class="sec mini-btn" data-gr-up="${k}" type="button" title="Guarda na sua conta: aparece em qualquer computador e não some se o navegador apagar os dados">${ico("nuvem")}Enviar para a conta</button> ` : "") +
          `<button class="cart-rm" data-gr-del="${k}" type="button" title="Excluir grupo" aria-label="Excluir o grupo ${esc(x._nome)}">${ico("lixo")}</button>`
        : x._origem === "meu" ? `<button class="sec mini-btn" data-gr-comp="${k}" type="button" title="${x._comp ? "Deixar só para você" : "Compartilhar com a equipe"}">${x._comp ? ico("cadeado") + "Deixar só meu" : ico("pessoas") + "Compartilhar"}</button>
          <button class="cart-rm" data-gr-del="${k}" type="button" title="Excluir da sua conta" aria-label="Excluir o grupo ${esc(x._nome)}">${ico("lixo")}</button>`
        : `<button class="sec mini-btn" data-gr-copia="${k}" type="button" title="Cria uma cópia sua, que você pode alterar">⧉ Copiar para mim</button>`;
      return `<tr class="sv-linha-${x._origem}"><td class="t">${botaoFav("grupo", x)}<button class="link gr-ver" data-gr="${k}" title="Ver os fundos">${aberto ? "▾" : "▸"} <b>${esc(x._nome)}</b></button></td><td class="t">${seloOrigem(x)}</td><td>${x.cnpjs.length}</td>
        <td>${x.atualizado ? new Date(x.atualizado).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : ""}</td>
        <td class="t gr-acoes"><button class="sec mini-btn" data-gr-add="${k}" type="button" title="Junta estes fundos aos já selecionados">${ico("mais")}Adicionar</button>
          <button class="prim mini-btn" data-gr-sub="${k}" type="button" title="Tira os selecionados e coloca só os do grupo">Substituir</button></td>
        <td class="t gr-acoes">${acoes}</td></tr>` +
        (aberto ? `<tr class="gr-det"><td colspan="6"><div class="chips">${x.cnpjs.map((c) => `<span class="chip" title="${cnpjFmt(c)}">${esc(curto(st.porCnpj.get(c)?.NOME || cnpjFmt(c) + " (fora da base)", 40))}</span>`).join("")}</div></td></tr>` : "");
    }).join("")}</tbody></table>`);
}
async function salvarGrupo() {
  const nome = $("#grNome").value.trim();
  if (!nome) { $("#grNome").focus(); return; }
  if (!st.sel.length) return;
  const g = lerGrupos();
  // com login: salva na conta (um grupo seu com o mesmo nome é atualizado)
  if (st.nuvem) {
    const ex = Object.values(g).find((x) => x._origem === "meu" && x._nome.toLowerCase() === nome.toLowerCase());
    if (ex && !(await confirmar("Substituir o grupo?", `Você já tem na conta o grupo <b>${esc(ex._nome)}</b> com ${ex.cnpjs.length} fundo${pl(ex.cnpjs.length)}. Substituir pelos ${st.sel.length} fundos selecionados agora?`, "Substituir"))) return;
    const r = await salvarNaNuvem({ id: ex?._id, tipo: "grupo", nome, compartilhado: $("#grComp").checked, conteudo: { cnpjs: [...st.sel] } });
    if (r.ok) { $("#grNome").value = ""; renderGrupos(); avisoSel(`<span class="ok">Grupo "${esc(nome)}" salvo na sua conta${$("#grComp").checked ? " e compartilhado com a equipe" : ""} (${st.sel.length} fundo${pl(st.sel.length)}).</span>`); return; }
    if (!(await salvarAquiEmVezDaConta(r.erro))) return;
  }
  const loc = g[nome]?._origem === "local" ? g[nome] : null;
  if (loc) {
    const r = await confirmar("Substituir o grupo?", `Já existe o grupo <b>${esc(nome)}</b> com ${loc.cnpjs.length} fundo${pl(loc.cnpjs.length)}. Substituir pelos ${st.sel.length} fundos selecionados agora?`, "Substituir");
    if (!r) return;
  }
  g[nome] = { cnpjs: [...st.sel], atualizado: new Date().toISOString() };
  gravarGrupos(g); $("#grNome").value = ""; renderGrupos();
  avisoSel(`<span class="ok">Grupo "${esc(nome)}" salvo com ${st.sel.length} fundo${pl(st.sel.length)}.</span>`);
}
function carregarGrupo(nome, substituir) {
  const x = lerGrupos()[nome]; if (!x) return;
  if (substituir) st.sel = [];
  const { ok, faltam } = adicionar(x.cnpjs);
  $("#dlgGrupos").close();
  avisoSel(`<span class="ok">Grupo "${esc(nome)}": ${ok} fundo${pl(ok)} ${substituir ? "carregado" : "adicionado"}${pl(ok)}.</span>` +
    (faltam.length ? `<br><span class="neg">${faltam.length} fora da base atual: ${faltam.map(cnpjFmt).join(", ")}</span>` : ""));
}
function exportarGrupos() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ tipo: "grupos-de-fundos", versao: 1, grupos: lerGrupos() }, null, 1)], { type: "application/json" }));
  a.download = `grupos_de_fundos_${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function importarGrupos(arquivo) {
  let dados;
  try { dados = JSON.parse(await arquivo.text()); } catch { await avisar("Arquivo inválido", "Não foi possível ler o arquivo. Use um .json gerado por Exportar grupos."); return; }
  const novos = dados?.grupos || {}, g = lerGrupos();
  const validos = Object.entries(novos).filter(([n, x]) => n && Array.isArray(x?.cnpjs));
  const repetidos = validos.filter(([n]) => g[n]).map(([n]) => n);
  let sobrescrever = true;
  if (repetidos.length) {
    const r = await perguntar("Grupos com o mesmo nome", `Já existe${repetidos.length === 1 ? "" : "m"} ${repetidos.length} grupo${pl(repetidos.length)} com o mesmo nome: <b>${repetidos.map(esc).join(", ")}</b>.`,
      [{ rot: "Cancelar", v: null }, { rot: "Manter os meus", v: false }, { rot: "Substituir pelos do arquivo", v: true, classe: "prim" }]);
    if (r == null) return; sobrescrever = r;
  }
  let n = 0;
  for (const [nome, x] of validos) if (!g[nome] || sobrescrever) { g[nome] = { cnpjs: cnpjsSeguros(x.cnpjs), atualizado: instanteSeguro(x.atualizado) || new Date().toISOString() }; n++; }
  gravarGrupos(g); renderGrupos();
  avisoSel(`<span class="ok">${n} grupo${pl(n)} importado${pl(n)}.</span>`);
}

// ---------- eventos da seleção
document.addEventListener("click", async (e) => {
  const t = e.target;
  if (t.id === "abrirSeletor") return abrirSeletor();
  if (t.id === "abrirColar") return abrirColar();
  if (t.id === "abrirGrupos") return abrirGrupos();
  if (t.closest?.("[data-fechar-dlg]")) return t.closest("dialog").close();
  const bo = t.closest?.("button.ord-f");
  if (bo) { clicarOrdem(bo.dataset.tab, bo.dataset.col, bo.dataset.txt === "1");
    const fn = ({ sel: renderSeletor, selB: renderSelDialogo, col: renderColagem, relDest: renderDestRel, rkEd: renderEditorRk })[bo.dataset.tab];
    if (fn) manterRolagem(bo, fn); return; }
  // janela da lista
  const lf = t.closest?.("#dlgTabela tr.linha-f");
  if (lf && !t.closest("input, select, button") && !arrasto.recente) return alternarDlg(lf.dataset.c);
  if (t.dataset?.dlgrm) { dlg.sel = dlg.sel.filter((c) => c !== t.dataset.dlgrm); renderSeletor(); renderSelDialogo(); return; }
  if (t.id === "dlgMarcarVis") { dlg.sel = [...new Set([...dlg.sel, ...(dlg.visiveis || [])])]; renderSeletor(); renderSelDialogo(); return; }
  if (t.id === "dlgTirarVis") { const vis = new Set(dlg.visiveis || []); dlg.sel = dlg.sel.filter((c) => !vis.has(c)); renderSeletor(); renderSelDialogo(); return; }
  const xt = t.closest?.("[data-xp-todos]");
  if (xt) { dlg.xpTodos = xt.dataset.xpTodos === "1"; renderSeletor(); return; }
  if (t.id === "dlgLimparSel") { if (dlg.sel.length && !(await confirmar("Limpar a seleção?", `Tirar os ${dlg.sel.length} fundos marcados?`, "Limpar", { perigo: true }))) return;
    dlg.sel = []; renderSeletor(); renderSelDialogo(); return; }
  if (t.id === "dlgLimparFiltros") { dlg.f = {}; dlg.limite = LIMITE_LISTA; fecharPopLista(); $("#dlgBusca").value = ""; $("#dlgSoSel").checked = false; delete st.ord.sel; renderSeletor(); return; }
  if (t.id === "dlgAplicar") {
    const lista = dlg.sel.filter((c) => st.porCnpj.has(c));
    $("#seletor").close();
    if (dlg.aoAplicar) { const f = dlg.aoAplicar; dlg.aoAplicar = null; return f(lista); }
    st.sel = lista; atualizarSidebar(); avisoSel(`<span class="ok">${st.sel.length} fundo${pl(st.sel.length)} selecionado${pl(st.sel.length)}.</span>`); return;
  }
  if (t.id === "dlgCancelar") return $("#seletor").close();
  // janela de colar
  if (t.id === "colBuscar") return buscarColagem();
  if (t.id === "colVoltar") { $("#colPasso1").hidden = false; $("#colPasso2").hidden = true; return; }
  if (t.dataset?.colrm) { col.lista = col.lista.filter((c) => c !== t.dataset.colrm); return renderColagem(); }
  const ca = t.closest?.("#colRes button.add");
  if (ca) { if (!col.lista.includes(ca.dataset.c)) col.lista.push(ca.dataset.c); $("#colBusca").value = ""; $("#colRes").innerHTML = ""; return renderColagem(); }
  if (t.id === "colAcrescentar" || t.id === "colSubstituir") {
    if (col.aoConfirmar) { const f = col.aoConfirmar; col.aoConfirmar = null; $("#dlgColar").close(); return f([...col.lista], t.id === "colSubstituir"); }
    if (t.id === "colSubstituir") st.sel = [];
    const { ok } = adicionar(col.lista); $("#dlgColar").close();
    avisoSel(`<span class="ok">${ok} fundo${pl(ok)} ${t.id === "colSubstituir" ? "importado" + pl(ok) + ", substituindo a seleção anterior" : "adicionado" + pl(ok)}.</span>`); return;
  }
  // grupos
  if (t.id === "grSalvar") return salvarGrupo();
  if (t.id === "grExportar") return exportarGrupos();
  const gv = t.closest?.("[data-gr]");
  if (gv) { renderGrupos.aberto = renderGrupos.aberto === gv.dataset.gr ? null : gv.dataset.gr; return renderGrupos(); }
  if (t.dataset?.grAdd) return carregarGrupo(t.dataset.grAdd, false);
  if (t.dataset?.grSub) {
    const n = t.dataset.grSub;
    if (st.sel.length && !(await confirmar("Substituir a seleção?", `Os ${st.sel.length} fundos selecionados agora saem e entram os ${lerGrupos()[n]?.cnpjs.length || 0} do grupo <b>${esc(n)}</b>.`, "Substituir"))) return;
    return carregarGrupo(n, true);
  }
  if (t.dataset?.grDel) return excluirSalvo("grupo", t.dataset.grDel);
  if (t.dataset?.grUp) return salvoParaConta("grupo", t.dataset.grUp);       // grupo deste computador -> conta (e sai do computador)
  if (t.dataset?.grComp) return alternarCompartilhado("grupo", t.dataset.grComp);
  if (t.dataset?.grCopia) return copiarSalvo("grupo", t.dataset.grCopia);  // grupo de um colega -> cópia minha
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.("#dlgTabela tr.linha-f")) { e.preventDefault(); alternarDlg(e.target.dataset.c); }
  if (e.key === "Enter" && e.target.id === "grNome") { e.preventDefault(); salvarGrupo(); }
});
let tFiltro;
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "dlgBusca" || (t.dataset?.filtro && t.closest("#dlgTabela") && t.tagName === "INPUT")) {
    if (t.dataset?.filtro) dlg.f[t.dataset.filtro] = t.value;
    dlg.limite = LIMITE_LISTA;
    clearTimeout(tFiltro); tFiltro = setTimeout(() => renderSeletor(true), 220);
  }
  if (t.id === "colBusca") {
    const r = buscar(t.value, 8, (f) => !col.lista.includes(f.CNPJ));
    $("#colRes").innerHTML = t.value.trim().length < 3 ? "" : r.length ? r.map((f) => `<button class="add" data-c="${f.CNPJ}" title="${esc(f.NOME)}">＋ ${esc(curto(f.NOME, 60))}<small>${cnpjFmt(f.CNPJ)}</small></button>`).join("")
      : `<p class="nota">Nada encontrado.</p>`;
  }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset?.filtro && t.tagName === "SELECT") { dlg.f[t.dataset.filtro] = t.value; renderSeletor(); }
  else if (t.id === "dlgAtivos" || t.id === "dlgSoSel") { dlg.limite = LIMITE_LISTA; renderSeletor(true); }
  else if (t.id === "grImportar" && t.files[0]) { importarGrupos(t.files[0]); t.value = ""; }
});


st.selAberta = true;                                                        // lista dos selecionados aberta: é o que vai ser calculado
document.addEventListener("click", (e) => { if (e.target.id === "selMostrar") { st.selAberta = !st.selAberta; atualizarSidebar(); } });

// aviso longo (ex.: lista de fundos fora do cálculo): mostra até 2 linhas e um botão para ver o resto
function recolhivel(el) {
  if (!el) return;
  el.classList.add("recolhe");
  let b = el.nextElementSibling;
  if (!b?.classList.contains("recolhe-btn")) { el.insertAdjacentHTML("afterend", `<button type="button" class="link recolhe-btn" hidden></button>`); b = el.nextElementSibling; }
  requestAnimationFrame(() => {
    el.classList.remove("aberto");
    const passa = el.scrollHeight > el.clientHeight + 2;                 // mede recolhido: passa de 2 linhas?
    const aberto = passa && el.dataset.aberto === "1";
    el.classList.toggle("aberto", aberto);
    b.hidden = !passa; b.textContent = aberto ? "mostrar menos" : "mostrar tudo";
    b.setAttribute("aria-expanded", String(aberto));
  });
}
document.addEventListener("click", (e) => {
  const b = e.target.closest?.(".recolhe-btn"); if (!b) return;
  const el = b.previousElementSibling; el.dataset.aberto = el.dataset.aberto === "1" ? "" : "1"; recolhivel(el);
});

// cabeçalho fixo com várias linhas (grupos, títulos e filtros): cada linha gruda logo abaixo da anterior,
// com as alturas medidas (títulos podem ter 2 linhas). Roda sempre que uma tabela com filtros é desenhada.
function ajustarFiltrosFixos(raiz = document) {
  for (const tb of raiz.querySelectorAll("table")) {
    const linhas = [...tb.querySelectorAll(":scope > thead > tr")];
    if (!linhas.some((r) => r.classList.contains("filtros") || r.classList.contains("mediana"))) continue;
    const alturas = linhas.map((r) => r.getBoundingClientRect().height);
    if (alturas.some((h) => !h)) continue;                                   // tabela escondida: mede quando aparecer
    let acc = 0;
    linhas.forEach((r, i) => { if (i) for (const th of r.children) th.style.top = `${acc}px`; acc += alturas[i]; });
  }
}
let filtrosPend = false;
const agendarFiltrosFixos = () => { if (filtrosPend) return; filtrosPend = true; requestAnimationFrame(() => { filtrosPend = false; ajustarFiltrosFixos(); }); };
new MutationObserver((ms) => { if (ms.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches?.("table, .tb-wrap") || n.querySelector?.("tr.filtros, tr.mediana"))))) agendarFiltrosFixos(); })
  .observe(document.body, { childList: true, subtree: true });
addEventListener("resize", agendarFiltrosFixos);
// ============================== cálculo ==============================
function apelidos(cnpjs) {
  const out = {}, usados = new Set();
  for (const c of cnpjs) {
    let n = curto(st.porCnpj.get(c)?.NOME || c);
    if (usados.has(n)) n = `${n} (${c.slice(8, 12)}-${c.slice(12)})`;
    usados.add(n); out[c] = n;
  }
  return out;
}
// todos os períodos já são calculados: trocar a marcação na lateral não deixa o resultado desatualizado (só o personalizado)
const paramsAtuais = () => JSON.stringify({ sel: st.sel, pers: st.periodos.has("Personalizado"), mes: $("#refMes").value, ano: $("#refAno").value,
  ini: $("#pIni").value, fim: $("#pFim").value, peso: $("#peso").value, pp: !!st.pesoPeriodo });

// Fundo que parou de enviar cotas antes da data final comum: cancelado, em liquidação ou sem dados recentes.
// Atrasos curtos (até 7 dias) são normais no envio à CVM e não são marcados.
const DIAS_PARADO = 7;
function situacaoParado(f, cad, fimComum) {
  const ult = f.d[f.d.length - 1], sit = String(cad.SITUACAO || "");
  if (fimComum == null || fimComum - ult <= DIAS_PARADO) return null;
  const rot = /cancel/i.test(sit) ? "Cancelado" : /liquida/i.test(sit) ? "Em liquidação" : "Sem cotas recentes";
  return { rot, ult, txt: `${rot} · última cota em ${fmtData(ult)}${sit && !/cancel|liquida/i.test(sit) ? " · situação na CVM: " + sit : ""}` };
}
const marcaParado = (l) => (l && l._parado ? `<span class="parado" title="${esc(l._parado.txt)}">⊘</span>` : "");

async function calcular() {
  await chartPronto;
  const barra = $("#progresso");
  barra.hidden = false;
  const t0 = performance.now();
  const sel = [...st.sel];
  try {
    barraPct(barra.firstElementChild, 5);
    $("#progTxt").textContent = "baixando cotas…";
    abrirCarga(sel);
    const fundos = await carregarFundosCancelavel(sel, (feitos, total, ev) => {
      barraPct(barra.firstElementChild, 5 + 75 * feitos / total);
      $("#progTxt").textContent = `baixando cotas · ${feitos}/${total} fundo${pl(total)}`;
      atualizarCarga(feitos, total, ev);
    });
    $("#progTxt").textContent = "calculando…";
    faseCarga("calculando as métricas…", 92);
    await new Promise((r) => setTimeout(r, 30));
    const [ma, mm] = $("#refMes").value.split("-").map(Number);
    // data final comum: a cota mais recente entre os fundos selecionados
    let fimComum = -Infinity;
    for (const f of fundos.values()) if (f.d.length) fimComum = Math.max(fimComum, f.d[f.d.length - 1]);
    if (!Number.isFinite(fimComum)) fimComum = undefined;
    // fim dos períodos de N meses: a data mais recente da base ("Dados da CVM até"), não a última cota dos fundos escolhidos.
    // Fundo sem cota nesse intervalo fica de fora (com aviso); o que parou no meio vai até a própria última cota (⊘).
    const fimDados = st.meta ? diaDe(new Date(st.meta.ultimo_dado)) : undefined;
    const fimPer = fimDados == null ? fimComum : Math.max(fimDados, fimComum ?? -Infinity);
    // "Ótimo": começa na 1ª cota do fundo mais novo da seleção (daí em diante todos têm cotas)
    let iniOtimo = -Infinity;
    for (const f of fundos.values()) if (f.d.length) iniOtimo = Math.max(iniOtimo, f.d[0]);
    const opc = { ref: null, ini: diaDe(new Date($("#pIni").value)), fim: diaDe(new Date($("#pFim").value)), fimComum: fimPer,
      iniOtimo: Number.isFinite(iniOtimo) ? iniOtimo : undefined };
    const peso = Number($("#peso").value) / 100;
    const apel = apelidos(sel);
    const res = { apelidos: apel, fundos, periodos: {}, fimComum, fimPer, sel };
    // calcula todos os períodos (a barra do topo troca entre eles sem novo cálculo); o personalizado só se estiver marcado
    for (const per of PERIODOS.filter((p) => p !== "Personalizado" || st.periodos.has(p))) {
      const ref = per === "Mês" ? diaYMD(ma, mm, 15) : per === "Mês anterior" ? somarMeses(diaYMD(ma, mm, 15), -1) : per === "Ano" ? diaYMD(Number($("#refAno").value), 1, 1) : null;
      const linhas = [], semDados = [], series = new Map();
      for (const c of sel) {
        const f = fundos.get(c);
        const r = f ? calcularFundo(f, st.idx.ibov, per, peso, { ...opc, ref, ...opcPeso() }) : null;
        if (!r) { semDados.push(c); continue; }
        const cad = st.porCnpj.get(c) || {};
        Object.assign(r, { _c: c, _parado: situacaoParado(f, cad, fimPer), _gestor: cad.GESTOR || "", "Fundo": cad.NOME, "CNPJ": cnpjFmt(c),
          "Classificação CVM": cad.CLASSIFICACAO_CVM || "", "Classificação ANBIMA": cad.CLASSIFICACAO_ANBIMA || "",
          "Objetivo de retorno": cad.INDICADOR_DESEMPENHO || "N/D" });
        linhas.push(r);
        series.set(c, serieAcumulada(f, r["Data Inicial"], r["Data Final"]));
      }
      res.periodos[per] = { linhas, semDados, series };
    }
    st.res = res; st.params = paramsAtuais(); st.zoom = {}; st.zoomG = {};
    st.perAtivo = PERIODOS.find((p) => st.periodos.has(p)) || Object.keys(res.periodos)[0];     // abre no primeiro período marcado na lateral
    // janela móvel: padrão de 5 anos de aplicações até a última cota
    if (fimComum != null) {
      if (!$("#jmFim").value || st.jmFimAuto !== false) $("#jmFim").value = isoDe(fimComum);
      if (!$("#jmIni").value || st.jmIniAuto !== false) $("#jmIni").value = isoDe(somarMeses(fimComum, -60));
      calcularJM();
    }
    sincronizarUrl();
    barraPct(barra.firstElementChild, 100);
    faseCarga("montando tabelas e gráficos…", 96);
    await new Promise((r) => setTimeout(r, 30));
    mostrarPagina(st.pagina === "xp" ? "xp" : "analise");          // na página dos Fundos XP, os resultados aparecem lá
    renderResultado();
    const nCalc = Object.values(res.periodos).reduce((s, p) => s + p.linhas.length, 0);
    $("#progTxt").textContent = nCalc ? `pronto em ${br((performance.now() - t0) / 1000, 1)} s` : "Nenhum fundo com cotas no período escolhido.";
    $("#progTxt").classList.toggle("neg", !nCalc);
    fecharCarga();
    atualizarEspaco();
    const recValor = D.recusadasPorValor ? [...D.recusadasPorValor()] : [];
    if (recValor.length) avisoSel(`<span class="neg">${recValor.length} cota${pl(recValor.length)} da XP ignorada${pl(recValor.length)} por valor muito diferente da última cota da CVM: ` +
      `${recValor.slice(0, 3).map(([c]) => esc(curto(st.porCnpj.get(c)?.NOME || cnpjFmt(c), 40))).join("; ")}${recValor.length > 3 ? "…" : ""}. O cálculo usou a cota da CVM.</span>`);
  } catch (e) {
    $("#progTxt").textContent = e.message === INTERROMPIDO ? "Carregamento interrompido." : `Não foi possível calcular (${e.message}). Confira a conexão e clique em Calcular de novo.`;
    if (e.message === INTERROMPIDO) barra.hidden = true;
    fecharCarga(e.message);
    if (e.message !== INTERROMPIDO) console.error(e);
  }
}
function avisoDesatualizado() {
  const el = $("#avisoMudou");
  if (el) el.hidden = !st.res || st.params === paramsAtuais();
}

// ---------- janela móvel (usa as cotas já carregadas; o botão Atualizar não baixa nada)
function calcularJM() {
  const res = st.res; if (!res) return;
  const ini = $("#jmIni").value, fim = $("#jmFim").value, meses = Math.max(1, Math.min(240, Number($("#jmMeses").value) || 12));
  if (!ini || !fim) return;
  const b = st.jmBench;
  let bench = b.tipo === "n" ? "" : b.v, nomeB = b.tipo === "n" ? "" : b.rot, cBench = null;
  if (b.tipo === "f") {                                   // outro fundo como benchmark (precisa estar calculado)
    const g = res.fundos.get(b.v);
    if (!g) { st.jmBench = { tipo: "i", v: "CDI", rot: "CDI" }; definirCombo("cbJmBench", "CDI"); bench = "CDI"; nomeB = "CDI"; }
    else { bench = { fundo: g }; cBench = b.v; }
  }
  const p = { bench, meses, ini: diaDe(new Date(ini)), fim: diaDe(new Date(fim)) };
  const porFundo = [];
  for (const c of res.sel) {
    if (c === cBench) continue;                           // o próprio benchmark fica de fora
    const f = res.fundos.get(c); if (!f) continue;
    const linhas = janelaMovel(f, st.idx, p);
    const resumo = linhas.length ? resumoJanela(linhas) : null;
    if (resumo) porFundo.push({ c, linhas, resumo });
  }
  res.jm = { p, porFundo, nomeB };
}

// ============================== tabelas ==============================
// cor do número por sinal: variáveis do tema (contraste mínimo de 4,5 no claro e no escuro)
function corSinal(v) { return typeof v === "number" && !Number.isNaN(v) ? (v > 0 ? "color:var(--pos)" : v < 0 ? "color:var(--neg)" : "") : ""; }
// 3 a 4 casas (0,001 · 0,0071 · 0,0002): sem perder os valores pequenos; o zero sai sem sinal
const NF34 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 4 });
const br3 = (v) => (typeof v === "number" && Number.isFinite(v) ? NF34.format(v || 0) : "");
// ===== formatos (início) — cada tipo de valor num lugar só: como sai nas tabelas da tela, no relatório (PDF/PNG), no Excel e
// no gráfico de quadrantes. Um tipo novo entra aqui uma vez (antes eram cinco tabelas separadas).
const NF8 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 8, maximumFractionDigits: 8, useGrouping: false });
const numOu = (f) => (v) => (typeof v === "number" ? f(v) : v ?? "");             // número formatado; texto passa como veio
const TIPOS_VALOR = {
  pct: { tela: (v) => brPct(v), rel: (v) => brPct(v), excel: "0.00%", quad: (v) => brPct(v, 2) },
  pct0: { rel: (v) => brPct(v, 0), excel: "0%" },
  pct6: { rel: (v) => brPct(v, 4), excel: "0.0000%" },
  num: { tela: numOu((v) => br(v, 4)), rel: (v) => br(v, 4), excel: "0.0000", quad: (v) => br(v, 2) },
  num2: { tela: numOu((v) => br(v, 2)), rel: (v) => br(v, 2), excel: "0.00", quad: (v) => br(v, 2) },
  num3: { tela: numOu(br3), rel: br3, excel: "0.000#", quad: br3 },                 // Índice de Dor: número (0,001), não percentual
  int: { tela: (v) => (typeof v === "number" ? br(v, 0) : ""), rel: (v) => br(v, 0), excel: "0", quad: (v) => br(v, 0) },
  valor: { tela: (v) => br(v, 2), rel: (v) => br(v, 2), excel: "#,##0.00", quad: (v) => (Math.abs(v) >= 1e6 ? `R$ ${br(v / 1e6, 1)} mi` : `R$ ${br(v / 1e3, 0)} mil`) },
  data: { tela: numOu(fmtData), rel: fmtData, excel: "dd/mm/yyyy" },
  cota: { rel: (v) => NF8.format(v), excel: "0.00000000" },
  txt: { tela: (v) => v ?? "" },
};
const formatosDe = (lado) => Object.fromEntries(Object.entries(TIPOS_VALOR).filter(([, t]) => t[lado]).map(([k, t]) => [k, t[lado]]));
const FMT = formatosDe("tela");                     // tabelas, painel do fundo e listas
const FORMATO_EXCEL = formatosDe("excel");          // formato numérico das colunas no Excel
const FORMATO_QUAD = formatosDe("quad");            // eixos e tabela do gráfico de quadrantes
// célula do relatório (PDF/PNG): vazio → ""; texto passa como veio; número no formato do tipo
function fmtCel(v, tipo) {
  if (v == null || v === "") return "";
  if (typeof v !== "number") return String(v);
  return TIPOS_VALOR[tipo]?.rel?.(v) ?? String(v);
}
// ===== formatos (fim)
// destaque: o texto digitado no topo ou, durante a geração de um relatório, a lista de fundos escolhida na janela de download
const casa = (termo, ...textos) => {
  if (st.destExtra && textos.some((x) => st.destExtra.has(String(x ?? "")))) return true;
  const t = semAcento(termo).trim(); if (!t) return false;
  const dig = t.replace(/\D/g, "");
  return textos.some((x) => { x = String(x ?? ""); return contemTexto(x, t) || (dig.length >= 4 && x.replace(/\D/g, "").includes(dig)); });
};

// ---------- ordenação por clique no título: 1º clique ordena (maior primeiro; A→Z em textos), 2º inverte, 3º volta ao padrão
// redesenha uma tabela (ex.: ao ordenar) mantendo a rolagem horizontal/vertical dela e o foco no título clicado
function manterRolagem(botao, redesenhar) {
  const wrap = botao.closest(".tb-wrap, .dlg-tab"), cont = wrap?.parentElement;
  const irmas = cont ? [...cont.querySelectorAll(".tb-wrap, .dlg-tab")] : [], i = irmas.indexOf(wrap);
  const sx = wrap?.scrollLeft || 0, sy = wrap?.scrollTop || 0, yPag = scrollY;
  const focado = document.activeElement === botao, col = botao.dataset.col;
  redesenhar();
  const novo = wrap?.isConnected ? wrap : cont ? [...cont.querySelectorAll(".tb-wrap, .dlg-tab")][i] : null;
  if (novo) {
    novo.scrollLeft = sx; novo.scrollTop = sy;
    if (focado && col != null) [...novo.querySelectorAll("button.ord, button.ord-f")].find((b) => b.dataset.col === col)?.focus({ preventScroll: true });
  }
  if (Math.abs(scrollY - yPag) > 1) scrollTo(scrollX, yPag);
}
// mesma ideia de manterRolagem, para redesenhos que não vêm de um título de coluna (ex.: interruptor do gross up)
function redesenharMantendo(cont, redesenhar) {
  const wraps = cont ? [...cont.querySelectorAll(".tb-wrap")] : [], pos = wraps.map((w) => [w.scrollLeft, w.scrollTop]), yPag = scrollY;
  redesenhar();
  const novos = cont ? [...cont.querySelectorAll(".tb-wrap")] : [];
  novos.forEach((w, i) => { if (pos[i]) { w.scrollLeft = pos[i][0]; w.scrollTop = pos[i][1]; } });
  if (Math.abs(scrollY - yPag) > 1) scrollTo(scrollX, yPag);
}
function clicarOrdem(tab, col, texto) {
  const ini = texto ? 1 : -1, o = st.ord[tab];
  if (!o || o.col !== col) st.ord[tab] = { col, dir: ini };
  else if (o.dir === ini) st.ord[tab] = { col, dir: -ini };
  else delete st.ord[tab];
}
function ordenar(linhas, tab, colunas) {
  const o = st.ord[tab]; if (!o) return linhas;
  const c = colunas.find((x) => x.chave === o.col);
  const val = (l) => (c?.valor ? c.valor(l) : l[o.col]);
  return [...linhas].sort((a, b) => {
    const x = val(a), y = val(b), nx = typeof x === "number" && !Number.isNaN(x), ny = typeof y === "number" && !Number.isNaN(y);
    if (nx && ny) return (x - y) * o.dir;
    if (nx !== ny) return nx ? -1 : 1;                     // vazios e textos (ex.: "Intervalo muito curto") no fim
    if (x == null || x === "") return 1; if (y == null || y === "") return -1;
    return String(x).localeCompare(String(y), "pt-BR") * o.dir;
  });
}

// ---------- agrupamento por categoria, com grupos recolhíveis (guardados neste navegador)
function agruparLinhas(linhas, tab, campo, info) {
  const grupos = new Map();
  for (const l of linhas) { const g = campo(l) || "Sem classificação"; if (!grupos.has(g)) grupos.set(g, []); grupos.get(g).push(l); }
  const nomes = [...grupos.keys()].sort((a, b) => (a === "Sem classificação") - (b === "Sem classificação") || a.localeCompare(b, "pt-BR"));
  const out = [];
  for (const g of nomes) {
    const membros = grupos.get(g), chave = `${tab}|${st.agrupar}|${g}`;
    out.push({ _cab: true, chave, rotulo: g, info: info(membros), n: membros.length });
    for (const l of membros) out.push({ ...l, _g: chave });
  }
  return out;
}
function alternarGrupo(chave) {
  if (chave.startsWith("comp|")) { st.comp.abertos.has(chave) ? st.comp.abertos.delete(chave) : st.comp.abertos.add(chave); return renderCompTabela(); }
  st.fechados.has(chave) ? st.fechados.delete(chave) : st.fechados.add(chave);
  salvar("gruposFechados", [...st.fechados]);
  if (chave.startsWith("cartAtivos:")) return renderCompResumo();         // grupos das tabelas da comparação
  if (chave.startsWith("cartAtivos|")) return renderCartResumo();         // grupos da tabela de desempenho da carteira
  renderMetricas();
}

// ---------- tabela HTML: cabeçalho fixo, 1ª(s) colunas fixas, zebra, destaque, ordenação e grupos de linhas
// título com uma palavra por linha: palavras de até 2 letras ("%", "+", "de") ficam com a vizinha e parênteses ficam inteiros
function tituloQuebrado(nome) {
  const brutos = String(nome ?? "").split(/\s+/).filter(Boolean), w = [];
  for (let i = 0; i < brutos.length; i++) {                                    // junta o que está entre parênteses
    let t = brutos[i];
    if (t.startsWith("(") && !t.endsWith(")")) while (i + 1 < brutos.length && !t.endsWith(")")) t += " " + brutos[++i];
    w.push(t);
  }
  const out = [];
  for (let i = 0; i < w.length; i++) {
    let t = w[i];
    while (t.length <= 2 && i + 1 < w.length) t += "\u00a0" + w[++i];
    if (t.length <= 2 && out.length) out[out.length - 1] += "\u00a0" + t; else out.push(t);
  }
  // no m\u00e1ximo 3 linhas, com a menor largura poss\u00edvel: at\u00e9 3 palavras, uma por linha; mais que isso, a menor largura
  // (em letras) em que as palavras cabem em 3 linhas ("Maior Per\u00edodo / em Dias / Underwater")
  if (out.length <= 3) return out.map((x) => esc(x)).join("<br>");
  const quebra = (larg) => out.reduce((ls, p) => { const u = ls[ls.length - 1]; if (u && (u + " " + p).length <= larg) ls[ls.length - 1] = u + " " + p; else ls.push(p); return ls; }, []);
  let larg = Math.max(...out.map((x) => x.length)), linhas = quebra(larg);
  while (linhas.length > 3) linhas = quebra(++larg);
  return linhas.map((x) => esc(x)).join("<br>");
}
// texto longo (nome, classificação, gestor…) à esquerda; o resto (números, datas, CNPJ, selos e símbolos) centralizado
const aEsquerda = (c) => c.esquerda ?? (c.tipo === "txt" && !c.centro);
const tituloHTML = (c) => (c.linhas ? c.linhas.map((x) => `<span class="th-l">${esc(x)}</span>`).join("<br>") : tituloQuebrado(c.nome));
// ---------- filtros por coluna (todas as tabelas ordenáveis): texto = lista dos valores (ou "contém…"); números = maior/menor/igual/entre
// os valores digitados estão na unidade da tela: % já multiplicado por 100; PL em R$ milhões
st.filtrosTab = {};
const FILTRO_MIN_LINHAS = 10, FILTRO_MAX_OPCOES = 60;
const OPS_FILTRO = { ">": "maior que", ">=": "maior ou igual a", "<": "menor que", "<=": "menor ou igual a", "=": "igual a", "entre": "entre" };
const valorCol = (c, l) => (c.valor ? c.valor(l) : l[c.chave]);
const semTags = (h) => String(h ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
const escalaFiltro = (c) => c.escala ?? (c.tipo === "pct" ? 100 : 1);
const colNumerica = (c) => ["pct", "num", "num2", "num3", "int", "valor"].includes(c.tipo);
const colFiltravel = (c) => c.ord !== false && (c.tipo !== "data" || c.filtroData) && c.chave !== "_hubId" && !c.semFiltro;
function textoCel(c, l) {                                   // o texto que aparece na célula (ou o valor cru, quando a célula é só um símbolo)
  const v = valorCol(c, l), raw = l[c.chave];
  const t = c.html ? semTags(c.html(v, l)) : String((FMT[c.tipo] || FMT.txt)(v) ?? "");
  return t || (raw == null ? "" : String(raw));
}
function passaFiltros(tab, colunas, l) {
  const fs = st.filtrosTab[tab]; if (!fs) return true;
  for (const [k, f] of Object.entries(fs)) {
    const c = colunas.find((x) => x.chave === k); if (!c) continue;
    if (f.t === "s") { if (textoCel(c, l) !== f.v) return false; }
    else if (f.t === "c") { if (!semAcento(textoCel(c, l)).includes(semAcento(f.v))) return false; }
    else if (f.t === "n") {
      const v0 = valorCol(c, l); if (typeof v0 !== "number" || !Number.isFinite(v0)) return false;
      const v = v0 * escalaFiltro(c), tol = c.tipo === "int" ? 0.5 : 0.005;
      if (f.op === ">" && !(v > f.a)) return false; if (f.op === ">=" && !(v >= f.a - 1e-9)) return false;
      if (f.op === "<" && !(v < f.a)) return false; if (f.op === "<=" && !(v <= f.a + 1e-9)) return false;
      if (f.op === "=" && !(Math.abs(v - f.a) <= tol)) return false;
      if (f.op === "entre" && !(v >= Math.min(f.a, f.b) - 1e-9 && v <= Math.max(f.a, f.b) + 1e-9)) return false;
    }
    else if (f.t === "d") {                                         // datas: a partir de (a) e/ou até (b), em dias
      const v = valorCol(c, l); if (typeof v !== "number") return false;
      if (f.a != null && v < f.a) return false; if (f.b != null && v > f.b) return false;
    }
  }
  return true;
}
// linhas que passam nos filtros (usado também pelo gráfico de quadrantes)
const filtrarLinhas = (tab, colunas, linhas) => linhas.filter((l) => l._cab || passaFiltros(tab, colunas, l));
const filtrosAtivos = (tab) => Object.keys(st.filtrosTab[tab] || {}).length;
const dataCurta = (d) => { const t = fmtData(d); return `${t.slice(3, 5)}/${t.slice(8)}`; };     // "03/27"
const resumoFiltroData = (f) => (f.a != null && f.b != null ? `${dataCurta(f.a)}–${dataCurta(f.b)}` : f.a != null ? `≥ ${dataCurta(f.a)}` : `≤ ${dataCurta(f.b)}`);
const resumoFiltroNum = (f) => (f.op === "entre" ? `${br(f.a, 2)}–${br(f.b, 2)}` : `${{ ">": ">", ">=": "≥", "<": "<", "<=": "≤", "=": "=" }[f.op]} ${br(f.a, 2)}`);
function linhaFiltros(tab, colunas, linhas, fx) {
  const dados = linhas.filter((l) => !l._cab), fs = st.filtrosTab[tab] || {};
  return `<tr class="filtros">${colunas.map((c, j) => {
    if (!colFiltravel(c)) return `<th${fx(j)}><span class="sr-only">Sem filtro</span></th>`;
    const f = fs[c.chave], rot = esc(c.nome || c.nomeOculto || c.chave), dados_ = `data-ftab="${esc(tab)}" data-fcol="${esc(c.chave)}"`;
    if (c.tipo === "data")
      return `<th${fx(j)}><button type="button" class="fnum fdata${f ? " ativo" : ""}" ${dados_} title="Filtrar ${rot} (a partir de, até)" aria-label="Filtrar ${rot}">${f ? esc(resumoFiltroData(f)) : "⏷ filtrar"}</button></th>`;
    if (c.filtro === "txt")                                          // texto: sempre "contém…" (parte do nome ou do código)
      return `<th${fx(j)}><input type="search" class="fctxt" ${dados_} value="${esc(f?.t === "c" ? f.v : "")}" placeholder="contém…" aria-label="Filtrar ${rot} (contém)" autocomplete="off"></th>`;
    if (colNumerica(c) && dados.some((l) => typeof valorCol(c, l) === "number")) {
      return `<th${fx(j)}><button type="button" class="fnum${f ? " ativo" : ""}" ${dados_} data-un="${escalaFiltro(c) === 100 ? "pct" : escalaFiltro(c) === 1e-6 ? "mi" : ""}" title="Filtrar ${rot} (maior, menor, igual, entre)" aria-label="Filtrar ${rot}">${f ? esc(resumoFiltroNum(f)) : "⏷ filtrar"}</button></th>`;
    }
    const valores = [...new Set(dados.map((l) => textoCel(c, l)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
    if (valores.length > FILTRO_MAX_OPCOES || c.chave === "Fundo" || c.chave === "CNPJ")
      return `<th${fx(j)}><input type="search" class="fctxt" ${dados_} value="${esc(f?.t === "c" ? f.v : "")}" placeholder="contém…" aria-label="Filtrar ${rot} (contém)" autocomplete="off"></th>`;
    return `<th${fx(j)}><select class="fsel${f ? " ativo" : ""}" ${dados_} aria-label="Filtrar ${rot}"><option value="">Todos</option>${valores.map((v) => `<option${f?.v === v ? " selected" : ""}>${esc(v)}</option>`).join("")}</select></th>`;
  }).join("")}</tr>`;
}
// linha das medianas: fica fixa no cabeçalho (reaproveita os títulos), com a mediana de cada coluna numérica entre todos os fundos
const SEM_MEDIANA = new Set(["pos", "var", "_hubId", "Risco"]);
function linhaMediana(colunas, linhas, fx, rot = null) {
  const dados = linhas.filter((l) => l && !l._cab), iNome = colunas.findIndex((c) => c.chave === "Fundo");
  const r = rot || `${dados.length} fundo${pl(dados.length)}`;
  return `<tr class="mediana" title="Mediana de cada coluna entre os ${dados.length} fundos (${esc(r)})">${colunas.map((c, j) => {
    let txt = "";
    if (j === iNome) txt = `Mediana <small>(${esc(r)})</small>`;
    else if (colNumerica(c) && !SEM_MEDIANA.has(c.chave)) {
      const m = mediana(dados.map((l) => valorCol(c, l)));
      if (m != null) { try { txt = c.html ? c.html(m, { [c.chave]: m }) : esc((FMT[c.tipo] || FMT.txt)(m)); } catch { txt = esc(FMT[c.tipo]?.(m) ?? ""); } }
    }
    return `<th${fx(j)}>${txt}</th>`; }).join("")}</tr>`;
}
// colunas escondidas por tabela (escolha da pessoa, guardada neste computador); o nome do fundo sempre aparece
st.colsOcultas = pref("colsOcultas", {});
const tabColunas = new Map();                          // tabela -> todas as colunas (para a lista do botão "Colunas")
const COLS_SEMPRE = new Set(["Fundo"]);
function tabelaHTML({ colunas, linhas, fixas = 0, larguras = [260, 150], grupos = null, destacar = [], separadores = new Set(), atrLinha = null, centralizar = false,
  altura = 460, ordenavel = null, classes = [], mediana = null, rotMediana = null, fechado = (k) => st.fechados.has(k),
  sempreFiltros = false, linhasFiltro = null, unidade = ["fundo", "fundos"] }) {
  let ferr = "";
  if (ordenavel) {
    tabColunas.set(ordenavel, colunas);
    const oc = new Set(st.colsOcultas[ordenavel] || []), manter = colunas.map((c) => COLS_SEMPRE.has(c.chave) || !oc.has(c.chave));
    const nOc = manter.filter((m) => !m).length;
    if (nOc) {                                                     // tira as colunas escondidas (e ajusta o bloco fixo)
      larguras = larguras.filter((_, k) => k >= fixas || manter[k]); fixas = manter.slice(0, fixas).filter(Boolean).length;
      if (grupos) grupos = grupos.filter((_, k) => manter[k]);
      colunas = colunas.filter((_, k) => manter[k]);
    }
    if (tabColunas.get(ordenavel).length > 5)
      ferr = `<div class="tab-ferr"><button type="button" class="sec mini-btn cols-btn${nOc ? " ativo" : ""}" data-ctab="${esc(ordenavel)}" aria-haspopup="dialog">${ico("colunas")}Colunas${nOc ? ` · ${nOc} oculta${pl(nOc)}` : ""}</button></div>`;
  }
  const esq = larguras.map((_, j) => larguras.slice(0, j).reduce((s, x) => s + x, 0));
  // coluna de números (algum valor numérico, sem pedir centro): à direita, casas decimais alinhadas
  const numCol = colunas.map((c) => !aEsquerda(c) && !c.centro && linhas.some((l) => !l._cab && typeof (c.valor ? c.valor(l) : l[c.chave]) === "number"));
  // fx-ult: a última coluna fixa (o nome do fundo); no celular só ela continua presa (o CSS solta as outras)
  const ult = (j) => (j === fixas - 1 ? " fx-ult" : "");
  const fx = (j, extra = "") => (j < fixas ? ` class="fx${ult(j)}${extra}" style="left:${esq[j]}px;min-width:${larguras[j]}px;max-width:${larguras[j]}px"` : extra ? ` class="${extra.trim()}"` : "");
  const o = ordenavel ? st.ord[ordenavel] : null;
  let h = `<div class="tb-wrap" style="max-height:${altura}px"><table class="tb${centralizar ? " tb-centro" : ""}"><thead>`;
  if (grupos) {
    h += "<tr>";
    for (let j = 0; j < colunas.length;) {
      if (j < fixas) { h += `<th class="g fx${ult(j)}" style="left:${esq[j]}px">${j === 0 ? esc(grupos[0]) : `<span class="sr-only">${esc(grupos[j] || "")}</span>`}</th>`; j++; continue; }
      let k = j; while (k + 1 < colunas.length && grupos[k + 1] === grupos[j]) k++;
      h += `<th class="g" colspan="${k - j + 1}">${esc(grupos[j])}</th>`; j = k + 1;
    }
    h += `</tr><tr class="h2">`;
  } else h += "<tr>";
  colunas.forEach((c, j) => {
    if (!ordenavel || c.ord === false || c.nomeOculto) { h += `<th${fx(j, aEsquerda(c) ? " t" : numCol[j] ? " n" : "")}${c.nomeOculto || c.dica ? ` title="${esc(c.nomeOculto || c.dica)}"` : ""}>${c.nomeOculto ? `<span class="sr-only">${esc(c.nomeOculto)}</span>` : `<span class="th-txt${c.linhas ? " th-fixo" : ""}">${tituloHTML(c)}</span>`}</th>`; return; }
    const at = o && o.col === c.chave, texto = (c.tipo === "txt" && !c.valor) || c.crescente;   // texto e prazos: 1º clique do menor para o maior
    h += `<th${fx(j, aEsquerda(c) ? " t" : numCol[j] ? " n" : "")}${at ? ` aria-sort="${o.dir > 0 ? "ascending" : "descending"}"` : ""}><button class="ord" data-ord="${esc(ordenavel)}" data-col="${esc(c.chave)}"
      data-txt="${texto ? 1 : 0}" title="${c.dica ? esc(c.dica) + " · clique para ordenar" : "Ordenar"}"><span class="th-txt${c.linhas ? " th-fixo" : ""}">${tituloHTML(c)}${at ? (o.dir > 0 ? " ▲" : " ▼") : ""}</span></button></th>`;
  });
  // filtros: linha de filtros nas tabelas com muitos fundos (ou com filtro ativo); as linhas filtradas somem
  // linhasFiltro: todas as linhas da tabela, inclusive as de grupos recolhidos (opções dos filtros e contagem)
  const base = linhasFiltro || linhas, nDados = base.filter((l) => !l._cab).length;
  const comFiltro = ordenavel && (sempreFiltros || nDados >= FILTRO_MIN_LINHAS || filtrosAtivos(ordenavel));
  let antes = "";
  h += "</tr>";                                                            // fecha a linha dos títulos
  if (comFiltro) {
    h += linhaFiltros(ordenavel, colunas, base, (j) => fx(j, ""));
    if (filtrosAtivos(ordenavel)) {
      const nPassa = base.filter((l) => !l._cab && passaFiltros(ordenavel, colunas, l)).length;
      antes = `<div class="filtro-info" role="status">Filtro: <b>${nPassa}</b> de ${nDados} ${nDados === 1 ? unidade[0] : unidade[1]} · <button type="button" class="link" data-flimpar="${esc(ordenavel)}">Limpar filtros</button></div>`;
    }
  }
  const passa = linhas.map((l) => !comFiltro || l._cab || passaFiltros(ordenavel, colunas, l));
  const gruposVivos = new Set(linhas.filter((l, i) => passa[i] && !l._cab && l._g).map((l) => l._g));
  if (mediana?.length) h += linhaMediana(colunas, mediana, (j) => fx(j, ""), rotMediana);
  h += "</thead><tbody>";
  linhas.forEach((l, i) => {
    if (!passa[i] || (l._cab && comFiltro && filtrosAtivos(ordenavel) && !gruposVivos.has(l.chave))) return;
    if (l._cab) {
      const fech = fechado(l.chave);
      const qtd = l.unid ? (l.n ? `${br(l.n, 0)} ${l.n === 1 ? l.unid[0] : l.unid[1]}` : "") : `${l.n} fundo${l.n > 1 ? "s" : ""}`;
      h += (l.vazio ? `<tr class="grupo sem-itens" data-gk="${esc(l.chave)}"><td colspan="${colunas.length}"><span class="g-rot"><span class="chev"></span>` :   // sem linhas para abrir
        `<tr class="grupo${fech ? " fechado" : ""}" data-g="${esc(l.chave)}" tabindex="0" role="button" aria-expanded="${!fech}"
        title="${fech ? "Expandir" : "Recolher"} este grupo"><td colspan="${colunas.length}"><span class="g-rot"><span class="chev">${fech ? "▸" : "▾"}</span>`) + `
        ${l.cor ? `<span class="sw" style="background:${l.cor}"></span>` : ""}${esc(l.rotulo)}<span class="g-info">${[qtd, l.info].filter(Boolean).map((x) => " · " + x).join("")}</span></span></td></tr>`;
      return;
    }
    const oculta = l._g && fechado(l._g);
    const cls = [destacar[i] ? "dest" : "", separadores.has(i) ? "sep" : "", l._g ? "em-grupo" : "", oculta ? "oculta" : "", classes[i] || ""].join(" ").trim();
    h += `<tr${cls ? ` class="${cls}"` : ""}${l._g ? ` data-gm="${esc(l._g)}"` : ""}${atrLinha ? atrLinha(l) : ""}>`;
    colunas.forEach((c, j) => {
      const v = c.valor ? c.valor(l) : l[c.chave];
      if (separadores.has(i)) { h += c.chave === "Fundo" ? `<td class="t">${esc(v)}</td>` : "<td></td>"; return; }
      let txt = c.html ? c.html(v, l) : esc((FMT[c.tipo] || FMT.txt)(v));
      if (txt === "" && FMT[c.tipo] && c.tipo !== "txt") txt = `<span class="sem-valor" title="Sem valor">–</span>`;
      if (j === 0 && l._g) txt = `<span class="guia" data-guia="${esc(l._g)}" title="Recolher este grupo"></span>` + txt;
      const estilo = c.cor ? corSinal(v) : "";
      const alinh = aEsquerda(c) ? " t" : numCol[j] ? " n" : "";
      if (j < fixas) h += `<td class="fx${ult(j)}${aEsquerda(c) ? " t" : ""}" style="left:${esq[j]}px;min-width:${larguras[j]}px;max-width:${larguras[j]}px;${estilo}" title="${esc(c.titulo ? c.titulo(l) : typeof v === "number" ? "" : v)}">${txt}</td>`;
      else {                                   // texto longo (ex.: "Índice de Preços ao Consumidor Amplo"): largura máxima e "…", texto inteiro ao passar o mouse
        // c.max: coluna compacta com largura máxima própria (qualquer texto que não couber ganha "…")
        const corta = c.max && typeof v === "string" && v !== "", longo = !c.max && c.tipo === "txt" && typeof v === "string" && v.length > 30;
        h += `<td class="${(alinh + (longo ? " longo" : "")).trim()}" style="${estilo}"${longo || corta ? ` title="${esc(v)}"` : ""}>${corta ? `<span class="corta" style="max-width:${c.max}px">${txt}</span>` : txt}</td>`;
      }
    });
    h += "</tr>";
  });
  return ferr + antes + h + "</tbody></table></div>";
}

// ---------- tabela de métricas
const CAMPOS_GRUPO = {
  "Classificação": (l) => l._classif, "Categoria XP": (l) => l.Categoria, "Tipo XP": (l) => l["Tipo XP"], "Gestora (XP)": (l) => l.Gestora,                   // a mesma da coluna da tabela (XP com login; senão ANBIMA)
  "Classificação CVM": (l) => l["Classificação CVM"], "Classificação ANBIMA": (l) => l["Classificação ANBIMA"],
  "Objetivo de retorno": (l) => (l["Objetivo de retorno"] === "N/D" ? "" : l["Objetivo de retorno"]), "Gestor": (l) => l._gestor,
};
const nomeFundoHTML = (v, l) => `${marcaParado(l)}${l._selo || ""}<span class="lk-fundo" tabindex="0" role="button" data-mini="${esc(l._c)}">${esc(v ?? "")}</span>`;
const COLS_GU = new Set(["% Acumulado", "% Anualizado", "%CDI", "CDI +"]);
// tabela resumida: só as colunas principais; todas as outras métricas ficam no painel do fundo (clique na linha)
const n2 = (v, d = 2) => (typeof v === "number" && Number.isFinite(v) ? br(v * 100, d) : "");
const miR = (v) => (typeof v === "number" ? br(v / 1e6, 1) : "");
function colunasResumoMetricas() {
  const gu = (l) => (l._gu ? `<sup class="gu" title="Com gross up: fundo isento de IR para pessoa física (equivalente com IR de 15%)">GU</sup>` : "");
  const pct = (chave, linhas, g, dica, { cor = true, guOk = false } = {}) => ({ chave, nome: linhas.join(" "), linhas, tipo: "pct", g, dica,
    html: (v, l) => `<span style="${cor ? corSinal(v) : ""}">${n2(v)}</span>${guOk ? gu(l) : ""}` });
  const x = st.xp ? Object.fromEntries(colunasXP("XP · confidencial", false, true).map((c) => [c.chave, c])) : null, g = "XP · confidencial";
  const cols = [
    // com login: Hub, cadeado, investidor e risco XP antes do nome (ficam fixos com ele ao rolar para o lado)
    ...(st.xp ? [colunaHub(), colunaCadeado(), { ...x.Investidor, g: "XP" }, { ...x.Risco, g: "XP", linhas: ["Risco", "XP"] }] : []),
    { chave: "Fundo", nome: "Fundo", tipo: "txt", g: "Fundo", html: nomeFundoHTML, titulo: () => "" },
    { chave: "CNPJ", nome: "CNPJ", tipo: "txt", g: "Fundo", centro: true },
    colunaClassif("Fundo"),
    { chave: "_tipo", nome: "Tipo", tipo: "txt", g: "Fundo", centro: true, dica: "Fundo de investimento ou de previdência (pela XP, pela classificação ANBIMA ou pelo nome)",
      valor: (l) => (l._c ? tipoFundo(l._c) : ""), html: (v) => (v ? seloTipo(v) : "") },
    { chave: "_pl", nome: "PL (R$ mi)", linhas: ["PL", "(R$ mi)"], tipo: "valor", escala: 1e-6, g: "Fundo",
      dica: "Patrimônio líquido mais recente, em R$ milhões; entre parênteses, a captação líquida no período (verde entrada, vermelho saída)",
      html: (v, l) => `${miR(v)}${typeof l._capt === "number" ? ` (<span style="${corSinal(l._capt)}">${miR(l._capt)}</span>)` : ""}` },
  ];
  if (st.xp) {
    cols.push(x.Isento, { ...x.Resgate, linhas: ["Resgate", "(Dias)"] },
      { chave: "_taxas", nome: "Taxas (%)", linhas: ["Taxas", "(%)"], tipo: "txt", g, centro: true, valor: (l) => l["Taxa adm."] ?? null, crescente: true,
        dica: "Taxa de administração + taxa de performance (% ao ano)",
        html: (v, l) => (l._naXP ? `<span class="xp-resg" title="${esc(`Taxa de administração: ${l["Taxa adm."] != null ? br(l["Taxa adm."], 2) + "% a.a." : "–"}\nTaxa de performance: ${l["Taxa perf."] != null ? br(l["Taxa perf."], 2) + "%" : "–"}`)}">${l["Taxa adm."] != null ? br(l["Taxa adm."], 2) : "–"}+${l["Taxa perf."] != null ? br(l["Taxa perf."], 2) : "–"}</span>` : "") },
      { chave: "ROA", nome: "ROA (%)", linhas: ["ROA", "(%)"], tipo: "num2", g, dica: "ROA (% ao ano)", html: (v) => (v == null ? "" : br(v, 2)) },
      { chave: "Aplicação mín.", nome: "Mínimo (R$)", linhas: ["Mínimo", "(R$)"], tipo: "valor", g, dica: "Aplicação mínima na XP (R$)", html: (v) => (v == null ? "" : br(v, v % 1 ? 2 : 0)) });
  }
  cols.push(
    pct("% Acumulado", ["Acumulado", "(%)"], "Rentabilidade", "Rentabilidade acumulada no período (%)", { guOk: true }),
    pct("%CDI", ["% CDI", "(%)"], "Rentabilidade", "Rentabilidade em % do CDI no período", { guOk: true }),
    pct("Volatilidade", ["Vol.", "(%)"], "Risco", "Volatilidade anualizada (%)", { cor: false }),
    { chave: "Sharpe Anualizado", nome: "Sharpe", tipo: "num", g: "Risco", dica: "Índice de Sharpe anualizado", html: (v) => (typeof v === "number" ? br(v, 4) : "") },
    { chave: "Índice de Dor", nome: "Índice de Dor", linhas: ["Índice de", "Dor"], tipo: "num3", g: "Risco", dica: "Índice de Dor: média das quedas em relação ao pico anterior (0,001 = queda média de 0,1%)",
      html: (v) => br3(v) },
    pct("% de dias acima do CDI", ["Dias melhores", "que CDI (%)"], "Consistência", "% dos dias do período em que o fundo rendeu mais que o CDI", { cor: false }),
    pct("Queda", ["Maior", "Queda (%)"], "Drawdown", "Maior queda do período (MDD), em %"),
    { chave: "Maior Período em Dias Underwater", nome: "Máx. Dias Underwater", linhas: ["Máx. Dias", "Underwater"], tipo: "int", g: "Drawdown",
      dica: "Maior período, em dias, abaixo do pico anterior (underwater)", html: (v) => (typeof v === "number" ? br(v, 0) : "") });
  return cols;
}
// linhas da tabela de métricas como aparecem na tela (dados da XP, classificação, PL, gross up) e na ordem escolhida
function linhasTelaMetricas(dados, colunas = colunasResumoMetricas()) {
  const linhas = dados.linhas.map((l) => {
    const x = st.xp ? { ...l, ...camposXP(l._c) } : { ...l };
    x._classif = x["Classificação XP"] || l["Classificação ANBIMA"] || l["Classificação CVM"] || "";
    x._pl = st.porCnpj.get(l._c)?.VL_PATRIM_LIQ ?? null; x._capt = l["Captação Líquida no Período"];
    if (x["XP Nome"]) { x._nomeCVM = l.Fundo; x.Fundo = String(x["XP Nome"]).toLocaleUpperCase("pt-BR"); }   // nome da XP primeiro; o da CVM na dica
    return st.xp ? aplicarGrossUp(x) : x;
  });
  return ordenar(linhas, "met", colunas);
}
function tabelaMetricas(dados) {
  const colunas = colunasResumoMetricas();
  const grupos = colunas.map((c) => c.g);
  // selos de maior e menor retorno no período (com 3 fundos ou mais)
  const comRet = dados.linhas.filter((l) => typeof l["% Acumulado"] === "number");
  dados.linhas.forEach((l) => delete l._selo);
  if (comRet.length >= 3) {
    const mx = comRet.reduce((a, b) => (b["% Acumulado"] > a["% Acumulado"] ? b : a)), mn = comRet.reduce((a, b) => (b["% Acumulado"] < a["% Acumulado"] ? b : a));
    mx._selo = `<span class="selo up" title="Maior retorno no período">▲</span>`;
    mn._selo = `<span class="selo down" title="Menor retorno no período">▼</span>`;
  }
  let linhas = linhasTelaMetricas(dados, colunas);
  if (st.agrupar && CAMPOS_GRUPO[st.agrupar]) {
    linhas = agruparLinhas(linhas, "met", CAMPOS_GRUPO[st.agrupar], (m) => {
      const v = m.map((l) => l["% Acumulado"]).filter((x) => typeof x === "number");
      return v.length ? `média ${brPct(v.reduce((s, x) => s + x, 0) / v.length)} no período` : "";
    });
  }
  const dest = linhas.map((l) => !l._cab && casa(st.destaque, l.Fundo, l.CNPJ, l._nomeCVM));
  const classes = linhas.map((l) => (l._selo ? (l._selo.includes("up") ? "top-up" : "top-down") : ""));
  const parados = dados.linhas.filter((l) => l._parado);
  const notaGU = st.grossUp ? `<p class="nota">Gross up ligado: nos fundos isentos de IR para pessoa física (marcados com <sup class="gu">GU</sup>), a rentabilidade
    mostrada é a equivalente a um fundo tributado com IR de 15% (rentabilidade ÷ 0,85). Perdas não mudam.</p>` : "";
  const nota = notaGU + (parados.length ? `<p class="nota-parado"><span class="parado">⊘</span> ${parados.length} fundo${pl(parados.length)} sem cotas até o fim do período
    (cancelado, em liquidação ou sem envio recente). O cálculo usa o mesmo início dos demais e vai até a última cota de cada um.
    Passe o mouse sobre o símbolo para ver a data.</p>` : "");
  const dicaClique = `<p class="nota">Clique na linha de um fundo para ver o painel com todas as métricas, o cadastro${st.xp ? ", os dados da XP" : ""} e os gráficos.</p>`;
  return tabelaHTML({ colunas, linhas, fixas: st.xp ? 5 : 2, larguras: st.xp ? [80, 72, 48, 56, 260] : [260, 136], grupos, destacar: dest, classes, altura: 520, ordenavel: "met",
    atrLinha: (l) => (l._c && !l._cab ? ` data-fundo="${esc(l._c)}" tabindex="0" title="Ver o painel do fundo"` : "") }) + nota + dicaClique;
}

// ---------- tabela-legenda: cor, posição, fundo e valores, do maior para o menor; 5 maiores + 5 menores (+ destacados)
// opc.rk: legenda de ranking (o interruptor liga o "ranking completo", que vale para todas as tabelas e gráficos)
function tabelaLegenda(chave, itens, colsValor, opc = {}) {
  let ord = [...itens].sort((a, b) => (b.Final ?? -Infinity) - (a.Final ?? -Infinity));
  ord.forEach((it, i) => (it["#"] = i + 1));                       // posição pelo valor final (continua visível ao ordenar por outra coluna)
  const okey = "leg:" + chave;
  const colunas = [{ chave: "#", nome: "#", tipo: "int" },
    { chave: "Fundo", nome: opc.rotulo || "Fundo", tipo: "txt", html: (v, l) => `<span class="sw" style="background:${l.cor}"></span>${marcaParado(l)}` + (l._cart != null ? nomeCartAlt(l._cart, v) :
      (l._c ? `<span class="lk-fundo" tabindex="0" role="button" data-mini="${esc(l._c)}">${esc(v)}</span>` : esc(v))) },
    ...colsValor.map((c) => ({ chave: c, nome: c, tipo: "pct", cor: true }))];
  if (st.ord[okey]) ord = ordenar(ord, okey, colunas);
  const todos = opc.todos === true || (opc.rk ? !!st.rkTodos : st.todos[chave]);
  const marc = ord.map((it) => casa(st.destaque, it.Fundo));
  let vis = ord, seps = new Set();
  if (!todos && ord.length > 10) {
    vis = []; let ant = -1;
    ord.forEach((it, i) => {
      if (i < 5 || i >= ord.length - 5 || marc[i]) {
        if (i !== ant + 1) { seps.add(vis.length); vis.push({ Fundo: `⋯ ${i - ant - 1} no meio ⋯` }); }
        vis.push(it); ant = i;
      }
    });
  }
  const dest = vis.map((it, i) => !seps.has(i) && casa(st.destaque, it.Fundo));
  const tog = opc.rk ? (opc.n > 10 ? `<label class="tog"><input type="checkbox" data-rk-todos ${st.rkTodos ? "checked" : ""}> Mostrar o ranking completo (${opc.n})</label>` : "")
    : ord.length > 10 ? `<label class="tog"><input type="checkbox" data-todos="${chave}" ${todos ? "checked" : ""}> Mostrar todos (${ord.length})</label>` : "";
  return (opc.todos ? "" : tog) + tabelaHTML({ colunas, linhas: vis, fixas: 2, larguras: [34, 210], destacar: dest, separadores: seps, altura: 420, classes: vis.map((it) => it._classe || ""), ordenavel: okey,
    atrLinha: opc.atr || null });
}

// ============================== gráficos ==============================
let _corTexto = null;                      // lida uma vez (ler o estilo a cada gráfico força o navegador a recalcular a página)
const corTexto = () => (_corTexto ||= getComputedStyle(document.body).getPropertyValue("--txt").trim() || "#333");
const escuro = () => document.documentElement.dataset.theme === "dark";      // definido no <head> (escolha guardada ou o do sistema)
const corBolha = () => (escuro() ? "#6f9be0" : "#1f5aa6");                 // cor única das bolhas do gráfico de quadrantes
const linhaRef = { id: "linhaRef", afterDraw(ch, _a, o) {
  const ctx = ch.ctx, { left, right, top, bottom } = ch.chartArea;
  ctx.save(); ctx.strokeStyle = escuro() ? OURO : ANIL; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5;
  if (o?.y != null) { const y = ch.scales.y.getPixelForValue(o.y); ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke(); }
  if (o?.x != null) { const x = ch.scales.x.getPixelForValue(o.x); ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke(); }
  ctx.restore(); } };
// quadrantes (gráfico ROA × métrica): fundo colorido a partir das medianas de x e y; verde = bom, vermelho = ruim, âmbar = misto
// o: { x, y (medianas), melhorX: 1 (maior é melhor) | -1 (menor é melhor), rotulos: { bom, ruim, mistoA, mistoB } }
// quadrantes numerados como no plano cartesiano: 1 = superior direito, 2 = superior esquerdo, 3 = inferior esquerdo, 4 = inferior direito.
// cor pelo sentido das métricas: verde = os dois eixos do lado bom, vermelho = os dois do lado ruim, âmbar = misto
// o: { x, y (medianas), melhorX, melhorY (1 = maior é melhor, -1 = menor é melhor), rotulos: { 1, 2, 3, 4 } }
const QUADS = [[1, true, true], [2, false, true], [3, false, false], [4, true, false]];    // [número, x alto, y alto]
const qualidadeQ = (o, xAlto, yAlto) => (xAlto === (o.melhorX >= 0)) + (yAlto === ((o.melhorY ?? 1) >= 0));
const quadrantes = {
  id: "quadrantes",
  beforeDraw(ch, _a, o) {
    if (!o || o.x == null || o.y == null) return;
    const { left, right, top, bottom } = ch.chartArea, cx = Math.min(right, Math.max(left, ch.scales.x.getPixelForValue(o.x))), cy = Math.min(bottom, Math.max(top, ch.scales.y.getPixelForValue(o.y)));
    const a = escuro() ? 0.13 : 0.07, cor = [`rgba(208,38,44,${a})`, `rgba(220,160,0,${a * 0.6})`, `rgba(8,140,80,${a})`], ctx = ch.ctx;   // fundo discreto: os dados são o destaque
    ctx.save();
    for (const [, xAlto, yAlto] of QUADS) {
      const x0 = xAlto ? cx : left, x1 = xAlto ? right : cx, y0 = yAlto ? top : cy, y1 = yAlto ? cy : bottom;
      if (x1 > x0 && y1 > y0) { ctx.fillStyle = cor[qualidadeQ(o, xAlto, yAlto)]; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); }
    }
    ctx.restore();
  },
  beforeDatasetsDraw(ch, _a, o) {
    if (!o || o.x == null || o.y == null) return;
    const { left, right, top, bottom } = ch.chartArea, ctx = ch.ctx;
    const px = ch.scales.x.getPixelForValue(o.x), py = ch.scales.y.getPixelForValue(o.y);
    ctx.save(); ctx.strokeStyle = escuro() ? "rgba(255,255,255,.55)" : "rgba(43,44,120,.55)"; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.2;
    if (px >= left && px <= right) { ctx.beginPath(); ctx.moveTo(px, top); ctx.lineTo(px, bottom); ctx.stroke(); }
    if (py >= top && py <= bottom) { ctx.beginPath(); ctx.moveTo(left, py); ctx.lineTo(right, py); ctx.stroke(); }
    ctx.setLineDash([]); ctx.font = "700 11.5px Manrope, sans-serif";
    const cores = escuro() ? ["#ff8a8a", "#f0c46a", "#5fd99a"] : ["#b81f25", "#8a5a12", "#087040"], m = 8, t = top + 30;
    const escreve = (txt, x, y, alinh, base, cor) => {
      if (!txt) return;
      const w = ctx.measureText(txt).width + 10, h = 18, x0 = alinh === "right" ? x - w + 5 : x - 5, y0 = base === "top" ? y - 3 : y - h + 3;
      ctx.fillStyle = escuro() ? "rgba(21,27,65,.85)" : "rgba(255,255,255,.85)"; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x0, y0, w, h, 5) : ctx.rect(x0, y0, w, h); ctx.fill();
      ctx.textAlign = alinh; ctx.textBaseline = base; ctx.fillStyle = cor; ctx.fillText(txt, x, y);
    };
    for (const [n, xAlto, yAlto] of QUADS)
      escreve(o.rotulos?.[n], xAlto ? right - m : left + m, yAlto ? t : bottom - m, xAlto ? "right" : "left", yAlto ? "top" : "bottom", cores[qualidadeQ(o, xAlto, yAlto)]);
    ctx.restore();
  },
};
// nomes escritos ao lado dos pontos marcados (benchmarks, carteira e fundos destacados) nos gráficos de risco × retorno
const rotulos = { id: "rotulos", afterDatasetsDraw(ch) {
  const ctx = ch.ctx; ctx.save(); ctx.font = "600 11px Manrope, sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = corTexto();
  ch.data.datasets.forEach((ds, i) => {
    const meta = ch.getDatasetMeta(i); if (meta.hidden) return;
    ds.data.forEach((p, k) => { if (p.rotulo && meta.data[k]) ctx.fillText(p.nome, meta.data[k].x, meta.data[k].y - 12); });
  });
  ctx.restore(); } };

// linhas no tempo. s.bench = tracejada; s.fraca = fina e clara (ativos da carteira); s.forte = grossa (carteira)
// faixa vazia no alto de cada gráfico com zoom: a lupa e os botões "Voltar"/"Ver tudo" ficam nela, sem cobrir linhas, pontos ou rótulos
const FAIXA_ZOOM = 30;
function grafico(id, series, { fmtY = (v) => brPct(v, 1), ref = null, xMin, xMax, tituloX = fmtData } = {}) {
  const algum = series.some((s) => !s.bench && !s.forte && casa(st.destaque, s.nome, ...(s.busca || [])));
  const datasets = series.map((s) => {
    const ativo = !algum || s.bench || s.forte || casa(st.destaque, s.nome, ...(s.busca || []));
    const cor = s.cor + (!ativo ? "22" : s.fraca ? "88" : "");
    return { label: s.nome, _cart: s._cart, data: s.x.map((x, i) => ({ x, y: s.y[i] })), borderColor: cor, backgroundColor: cor,
      borderWidth: s.forte ? 3.2 : s.fraca ? 1.1 : algum && ativo && !s.bench ? 3 : 1.4, borderDash: s.bench ? [6, 4] : [], pointRadius: 0,
      pointHoverRadius: 4, order: s.forte ? -1 : ativo ? 0 : 1 };
  });
  const ant = st.graficos[id];
  if (ant && ant.config.type === "line" && ant.canvas === $("#" + id)) {     // já existe: só troca os dados (bem mais rápido)
    ant.data.datasets = datasets;
    Object.assign(ant.options.scales.x, { min: xMin, max: xMax });
    ant.options.scales.y.ticks.callback = (v) => fmtY(v);
    ant.options.plugins.linhaRef = { y: ref };
    ant.options.plugins.tooltip.callbacks.title = (it) => tituloX(it[0].parsed.x);
    ant.options.plugins.tooltip.callbacks.label = (it) => `${it.dataset.label}: ${fmtY(it.parsed.y)}`;
    ant.$base = { x: [xMin, xMax], y: [undefined, undefined] };
    aplicarZoomG(ant, id);
    ant.update("none");
    return;
  }
  if (!Chart) return;                                     // ainda carregando (as ações que desenham esperam chartPronto)
  st.graficos[id] = new Chart($("#" + id), {
    type: "line", data: { datasets },
    options: {
      parsing: false, normalized: true, animation: false, responsive: true, maintainAspectRatio: false, layout: { padding: { top: FAIXA_ZOOM } },
      interaction: { mode: "nearest", intersect: false, axis: "xy" },
      // comparação de carteiras: clique perto da linha de uma carteira abre/fecha os fundos dela (não vale depois de um zoom ou arrasto)
      onClick: (ev, els, ch) => {
        const cv = ch.canvas, d = cv._apertou, n = ev.native, el = els[0], ds = el && ch.data.datasets[el.datasetIndex];
        if (ds?._cart == null || Date.now() - (cv._zoomEm || 0) < 400 || cv.dataset.lupa === "1") return;
        if (d && n && Math.hypot(n.clientX - d.x, n.clientY - d.y) > 6) return;
        if (Math.hypot(el.element.x - ev.x, el.element.y - ev.y) > 14) return;              // longe da linha: não é clique nela
        alternarCartAberta(ds._cart);
      },
      onHover: (ev, els, ch) => { const el = els[0], ds = el && ch.data.datasets[el.datasetIndex];
        ch.canvas.style.cursor = ds?._cart != null && Math.hypot(el.element.x - ev.x, el.element.y - ev.y) <= 14 ? "pointer" : ""; },
      plugins: {
        legend: { display: false }, linhaRef: { y: ref },
        decimation: { enabled: true, algorithm: "lttb", samples: 600 },
        tooltip: { callbacks: { title: (it) => tituloX(it[0].parsed.x), label: (it) => `${it.dataset.label}: ${fmtY(it.parsed.y)}`,
          footer: (it) => (it.some((x) => x.dataset._cart != null) ? `Clique na linha da carteira para ${it.some((x) => st.cartAbertas?.has(x.dataset._cart)) ? "voltar ao consolidado" : "ver os fundos dela"}` : "") } },
      },
      scales: {
        x: { type: "linear", min: xMin, max: xMax, ticks: { callback: (v) => fmtData(v), maxTicksLimit: 7, includeBounds: false, color: corTexto() }, grid: { display: false } },
        y: { ticks: { callback: (v) => fmtY(v), color: corTexto() }, grid: { color: "rgba(128,128,128,.15)" } },
      },
    },
    plugins: [linhaRef],
  });
  posCriar(id, { x: [xMin, xMax], y: [undefined, undefined] });
}

// estrela de 4 pontas preenchida (marcador da carteira)
function estrela(cor, tam = 28) {
  const c = document.createElement("canvas"), r = devicePixelRatio || 1;
  c.width = c.height = tam * r; c.style.width = c.style.height = tam + "px";
  const g = c.getContext("2d"); g.scale(r, r);
  const m = tam / 2, a = tam / 2 - 1, q = a * 0.2;
  g.beginPath(); g.moveTo(m, m - a);
  g.quadraticCurveTo(m + q, m - q, m + a, m); g.quadraticCurveTo(m + q, m + q, m, m + a);
  g.quadraticCurveTo(m - q, m + q, m - a, m); g.quadraticCurveTo(m - q, m - q, m, m - a);
  g.closePath(); g.fillStyle = cor; g.fill(); g.lineWidth = 1.2; g.strokeStyle = escuro() ? "#0b0f2c" : "#ffffff"; g.stroke();
  return c;
}
// dispersão risco × retorno com poucos conjuntos de pontos (rápido mesmo com centenas de fundos)
// pts: { nome, cor, x, y, tipo: "fundo" | "bench" | "carteira", forte, apagado }
// opcional por ponto: r (raio da bolha), vazio (só contorno), alfa (transparência, ex.: "B3"); xLog: eixo x em escala logarítmica
function graficoRR(id, pts, { fmtX, tituloX, refX = null, fmtY = (v) => brPct(v, 1), tituloY = "Volatilidade (risco, % a.a.)", yMin = 0, rotulo = null, quad = null, xLog = false, yLog = false }) {
  const rotuloRR = rotulo || ((it) => `${it.raw.nome}: volatilidade ${brPct(it.parsed.y)} · ${tituloX.startsWith("Retorno") ? "retorno " + brPct(it.parsed.x) + " a.a." : "Sharpe " + br(it.parsed.x, 2)}` +
    (it.raw._cart != null ? ` · clique para ${st.cartAbertas?.has(it.raw._cart) ? "voltar ao consolidado" : "ver os fundos"}` : ""));
  const grupo = (tipo, estilo) => {
    const ps = pts.filter((p) => p.tipo === tipo);
    return { label: tipo, data: ps.map((p) => ({ x: p.x, y: p.y, nome: p.nome, rotulo: p.tipo !== "fundo" || p.forte, _c: p._c || null, _cart: p._cart ?? null })),
      backgroundColor: ps.map((p) => (p.vazio ? "transparent" : p.cor + (p.apagado ? "33" : p.alfa || ""))),
      borderColor: ps.map((p) => (p.forte ? (escuro() ? "#fff" : ANIL) : p.vazio ? p.cor : tipo === "fundo" ? "#ffffff" : OURO)),
      borderWidth: ps.map((p) => (p.forte ? 2 : p.vazio ? 1.5 : 1)), pointRadius: ps.map((p) => (p.r != null ? (p.forte ? Math.max(p.r, 9) : p.r) : p.forte ? 9 : estilo.r)),
      pointHoverRadius: ps.map((p) => (p.r != null ? p.r + 3 : 10)),
      clip: Math.max(10, ...ps.map((p) => (p.r || 0) + 2)),          // pontos e bolhas na borda aparecem inteiros (margem do tamanho da maior bolha)
      pointStyle: estilo.forma === "estrela" ? ps.map((p) => estrela(p.cor)) : estilo.forma, order: estilo.ordem };
  };
  const datasets = [grupo("fundo", { r: 6, forma: "circle", ordem: 2 }), grupo("bench", { r: 8, forma: "rectRot", ordem: 1 }),
    grupo("carteira", { r: 12, forma: "estrela", ordem: 0 })];
  const ant = st.graficos[id];
  if (ant && ant.config.type === "scatter" && ant.canvas === $("#" + id)) {     // já existe: só troca os pontos
    ant.data.datasets = datasets;
    ant.options.scales.x.title.text = tituloX; ant.options.scales.x.ticks.callback = fmtX;
    ant.options.plugins.linhaRef = { x: refX }; ant.options.plugins.quadrantes = quad;
    ant.options.plugins.tooltip.callbacks.label = rotuloRR;
    ant.options.scales.y.title.text = tituloY; ant.options.scales.y.ticks.callback = fmtY;
    ant.options.scales.x.type = xLog ? "logarithmic" : "linear"; ant.options.scales.y.type = yLog ? "logarithmic" : "linear"; ant.options.scales.y.min = yMin ?? undefined;
    ant.$base = { x: [undefined, undefined], y: [yMin ?? undefined, undefined] };
    aplicarZoomG(ant, id);
    ant.update("none");
    return;
  }
  if (!Chart) return;                                     // ainda carregando (as ações que desenham esperam chartPronto)
  st.graficos[id] = new Chart($("#" + id), {
    type: "scatter",
    data: { datasets },
    options: {
      layout: { padding: { top: FAIXA_ZOOM } },
      // clique numa bolha de fundo abre o painel dele (como clicar no nome); não vale logo depois de um zoom nem com a lupa ligada
      onClick: (ev, els, ch) => {
        const cv = ch.canvas, d = cv._apertou, n = ev.native;
        if (Date.now() - (cv._zoomEm || 0) < 400 || cv.dataset.lupa === "1") return;
        if (d && n && Math.hypot(n.clientX - d.x, n.clientY - d.y) > 6) return;    // foi um arrasto, não um clique
        const el = els[0], raw = el && ch.data.datasets[el.datasetIndex]?.data[el.index];
        if (raw?._cart != null) return alternarCartAberta(raw._cart);          // estrela de uma carteira comparada: abre/fecha os fundos dela
        if (raw?._c) abrirPainelFundo(raw._c, ondePainel(cv));
      },
      onHover: (ev, els, ch) => { const el = els[0], raw = el && ch.data.datasets[el.datasetIndex]?.data[el.index]; ch.canvas.style.cursor = raw?._c || raw?._cart != null ? "pointer" : ""; },
      animation: false, responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, linhaRef: { x: refX }, quadrantes: quad,
        tooltip: { callbacks: { label: rotuloRR } } },
      scales: {
        x: { type: xLog ? "logarithmic" : "linear", title: { display: true, text: tituloX, color: corTexto() }, ticks: { callback: fmtX, color: corTexto() }, grid: { color: "rgba(128,128,128,.15)" } },
        y: { type: yLog ? "logarithmic" : "linear", min: yMin ?? undefined, grace: "6%", title: { display: true, text: tituloY, color: corTexto() },     // folga: pontos não colam na borda
          ticks: { callback: fmtY, color: corTexto() }, grid: { color: "rgba(128,128,128,.15)" } },
      },
    },
    plugins: [quadrantes, linhaRef, rotulos],
  });
  posCriar(id, { x: [undefined, undefined], y: [yMin ?? undefined, undefined] });
}

// ============================== resultado ==============================
// índices escolhidos como séries de retorno acumulado (base no dia anterior ao início, igual às cotas)
function seriesIndices(dIni, dFim, chaves = [...st.idxSel]) {
  return chaves.map((k) => { const s = serieIndice(st.idx, k, dIni, dFim); return s && { nome: nomeIndice(k), k, cor: corIndice(k), bench: true, ...s }; })
    .filter(Boolean);
}

// rentabilidade relativa ao benchmark: diferença (fundo − bench) ou razão (fundo ÷ bench)
function relativa(serie, bench, modo) {
  const x = [], y = [];
  let b0 = 0; const kAntes = lowerBound(bench.x, serie.x[0]) - 1;
  if (kAntes >= 0) b0 = bench.y[kAntes];
  for (let i = 0; i < serie.x.length; i++) {
    const k = upperBound(bench.x, serie.x[i]) - 1;
    if (k < 0) continue;
    const bf = (1 + bench.y[k]) / (1 + b0) - 1;
    const v = modo === "dif" ? serie.y[i] - bf : Math.abs(bf) > 0.01 ? serie.y[i] / bf : null;
    if (v != null) { x.push(serie.x[i]); y.push(v); }
  }
  return { ...serie, x, y };
}
const coresFundos = () => { const c = {}; (st.res?.sel || st.sel).forEach((x, i) => (c[x] = PALETA[i % PALETA.length])); return c; };

// Redesenho completo (novo cálculo, troca de período ou destaque). As outras ações redesenham só a parte afetada.
function renderResultado({ semCarteira = false } = {}) {     // semCarteira: só o destaque mudou e a carteira não está na tela
  const res = st.res;
  aplicarMinimizados();
  if (!res) return;
  // períodos sem nenhum fundo calculado (ex.: 5 anos com fundos novos) não aparecem na barra, a não ser o que está aberto
  const pers = Object.keys(res.periodos).filter((p) => p === st.perAtivo || res.periodos[p].linhas.length);
  $("#barraPer").innerHTML = pers.map((p) => `<button data-per="${p}" aria-pressed="${p === st.perAtivo}">${rotPer(p)}</button>`).join("");
  desenharTravar();
  const dados = res.periodos[st.perAtivo];
  const nomeSem = (c) => esc(st.porCnpj.get(c)?.NOME || cnpjFmt(c));
  const alerta = `<span class="alerta" aria-hidden="true">!</span>`;
  $("#semDados").innerHTML = !dados.linhas.length && dados.semDados.length         // nenhum fundo calculado: aviso em destaque, não só a linha discreta
    ? `<div class="aviso-calc" role="alert"><b>${alerta}Nenhum fundo pôde ser calculado no período "${esc(rotPer(st.perAtivo))}".</b>
        ${dados.semDados.length === 1 ? `<span>${nomeSem(dados.semDados[0])}</span> não tem` : `Os ${dados.semDados.length} fundos selecionados não têm`} cotas na CVM neste período.
        <p class="nota">Fundos que só aparecem na lista da XP, ou que pararam de enviar cotas à CVM (como alguns FIDCs), ficam de fora.
        Escolha outro período (por exemplo, "Desde o início") ou outros fundos e clique em Calcular.</p>
        ${dados.semDados.length > 1 ? `<details><summary>Ver quais</summary>${dados.semDados.map(nomeSem).join("; ")}</details>` : ""}</div>`
    : dados.semDados.length
    ? `<details class="sem-dados"><summary>${alerta}${dados.semDados.length} fundo${pl(dados.semDados.length)} sem cotas neste período · ver quais</summary>${dados.semDados.map(nomeSem).join("; ")}</details>` : "";
  $("#vazio").hidden = true;
  $("#limparTela").disabled = !st.res;          // o cálculo guarda o resultado depois da última atualização da lateral
  renderJM();
  $(".barra .slider").hidden = !dados.linhas.length;              // sem fundo calculado, o intervalo de datas do cálculo anterior não fica na tela
  if (!dados.linhas.length) { $("#resultado").hidden = true; st.ctx = null; renderCarteira(); return; }
  $("#resultado").hidden = false;
  const cores = coresFundos();
  const dIni = Math.min(...dados.linhas.map((l) => l["Data Inicial"])), dFim = Math.max(...dados.linhas.map((l) => l["Data Final"]));
  const fundosSeries = dados.linhas.map((l) => { const s = dados.series.get(l._c); return { c: l._c, nome: res.apelidos[l._c], cor: cores[l._c], x: s.d, acum: s.acum, dd: s.dd, parado: l._parado }; });
  st.ctx = { dados, cores, dIni, dFim, fundosSeries };
  renderMetricas();
  const z = st.zoom[st.perAtivo] || [dIni, dFim];
  st.zoom[st.perAtivo] = z;
  configurarSlider(dIni, dFim, z);
  renderAcum(); renderDd(); renderRisco(); renderCorrelacao();
  if (semCarteira) st.cartSuja = true; else { st.cartSuja = false; renderCarteira(); }
  avisoDesatualizado();
  if (st.pagina === "xp") renderROA();
}
function renderMetricas() {
  const c = st.ctx; if (!c) return;
  $("#tituloMet").textContent = `Métricas · ${rotPer(st.perAtivo)}`;
  $("#agrupar").value = st.agrupar;
  $("#tabMetricas").innerHTML = tabelaMetricas(c.dados);
}
const cortar = (s) => { const [zi, zf] = st.zoom[st.perAtivo]; const a = lowerBound(s.x, zi), b = upperBound(s.x, zf); return { ...s, x: s.x.slice(a, b), y: s.y.slice(a, b) }; };
const finalDe = (s) => (s.y.length ? s.y[s.y.length - 1] : null);

function renderAcum() {
  const c = st.ctx; if (!c) return;
  const [zi, zf] = st.zoom[st.perAtivo];
  $("#relCtl").hidden = !st.rel.on;
  $$("#relModo button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === (st.rel.on ? st.rel.modo : "abs"))));
  definirCombo("cbAlvo", st.rel.alvo);
  let series = [...c.fundosSeries.map((s) => ({ nome: s.nome, c: s.c, cor: s.cor, x: s.x, y: s.acum, parado: s.parado })), ...seriesIndices(c.dIni, c.dFim)];
  let ref = null, fmtY = (v) => brPct(v, 1);
  if (st.rel.on) {
    const kAlvo = st.idx.disponiveis.find((k) => nomeIndice(k) === st.rel.alvo);
    const bench = kAlvo ? seriesIndices(c.dIni, c.dFim, [kAlvo])[0] : series.find((s) => s.nome === st.rel.alvo);
    if (bench) {
      series = series.filter((s) => !s.bench && s.nome !== st.rel.alvo).map((s) => relativa(s, bench, st.rel.modo));
      ref = st.rel.modo === "dif" ? 0 : 1;
      if (st.rel.modo === "pct") fmtY = (v) => brPct(v, 0);
    }
    $("#relNota").textContent = st.rel.modo === "dif"
      ? `Rentabilidade acumulada do fundo menos a do ${st.rel.alvo} (ex.: ${st.rel.alvo} + 5%).`
      : `Rentabilidade do fundo ÷ a do ${st.rel.alvo} (ex.: 150% do ${st.rel.alvo}). Início omitido enquanto o benchmark está perto de zero.`;
  } else $("#relNota").textContent = "";
  series = series.map(cortar);
  grafico("gAcum", series, { fmtY, ref, xMin: zi, xMax: zf });
  $("#legAcum").innerHTML = tabelaLegenda("acum", series.map((s) => ({ Fundo: s.nome, _c: s.c, cor: s.cor, _parado: s.parado, Final: finalDe(s) })), ["Final"]);
}
function renderDd() {
  const c = st.ctx; if (!c) return;
  const [zi, zf] = st.zoom[st.perAtivo];
  const series = c.fundosSeries.map((s) => cortar({ nome: s.nome, c: s.c, cor: s.cor, x: s.x, y: s.dd, parado: s.parado }));
  grafico("gDd", series, { xMin: zi, xMax: zf });
  const mdd = Object.fromEntries(c.dados.linhas.map((l) => [st.res.apelidos[l._c], l.Queda]));
  $("#legDd").innerHTML = tabelaLegenda("dd", series.map((s) => ({ Fundo: s.nome, _c: s.c, cor: s.cor, _parado: s.parado, Final: finalDe(s), "Máx. queda": mdd[s.nome] })), ["Final", "Máx. queda"]);
}

// ---------- risco × retorno: volatilidade no eixo Y; retorno a.a. ou Sharpe no eixo X
function renderRisco() {
  const ctx = st.ctx; if (!ctx) return;
  const { dados, cores, dIni, dFim } = ctx;
  const eixo = st.riscoEixo, chaveX = eixo === "ret" ? "ret" : "sharpe";
  $$("#riscoEixo button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.e === eixo));
  const pts = dados.linhas.filter((l) => typeof l.Volatilidade === "number" && typeof l["% Anualizado"] === "number")
    .map((l) => ({ nome: st.res.apelidos[l._c], c: l._c, cnpj: l.CNPJ, cor: cores[l._c], ret: l["% Anualizado"], vol: l.Volatilidade,
      sharpe: typeof l["Sharpe Anualizado"] === "number" ? l["Sharpe Anualizado"] : null, parado: l._parado }));
  const cdi = retornoVol(st.idx, "CDI", dIni, dFim), avisos = [];
  for (const k of st.idxSel) {
    const rv = retornoVol(st.idx, k, dIni, dFim); if (!rv) continue;
    const sharpe = k === "CDI" ? 0 : INDICES[k].tipo === "preco" && rv.vol > 0 && cdi ? (rv.ret - cdi.ret) / rv.vol : null;
    if (rv.fim < dFim - 7) avisos.push(`${nomeIndice(k)} até ${fmtData(rv.fim)}`);
    pts.push({ nome: nomeIndice(k), cor: corIndice(k), ret: rv.ret, vol: rv.vol, sharpe, bench: true });
  }
  ctx.riscoPts = pts;
  $("#riscoNota").textContent = `Período de ${fmtData(dIni)} a ${fmtData(dFim)} (o controle de datas dos gráficos acima não muda este quadro).` +
    (avisos.length ? ` Índices com dado só ${avisos.join(", ")} (divulgação mensal).` : "") +
    (eixo === "sharpe" ? " Sharpe = (retorno a.a. − CDI a.a.) ÷ volatilidade; inflação e taxas ficam de fora." : "");
  const algum = pts.some((p) => !p.bench && casa(st.destaque, p.nome, p.cnpj));
  graficoRR("gRisco", pts.filter((p) => p[chaveX] != null).map((p) => {
    const marcado = !p.bench && algum && casa(st.destaque, p.nome, p.cnpj);
    return { nome: p.nome, cor: p.cor, x: p[chaveX], y: p.vol, tipo: p.bench ? "bench" : "fundo", forte: marcado, apagado: algum && !p.bench && !marcado, _c: p.bench ? null : p.c };
  }), { fmtX: chaveX === "ret" ? (v) => brPct(v, 1) : (v) => br(v, 2), tituloX: chaveX === "ret" ? "Retorno (% a.a.)" : "Sharpe (sobre o CDI)",
    refX: chaveX === "sharpe" ? 0 : null });
  renderTabRisco();
}
function renderTabRisco() {
  const pts = st.ctx?.riscoPts; if (!pts) return;
  const chaveX = st.riscoEixo === "ret" ? "ret" : "sharpe";
  const colunas = [
    { chave: "nome", nome: "Fundo / índice", tipo: "txt", html: (v, l) => `<span class="sw${l.bench ? " losango" : ""}" style="background:${l.cor}"></span>${marcaParado({ _parado: l.parado })}` +
      (l.c ? `<span class="lk-fundo" tabindex="0" role="button" data-mini="${esc(l.c)}">${esc(v)}</span>` : `<i>${esc(v)}</i>`) },
    { chave: "ret", nome: "Retorno a.a.", tipo: "pct", cor: true }, { chave: "vol", nome: "Volatilidade", tipo: "pct" },
    { chave: "sharpe", nome: "Sharpe", tipo: "num2", cor: true }];
  const linhas = st.ord.risco ? ordenar(pts, "risco", colunas) : [...pts].sort((a, b) => (b[chaveX] ?? -Infinity) - (a[chaveX] ?? -Infinity));
  const dest = linhas.map((p) => !p.bench && casa(st.destaque, p.nome, p.cnpj));
  $("#tabRisco").innerHTML = tabelaHTML({ colunas, linhas, fixas: 1, larguras: [210], destacar: dest, altura: 420, ordenavel: "risco" });
}

// ---------- correlação dos retornos diários (fundos + índices de preço escolhidos)
function renderCorrelacao() {
  const ctx = st.ctx; if (!ctx) return;
  const { dados, cores, dIni, dFim } = ctx;
  const idxPreco = [...st.idxSel].filter((k) => INDICES[k].tipo === "preco");
  const chave = idxPreco.join(",");
  if (!dados._corr || dados._corr.chave !== chave) {           // a matriz só é recalculada se mudar o período ou os índices
    const itens = dados.linhas.map((l) => ({ nome: st.res.apelidos[l._c], c: l._c, cor: cores[l._c], cnpj: l.CNPJ,
      ret: retornosFundo(st.res.fundos.get(l._c), dIni, dFim) }));
    for (const k of idxPreco) itens.push({ nome: nomeIndice(k), cor: corIndice(k), bench: true, ret: retornosDiarios(st.idx, k, dIni, dFim) });
    dados._corr = { chave, itens, m: itens.length >= 2 ? matrizCorrelacao(itens.map((i) => i.ret)) : null };
  }
  const { itens, m } = dados._corr;
  $("#corrNota").textContent = `Retornos diários de ${fmtData(dIni)} a ${fmtData(dFim)}, nos dias em que os dois têm dado. 1 = andam juntos; 0 = sem relação; −1 = sentidos opostos. ` +
    `Role dentro do quadro para ver os outros fundos; os nomes ficam fixos à esquerda e embaixo. Destaque um fundo (no topo) para ir direto a ele.`;
  renderMatrizCorr("tabCorr", "corr", itens, m);
}

// ---------- janela móvel
function renderJM() {
  const jm = st.res?.jm;
  $("#secJM").hidden = !jm;                          // sem janela móvel neste cálculo: esconde (não deixa a do cálculo anterior na tela)
  if (!jm) return;
  const cores = coresFundos();
  const n = jm.porFundo.reduce((s, x) => s + x.linhas.length, 0);
  $("#jmCorpo").hidden = !jm.porFundo.length;
  if (!jm.porFundo.length) { $("#jmInfo").innerHTML = `<p class="nota">Nenhuma janela completa no intervalo escolhido. Aumente o intervalo ou diminua a duração.</p>`; return; }
  const prim = Math.min(...jm.porFundo.map((x) => x.resumo.primeira)), ult = Math.max(...jm.porFundo.map((x) => x.resumo.ultima));
  $("#jmInfo").innerHTML = [`<b>${jm.p.meses} meses</b> de aplicação`, `benchmark: <b>${esc(jm.nomeB || "nenhum")}</b>`,
    `aplicações de <b>${fmtData(prim)}</b> a <b>${fmtData(ult)}</b>`, `<b>${jm.porFundo.length}</b> fundo${pl(jm.porFundo.length)} · <b>${br(n, 0)}</b> janelas`]
    .map((t) => `<span>${t}</span>`).join("");
  const series = jm.porFundo.map(({ c, linhas }) => {
    const v = linhas.filter((l) => l.dif != null);
    return { nome: st.res.apelidos[c], c, cor: cores[c], x: v.map((l) => l.ini), y: v.map((l) => l.dif) };
  });
  grafico("gJM", series, { ref: 0, xMin: prim, xMax: ult, tituloX: (x) => `Aplicação em ${fmtData(x)}` });
  $("#legJM").innerHTML = tabelaLegenda("jm", jm.porFundo.map(({ c, resumo }, i) => ({ Fundo: series[i].nome, _c: c, cor: series[i].cor,
    Final: series[i].y.length ? series[i].y[series[i].y.length - 1] : null, Mediana: resumo.med.dif })), ["Final", "Mediana"]);
  renderTabJM();
}
function renderTabJM() {
  const jm = st.res?.jm; if (!jm || !jm.porFundo.length) return;
  $("#tabJM").innerHTML = htmlResumoJM(jm.porFundo.map(({ c, resumo }) => ({ _c: c, Fundo: st.porCnpj.get(c)?.NOME || c, CNPJ: cnpjFmt(c), resumo })), jm.nomeB, "jm");
  if (st.pagina === "xp" && st.roaEixo === "jm") renderROA();
}
// tabela-resumo da janela móvel. lista: [{ Fundo, CNPJ, _c?, resumo }]
function htmlResumoJM(lista, nomeB, tab, classeFn = null, listaMediana = null, rotMediana = null, atrLinha = null) {
  const B = curto(nomeB || "Benchmark", 24);
  const linhaJM = ({ resumo: r, ...x }) => ({ ...x, prim: r.primeira, ult: r.ultima,
    ...Object.fromEntries(["min", "med", "max"].flatMap((f) => Object.entries(r[f]).map(([k, v]) => [`${f}.${k}`, v]))),
    total: r.total, abaixo: r.abaixo, acima: r.acima, negativas: r.negativas, positivas: r.positivas, pAcima: r.pAcima, pPositivas: r.pPositivas });
  const linhas = lista.map(linhaJM);
  const faixa = (f, rot, comData) => [
    ...(comData ? [{ chave: `${f}.data`, nome: "Data de início", tipo: "data", g: rot }] : []),
    { chave: `${f}.ret`, nome: "Rentabilidade", tipo: "pct", cor: true, g: rot }, { chave: `${f}.retAA`, nome: "Fundo a.a.", tipo: "pct", cor: true, g: rot },
    { chave: `${f}.benchAA`, nome: `${B} a.a.`, tipo: "pct", cor: true, g: rot }, { chave: `${f}.dif`, nome: "Diferença", tipo: "pct", cor: true, g: rot }];
  const colunas = [
    { chave: "Fundo", nome: atrLinha ? "Carteira / fundo" : "Fundo", tipo: "txt", g: "Fundo", html: (v, l) => (l._cart != null ? `<b>${nomeCartAlt(l._cart, v)}</b>` : l._c ? `<span class="lk-fundo" tabindex="0" role="button" data-mini="${esc(l._c)}">${esc(v)}</span>` : `<b>${esc(v)}</b>`) },
    { chave: "CNPJ", nome: "CNPJ", tipo: "txt", g: "Fundo" },
    { chave: "prim", nome: "Primeira aplicação", tipo: "data", g: "Período analisado" }, { chave: "ult", nome: "Última aplicação", tipo: "data", g: "Período analisado" },
    ...faixa("min", "Mínimo", true), ...faixa("med", "Mediana", false), ...faixa("max", "Máximo", true),
    ...["total:Total", "abaixo:Abaixo do " + B, "acima:Acima do " + B, "negativas:Negativas", "positivas:Positivas"]
      .map((x) => { const [k, nm] = x.split(":"); return { chave: k, nome: nm, tipo: "int", g: "Janelas" }; }),
    { chave: "pAcima", nome: `% acima do ${B}`, tipo: "pct", g: "Consistência" }, { chave: "pPositivas", nome: "% positivas", tipo: "pct", g: "Consistência" }];
  const ord = ordenar(linhas, tab, colunas);
  return tabelaHTML({ colunas, linhas: ord, fixas: 2, grupos: colunas.map((c) => c.g), ordenavel: tab,
    destacar: ord.map((l) => casa(st.destaque, l.Fundo, l.CNPJ)), altura: 420, classes: classeFn ? ord.map(classeFn) : [], mediana: listaMediana?.map(linhaJM), rotMediana, atrLinha });
}

// lista completa de todas as janelas (CSV com ponto e vírgula e vírgula decimal: abre direto no Excel em português)
// lista: [{ nome, cnpj, linhas }]
function baixarCSVJM(lista, nomeB, meses, arquivo) {
  const B = nomeB || "Benchmark", pct = (v) => (v == null ? "" : br(v * 100, 4) + "%");
  const cab = ["Fundo", "CNPJ", "Data Inicial", "Data Final", "Dias úteis (ANBIMA)", "Dias com cota na CVM", "Rentabilidade no período",
    `${B} anualizado`, "Fundo anualizado", `Diferença para o ${B}`].map((x) => x.replace(/;/g, ","));
  const linhas = [cab.join(";")];
  for (const { nome, cnpj, linhas: ls } of lista) {
    const nm = String(nome).replace(/;/g, ",");
    for (const l of ls) linhas.push([nm, cnpj || "", fmtData(l.ini), fmtData(l.fim), l.du, l.linhas, pct(l.ret), pct(l.benchAA), pct(l.retAA), pct(l.dif)].join(";"));
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + linhas.join("\r\n")], { type: "text/csv;charset=utf-8" }));
  a.download = `${arquivo}_${meses}m.csv`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function baixarJM() {
  const jm = st.res?.jm; if (!jm) return;
  baixarCSVJM(jm.porFundo.map(({ c, linhas }) => ({ nome: st.porCnpj.get(c)?.NOME || c, cnpj: cnpjFmt(c), linhas })), jm.nomeB, jm.p.meses, "janela_movel");
}

// ============================== painel de carregamento (lista de fundos com situação) ==============================
const carga = { itens: new Map(), timer: null, ctl: null, interrompida: false };
const INTERROMPIDO = "Interrompido";
// download que pode ser interrompido (Esc, clique fora do painel ou botão): a tela é liberada na hora
function carregarFundosCancelavel(cnpjs, aoAvancar) {
  const ctl = (carga.ctl = new AbortController());
  const parar = new Promise((_, falha) => ctl.signal.addEventListener("abort", () => falha(new DOMException(INTERROMPIDO, "AbortError"))));
  // depois de interromper, os downloads que já estavam em andamento terminam sem mexer no progresso
  const baixando = D.carregarFundos(cnpjs, st.idx.cdiAnterior, (...a) => { if (!ctl.signal.aborted) aoAvancar?.(...a); }, ctl.signal);
  baixando.catch(() => { /* o aviso de interrompido chega depois: ninguém mais espera por ele */ });
  return Promise.race([baixando, parar]);
}
function interromperCarga() {
  if (!carga.ctl || carga.ctl.signal.aborted || $("#painelCarga").hidden) return false;
  carga.interrompida = true; carga.ctl.abort(); clearTimeout(carga.timer); $("#painelCarga").hidden = true;
  avisoSel(`<span class="neg">Carregamento interrompido.</span> Os resultados anteriores continuam na tela; os fundos já baixados ficam guardados para a próxima vez.`);
  return true;
}
function abrirCarga(cnpjs) {
  const lista = $("#cargaLista");
  lista.innerHTML = cnpjs.map((c) => `<div class="pc-item pend" data-c="${c}" title="Na fila"><span class="pc-st" aria-hidden="true"></span>` +
    `<span class="pc-nome">${esc(st.porCnpj.get(c)?.NOME || c)}</span><span class="pc-cnpj">${cnpjFmt(c)}</span></div>`).join("");
  carga.itens = new Map($$(".pc-item", lista).map((e) => [e.dataset.c, e]));
  $("#cargaTit").textContent = `Carregando ${cnpjs.length} fundo${cnpjs.length > 1 ? "s" : ""}`;
  $("#cargaFase").textContent = "baixando as cotas…";
  $("#painelCarga").classList.remove("erro"); carga.interrompida = false;
  atualizarCarga(0, cnpjs.length, null);
  clearTimeout(carga.timer);
  carga.timer = setTimeout(() => { $("#painelCarga").hidden = false; }, 300);   // não aparece se vier tudo do cache em menos de 0,3 s
}
function atualizarCarga(feitos, total, ev) {
  if (ev) for (const c of ev.cnpjs) {
    const e = carga.itens.get(c); if (!e) continue;
    const tipo = ev.tipo === "inicio" ? "baix" : ev.ok.has(c) ? "ok" : "sem";
    e.className = "pc-item " + tipo;
    e.title = { baix: "Baixando…", ok: "Carregado", sem: "Sem cotas na base (fundo novo, sem envio à CVM ou CNPJ de outra classe)" }[tipo];
  }
  let baix = 0, sem = 0;
  for (const e of carga.itens.values()) { if (e.classList.contains("baix")) baix++; else if (e.classList.contains("sem")) sem++; }
  barraPct($("#cargaBarra"), total ? 4 + 86 * feitos / total : 4);
  $("#cargaResumo").innerHTML = `<b>${feitos}</b> de <b>${total}</b> carregados` + (baix ? ` · <span class="baix">${baix} baixando</span>` : "") +
    (total - feitos - baix > 0 ? ` · ${total - feitos - baix} na fila` : "") + (sem ? ` · <span class="sem">${sem} sem cotas</span>` : "");
}
function faseCarga(txt, pct) { $("#cargaFase").textContent = txt; if (pct != null) barraPct($("#cargaBarra"), pct); }
function fecharCarga(erro) {
  clearTimeout(carga.timer);
  const p = $("#painelCarga");
  if (erro === INTERROMPIDO) { p.hidden = true; return; }                       // interrompido pela pessoa: não é erro
  if (erro) {
    p.hidden = false; p.classList.add("erro");
    faseCarga(`Não foi possível carregar (${erro}). Confira a conexão e tente de novo.`);
    if (!$("#cargaFechar")) $(".pc-cab", p).insertAdjacentHTML("beforeend", `<button id="cargaFechar" class="sec mini-btn" type="button">Fechar</button>`);
    return;
  }
  faseCarga("pronto", 100);
  setTimeout(() => { p.hidden = true; }, 450);
}

// ============================== matriz de correlação ==============================
// 10 linhas visíveis e quantas colunas couberem; nomes fixos à esquerda e embaixo; role dentro do quadro.
// Só a parte visível é desenhada (funciona com centenas de fundos). "Mostrar tudo" mostra todas as linhas
// (ou, com muitas séries, a matriz inteira reduzida a uma imagem).
st.corrTudo = {};
const MX = { lin: 28, col: 56, rotulo: 240, pe: 150 };
function textoCabe(g, txt, max) {
  if (g.measureText(txt).width <= max) return txt;
  let a = 0, b = txt.length;
  while (a < b) { const m = (a + b + 1) >> 1; if (g.measureText(txt.slice(0, m) + "…").width <= max) a = m; else b = m - 1; }
  return txt.slice(0, a) + "…";
}
function corPar(v) {
  if (v == null) return ["rgba(127,127,127,.18)", corTexto()];
  const a = Math.min(0.85, Math.abs(v) * 0.85);
  return [v >= 0 ? `rgba(31,90,166,${a})` : `rgba(208,38,44,${a})`, Math.abs(v) > 0.55 ? "#ffffff" : corTexto()];
}
// itens: [{ nome, cor, bench, c, cnpj }]; m: Float64Array n×n; chave: "corr" (seção de cima) ou "cart" (carteira)
const obsMatriz = {};
function renderMatrizCorr(contId, chave, itens, m) {
  const cont = $("#" + contId), n = itens.length;
  const btn = $(`[data-corr-tudo="${chave}"]`);
  if (n < 2) { cont.innerHTML = `<p class="nota">Selecione pelo menos 2 séries.</p>`; if (btn) btn.closest(".opcoes").hidden = true; return; }
  const tudo = !!st.corrTudo[chave];
  if (btn) { btn.closest(".opcoes").hidden = n <= 10; btn.textContent = tudo ? "Mostrar só 10 linhas" : "Mostrar tudo"; }
  const r = (i, j) => (i === j ? 1 : Number.isNaN(m[i * n + j]) ? null : m[i * n + j]);
  const marc = itens.map((it) => !it.bench && casa(st.destaque, it.nome, it.cnpj));
  const ext = extremosCorr(itens, r, marc);
  if (tudo && n * MX.lin > 1800) { matrizImagem(cont, itens, r, marc, ext); return; }
  const vis = tudo ? n : Math.min(n, 10), H = vis * MX.lin + MX.pe;
  cont.innerHTML = `<div class="mx-vp" tabindex="0" role="region" aria-label="Matriz de correlação de ${n} séries. Use as setas para rolar; os valores completos saem no relatório em Excel." style="height:${H}px"><div class="mx-esp" style="width:${MX.rotulo + n * MX.col}px;height:${n * MX.lin + MX.pe}px">
    <canvas class="mx-cv"></canvas></div></div>` + ext;
  const vp = $(".mx-vp", cont), cv = $(".mx-cv", cont), g = cv.getContext("2d");
  // fundo destacado: já abre rolado até ele
  const alvo = marc.indexOf(true);
  if (alvo >= 0) { vp.scrollTop = Math.max(0, (alvo - 4) * MX.lin); vp.scrollLeft = Math.max(0, (alvo - 3) * MX.col); }
  const fundo = getComputedStyle(cont).getPropertyValue("--card").trim() || "#fff";     // lido uma vez (a troca de tema redesenha tudo)
  const desenhar = () => {
    const W = vp.clientWidth, Hh = vp.clientHeight, dpr = devicePixelRatio || 1;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(Hh * dpr)) {
      cv.width = Math.round(W * dpr); cv.height = Math.round(Hh * dpr); cv.style.width = W + "px"; cv.style.height = Hh + "px";
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const txt = corTexto();
    const sx = vp.scrollLeft, sy = vp.scrollTop, areaH = Hh - MX.pe;
    g.fillStyle = fundo; g.fillRect(0, 0, W, Hh);
    const i0 = Math.floor(sy / MX.lin), i1 = Math.min(n - 1, Math.floor((sy + areaH) / MX.lin));
    const j0 = Math.floor(sx / MX.col), j1 = Math.min(n - 1, Math.floor((sx + W - MX.rotulo) / MX.col));
    // células
    g.save(); g.beginPath(); g.rect(MX.rotulo, 0, W - MX.rotulo, areaH); g.clip();
    g.font = "600 11px Manrope, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const x = MX.rotulo + j * MX.col - sx, y = i * MX.lin - sy, v = r(i, j);
      const [bg, fg] = i === j ? [OURO, "#141a4a"] : corPar(v);
      g.fillStyle = bg; g.fillRect(x + 1, y + 1, MX.col - 2, MX.lin - 2);
      g.fillStyle = fg; g.fillText(v == null ? "n/a" : i === j ? "1" : br(v, 2), x + MX.col / 2, y + MX.lin / 2 + 1);
    }
    g.strokeStyle = OURO; g.lineWidth = 2;
    for (let i = i0; i <= i1; i++) if (marc[i]) g.strokeRect(MX.rotulo - sx + 1, i * MX.lin - sy + 1, n * MX.col - 2, MX.lin - 2);
    for (let j = j0; j <= j1; j++) if (marc[j]) g.strokeRect(MX.rotulo + j * MX.col - sx + 1, -sy + 1, MX.col - 2, n * MX.lin - 2);
    g.restore();
    // nomes das linhas (fixos à esquerda)
    g.save(); g.beginPath(); g.rect(0, 0, MX.rotulo, areaH); g.clip();
    g.fillStyle = fundo; g.fillRect(0, 0, MX.rotulo, areaH);
    g.textAlign = "left"; g.textBaseline = "middle";
    for (let i = i0; i <= i1; i++) {
      const y = i * MX.lin - sy, it = itens[i];
      g.fillStyle = it.cor; if (it.bench) { g.save(); g.translate(13, y + MX.lin / 2); g.rotate(Math.PI / 4); g.fillRect(-4, -4, 8, 8); g.restore(); } else g.fillRect(8, y + MX.lin / 2 - 5, 10, 10);
      g.font = marc[i] ? "800 11.5px Manrope, sans-serif" : "600 11.5px Manrope, sans-serif"; g.fillStyle = marc[i] ? OURO : txt;
      g.fillText(textoCabe(g, `${i + 1}. ${it.nome}`, MX.rotulo - 32), 24, y + MX.lin / 2 + 1);
    }
    g.restore();
    // nomes das colunas (fixos embaixo, na vertical)
    g.save(); g.beginPath(); g.rect(MX.rotulo, areaH, W - MX.rotulo, MX.pe); g.clip();
    g.fillStyle = fundo; g.fillRect(MX.rotulo, areaH, W - MX.rotulo, MX.pe);
    g.textAlign = "right"; g.textBaseline = "middle";
    for (let j = j0; j <= j1; j++) {
      const x = MX.rotulo + j * MX.col - sx + MX.col / 2, it = itens[j];
      g.save(); g.translate(x, areaH + 8); g.rotate(-Math.PI / 2);
      g.font = marc[j] ? "800 11px Manrope, sans-serif" : "600 11px Manrope, sans-serif"; g.fillStyle = marc[j] ? OURO : txt;
      g.fillText(textoCabe(g, `${j + 1}. ${it.nome}`, MX.pe - 16), 0, 0);
      g.restore();
    }
    g.restore();
    // canto e divisórias
    g.fillStyle = fundo; g.fillRect(0, areaH, MX.rotulo, MX.pe);
    g.fillStyle = corTexto(); g.globalAlpha = .6; g.font = "500 11px Manrope, sans-serif"; g.textAlign = "left";
    g.fillText(n > vis || MX.rotulo + n * MX.col > W ? "Role dentro do quadro ↕ ↔" : "", 10, areaH + 20); g.globalAlpha = 1;
    g.strokeStyle = OURO; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(MX.rotulo - .5, 0); g.lineTo(MX.rotulo - .5, Hh); g.moveTo(0, areaH + .5); g.lineTo(W, areaH + .5); g.stroke();
  };
  let pedido = 0;
  vp.addEventListener("scroll", () => { if (!pedido) pedido = requestAnimationFrame(() => { pedido = 0; desenhar(); }); }, { passive: true });
  (obsMatriz[contId] ||= new ResizeObserver(() => obsMatriz[contId].desenhar?.())).disconnect();      // um observador por matriz, reaproveitado
  obsMatriz[contId].desenhar = desenhar; obsMatriz[contId].observe(vp);
  desenhar();
  const tip = $("#corrTip");
  let par = "";                                                  // o texto só é refeito quando o mouse muda de célula
  const esconder = () => { tip.hidden = true; par = ""; };
  cv.onmousemove = (e) => {
    const b = cv.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top;
    if (px < MX.rotulo || py > vp.clientHeight - MX.pe) return esconder();
    const i = Math.floor((py + vp.scrollTop) / MX.lin), j = Math.floor((px - MX.rotulo + vp.scrollLeft) / MX.col);
    if (i < 0 || j < 0 || i >= n || j >= n) return esconder();
    if (par !== i + "," + j) {
      par = i + "," + j; const v = r(i, j);
      tip.innerHTML = `<div class="mini-tit">${i + 1}. ${esc(itens[i].nome)}</div><div class="mini-tit">× ${j + 1}. ${esc(itens[j].nome)}</div>
      <div class="mini-rod">Correlação: <b>${v == null ? "n/a (menos de 20 dias em comum)" : br(v, 2)}</b></div>`;
    }
    moverDica(tip, Math.min(e.clientX + 14, innerWidth - 290), e.clientY + 14); tip.hidden = false;
  };
  cv.onmouseleave = esconder;
}

// fundo destacado: os mais correlacionados, os mais próximos de zero e os menos correlacionados com ele
function extremosCorr(itens, r, marc) {
  const alvo = marc.indexOf(true); if (alvo < 0) return "";
  const outros = itens.map((it, j) => ({ it, v: r(alvo, j) })).filter((x, j) => j !== alvo && x.v != null);
  if (!outros.length) return "";
  const lin = (x) => `<tr><td class="t"><span class="sw${x.it.bench ? " losango" : ""}" style="background:${x.it.cor}"></span>` +
    (x.it.c ? `<span class="lk-fundo" tabindex="0" role="button" data-mini="${esc(x.it.c)}">${esc(x.it.nome)}</span>` : esc(x.it.nome)) + `</td><td>${br(x.v, 2)}</td></tr>`;
  const ord = [...outros].sort((a, b) => b.v - a.v), zero = [...outros].sort((a, b) => Math.abs(a.v) - Math.abs(b.v));
  const bloco = (tit, lista) => `<div><h3 class="sub">${tit}</h3><table class="tb">${lista.map(lin).join("")}</table></div>`;
  return `<div class="corr-ext"><p class="nota">Correlação com <b>${esc(itens[alvo].nome)}</b>:</p>` +
    bloco("Mais correlacionados (andam juntos)", ord.slice(0, 5)) + bloco("Mais próximos de zero (sem relação)", zero.slice(0, 5)) +
    bloco("Menos correlacionados (sentidos opostos)", ord.slice(-5).reverse()) + `</div>`;
}

// matriz inteira reduzida a uma imagem (muitas séries no "Mostrar tudo"); o par aparece ao passar o mouse
function matrizImagem(cont, itens, r, marc, ext) {
  const n = itens.length;
  const lado = Math.max(2, Math.min(14, Math.floor(((cont.clientWidth || 1000) - 30) / n))), tam = lado * n, dpr = devicePixelRatio || 1;
  cont.innerHTML = `<div class="corr-cv"><canvas width="${Math.round(tam * dpr)}" height="${Math.round(tam * dpr)}" style="width:${tam}px;height:${tam}px"></canvas></div>
    <div class="corr-escala"><span>−1</span><i></i><span>+1</span><span class="nota">· matriz inteira (${n} séries) · passe o mouse para ver o par · dourado = o próprio fundo · cinza = menos de 20 dias em comum</span></div>` + ext;
  const cv = $("canvas", cont), g = cv.getContext("2d"), W = cv.width, px = W / n;
  const img = g.createImageData(W, W), buf = img.data;
  const pinta = (i, j, rr, gg, bb, aa) => {
    const y0 = Math.round(i * px), y1 = Math.round((i + 1) * px), x0 = Math.round(j * px), x1 = Math.round((j + 1) * px);
    for (let y = y0; y < y1; y++) for (let x = x0, o = (y * W + x0) * 4; x < x1; x++, o += 4) { buf[o] = rr; buf[o + 1] = gg; buf[o + 2] = bb; buf[o + 3] = aa; }
  };
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const v = r(i, j);
    if (i === j) pinta(i, j, 201, 162, 58, 255);
    else if (v == null) pinta(i, j, 127, 127, 127, 64);
    else if (v >= 0) pinta(i, j, 31, 90, 166, Math.round(255 * (0.08 + Math.min(0.92, v))));
    else pinta(i, j, 208, 38, 44, Math.round(255 * (0.08 + Math.min(0.92, -v))));
  }
  g.putImageData(img, 0, 0); g.scale(dpr, dpr);
  g.strokeStyle = OURO; g.lineWidth = 2;
  marc.forEach((mk, i) => { if (mk) { g.strokeRect(0, i * lado, tam, lado); g.strokeRect(i * lado, 0, lado, tam); } });
  const tip = $("#corrTip");
  let par = "";
  cv.onmousemove = (e) => {
    const b = cv.getBoundingClientRect(), i = Math.floor((e.clientY - b.top) / lado), j = Math.floor((e.clientX - b.left) / lado);
    if (i < 0 || j < 0 || i >= n || j >= n) { tip.hidden = true; par = ""; return; }
    if (par !== i + "," + j) {
      par = i + "," + j; const v = r(i, j);
      tip.innerHTML = `<div class="mini-tit">${i + 1}. ${esc(itens[i].nome)}</div><div class="mini-tit">× ${j + 1}. ${esc(itens[j].nome)}</div>
      <div class="mini-rod">Correlação: <b>${v == null ? "n/a" : br(v, 2)}</b></div>`;
    }
    moverDica(tip, Math.min(e.clientX + 14, innerWidth - 290), e.clientY + 14); tip.hidden = false;
  };
  cv.onmouseleave = () => { tip.hidden = true; par = ""; };
}
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-corr-tudo]");
  if (b) { const k = b.dataset.corrTudo; st.corrTudo[k] = !st.corrTudo[k]; ({ cart: renderCartCorr, rk: renderRkCorr }[k] || renderCorrelacao)(); return; }
  if (e.target.id === "cargaFechar") { $("#painelCarga").hidden = true; e.target.remove(); }
});


// Esc ou clique fora da caixa do painel interrompem o carregamento
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#painelCarga").hidden && interromperCarga()) { e.preventDefault(); e.stopPropagation(); } }, true);
document.addEventListener("click", (e) => {
  if (e.target.id === "cargaInterromper") { interromperCarga(); return; }
  if (e.target.id === "painelCarga") interromperCarga();                     // a área escura em volta da caixa
});
// ============================== caixa de escolha com busca (combo) ==============================
// Usada em "Relativa a", no benchmark da janela móvel e na carteira. Digite para filtrar; ↑ ↓ Enter escolhem; Esc fecha.
const combos = {};
const LIMITE_COMBO = 80;
function criarCombo(id, { opcoes, aoEscolher, placeholder = "Digite para buscar…", limpar = false }) {
  const el = $("#" + id); if (!el) return;
  el.innerHTML = `<input class="combo-in" type="text" autocomplete="off" spellcheck="false" placeholder="${esc(placeholder)}" aria-autocomplete="list">
    <span class="combo-seta" aria-hidden="true">▾</span><div class="combo-lista" role="listbox" hidden></div>`;
  combos[id] = { opcoes, aoEscolher, limpar, rot: "", vis: [], ativo: -1 };
}
function definirCombo(id, rot) { const cb = combos[id]; if (!cb) return; cb.rot = rot; const i = $(`#${id} .combo-in`); if (i && document.activeElement !== i) i.value = rot; }
function abrirCombo(id, filtro) {
  const cb = combos[id], lista = $(`#${id} .combo-lista`);
  const q = semAcento(filtro).trim(), dig = q.replace(/\D/g, "");
  const ok = cb.opcoes().filter((o) => !q || semAcento(o.rot).includes(q) || (dig.length >= 4 && (o.cnpj || "").includes(dig)));
  cb.vis = ok.slice(0, LIMITE_COMBO); cb.ativo = cb.vis.length ? 0 : -1;
  let h = "", grupo = null;
  cb.vis.forEach((o, i) => {
    if (o.grupo !== grupo) { h += `<div class="combo-g">${esc(o.grupo)}</div>`; grupo = o.grupo; }
    h += `<div class="combo-op${i === 0 ? " at" : ""}${o.rot === cb.rot ? " atual" : ""}" data-i="${i}" role="option">` +
      `${o.cor ? `<span class="sw${o.losango ? " losango" : ""}" style="background:${o.cor}"></span>` : ""}${esc(o.rot)}</div>`;
  });
  if (ok.length > LIMITE_COMBO) h += `<div class="combo-mais">+${ok.length - LIMITE_COMBO} itens · digite para filtrar</div>`;
  if (!ok.length) h = `<div class="combo-mais">Nada encontrado</div>`;
  lista.innerHTML = h; lista.hidden = false;
}
function fecharCombo(id) {
  const cb = combos[id]; if (!cb) return;
  $(`#${id} .combo-lista`).hidden = true;
  $(`#${id} .combo-in`).value = cb.limpar ? "" : cb.rot;
}
function escolherCombo(id, i) {
  const cb = combos[id], o = cb.vis[i]; if (!o) return;
  if (!cb.limpar) cb.rot = o.rot;
  $(`#${id} .combo-in`).blur(); fecharCombo(id);
  cb.aoEscolher(o);
}
function moverCombo(id, passo) {
  const cb = combos[id]; if (!cb.vis.length) return;
  cb.ativo = (cb.ativo + passo + cb.vis.length) % cb.vis.length;
  $$(`#${id} .combo-op`).forEach((e) => e.classList.toggle("at", Number(e.dataset.i) === cb.ativo));
  $(`#${id} .combo-op[data-i="${cb.ativo}"]`)?.scrollIntoView({ block: "nearest" });
}
document.addEventListener("focusin", (e) => { const c = e.target.closest?.(".combo"); if (c && e.target.matches(".combo-in")) { e.target.select(); abrirCombo(c.id, ""); } });
document.addEventListener("focusout", (e) => { const c = e.target.closest?.(".combo"); if (c && e.target.matches(".combo-in")) setTimeout(() => fecharCombo(c.id), 150); });
document.addEventListener("input", (e) => { const c = e.target.closest?.(".combo"); if (c && e.target.matches(".combo-in")) abrirCombo(c.id, e.target.value); });
document.addEventListener("keydown", (e) => {
  const c = e.target.closest?.(".combo"); if (!c || !e.target.matches(".combo-in")) return;
  if (e.key === "ArrowDown") { e.preventDefault(); moverCombo(c.id, 1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); moverCombo(c.id, -1); }
  else if (e.key === "Enter") { e.preventDefault(); escolherCombo(c.id, combos[c.id].ativo); }
  else if (e.key === "Escape") { e.target.blur(); }
});
document.addEventListener("mousedown", (e) => {
  const op = e.target.closest?.(".combo-op"); if (!op) return;
  e.preventDefault(); escolherCombo(op.closest(".combo").id, Number(op.dataset.i));
});

// opções comuns: índices e fundos calculados
const opcoesIndices = () => st.idx.disponiveis.map((k) => ({ tipo: "i", v: k, rot: nomeIndice(k), grupo: "Índices", cor: corIndice(k), losango: true }));
const opcoesFundos = (lista = [...new Set([...(st.res?.sel || []), ...st.cart.itens.filter((x) => x.tipo === "f").map((x) => x.v)])]) => { const cores = coresFundos();
  return lista.filter((c) => fundoCart(c)).map((c) => ({ tipo: "f", v: c, rot: st.res?.apelidos[c] || curto(st.porCnpj.get(c)?.NOME || c), cnpj: c, grupo: "Fundos calculados", cor: cores[c] })); };
// todos os fundos da base (para a carteira: os que não estiverem baixados são buscados em "Calcular carteira")
const opcoesBase = (excluir) => st.lista.filter((f) => !excluir.has(f.CNPJ)).map((f) => ({ tipo: "f", v: f.CNPJ, rot: f.NOME, cnpj: f.CNPJ, grupo: "Outros fundos da base" }));

function montarCombos() {
  criarCombo("cbROA", { placeholder: "Digite para buscar a métrica…", opcoes: () => opcoesROA(),
    aoEscolher: (o) => { st.roaEixo = o.v; semZoom("gROA"); renderROA(); } });
  criarCombo("cbEixoY", { placeholder: "Digite para buscar a métrica…", opcoes: () => opcoesROA(),
    aoEscolher: (o) => { st.eixoY = o.v; semZoom("gROA"); renderROA(); } });
  criarCombo("cbTam", { placeholder: "Digite para buscar a métrica…", opcoes: () => [{ tipo: "m", v: "", rot: "Igual para todos", grupo: "Tamanho" }, ...opcoesROA()],
    aoEscolher: (o) => { st.roaTam = o.v; renderROA(); } });
  criarCombo("cbAlvo", { opcoes: () => [...opcoesIndices(), ...opcoesFundos((st.ctx?.dados.linhas || []).map((l) => l._c))],
    aoEscolher: (o) => { st.rel.alvo = o.rot; semZoom("gAcum"); renderAcum(); } });
  criarCombo("cbJmBench", { opcoes: () => [{ tipo: "n", v: "", rot: "Nenhum (retorno absoluto)", grupo: "Sem comparação" }, ...opcoesIndices(), ...opcoesFundos()],
    aoEscolher: (o) => { st.jmBench = { tipo: o.tipo, v: o.v, rot: o.rot }; semZoom("gJM"); calcularJM(); renderJM(); } });
  criarCombo("cbCartAdd", { limpar: true, placeholder: "Digite o nome, CNPJ ou índice…",
    opcoes: () => { const tem = new Set(st.cart.itens.map((x) => x.tipo + x.v)), calc = [...opcoesFundos(), ...opcoesIndices()].filter((o) => !tem.has(o.tipo + o.v));
      return [...calc, ...opcoesBase(new Set([...calc.map((o) => o.v), ...st.cart.itens.map((x) => x.v)]))]; },
    aoEscolher: (o) => { st.cart.itens.push({ tipo: o.tipo, v: o.v, peso: st.cart.itens.length ? 10 : 100 }); salvarCart(); renderCarteira(); } });
  criarCombo("cbCartRef", { opcoes: () => [...opcoesIndices(), ...opcoesFundos()],
    aoEscolher: (o) => { st.cart.ref = { tipo: o.tipo, v: o.v, rot: o.rot }; salvarCart(); calcularCarteira(); } });
  // carteira: alvo do "Relativa a" (índices e ativos da carteira) e benchmark da janela móvel
  criarCombo("cbCartAlvo", { opcoes: () => [...opcoesIndices(), ...(st.cartRes?.validos || []).filter((it) => it.tipo === "f")
      .map((it) => ({ tipo: "f", v: it.v, rot: nomeItem(it), cnpj: it.v, grupo: "Ativos da carteira", cor: corItem(it) }))],
    aoEscolher: (o) => { st.cartUI.rel.alvo = o.rot; semZoom("gCartEvol"); renderCartAcum(); } });
  criarCombo("cbCartJmBench", { opcoes: () => [{ tipo: "n", v: "", rot: "Nenhum (retorno absoluto)", grupo: "Sem comparação" }, ...opcoesIndices(), ...opcoesFundos()],
    aoEscolher: (o) => { st.cartUI.jmBench = { tipo: o.tipo, v: o.v, rot: o.rot }; semZoom("gCartJM"); calcularCartJM(); renderCartJM(); } });
  definirCombo("cbAlvo", st.rel.alvo); definirCombo("cbJmBench", st.jmBench.rot); definirCombo("cbCartRef", st.cart.ref.rot);
  definirCombo("cbCartAlvo", st.cartUI.rel.alvo); definirCombo("cbCartJmBench", st.cartUI.jmBench.rot);
}

// ============================== montagem de carteira ==============================
const salvarCart = () => salvar("carteira", st.cart);
const nomeItem = (it) => (it.tipo === "i" ? nomeIndice(it.v) : st.res?.apelidos[it.v] || curto(st.porCnpj.get(it.v)?.NOME || cnpjFmt(it.v)));
// cotas de um fundo: da análise principal, dos rankings ou baixadas pela própria carteira ("Calcular carteira")
const fundoCart = (c) => st.res?.fundos.get(c) || st.cartFundos?.get(c) || st.rk?.fundos.get(c) || null;
const fimBase = () => st.res?.fimComum ?? diaDe(new Date(st.meta.ultimo_dado));
const corItem = (it) => (it.tipo === "i" ? corIndice(it.v) : coresFundos()[it.v] || PALETA[Math.max(0, st.cart.itens.findIndex((x) => x.v === it.v)) % PALETA.length]);
function serieItem(it) {
  if (it.tipo === "i") return st.idx.niveis[it.v] || null;
  const f = fundoCart(it.v); return f && f.d.length ? { d: f.d, L: f.q } : null;
}
const REBAL = { 0: "", 1: "mensal", 3: "trimestral", 6: "semestral", 12: "anual" };
const corCarteira = () => (escuro() ? "#ffffff" : "#141a4a");
// nome da carteira (a salva que foi carregada ou a que acabou de ser salva); sem nome, "Carteira"
const nomeCart = () => st.cart.nome || "Carteira";
const rotuloRebal = (rebal) => (rebal ? `rebalanceamento ${REBAL[rebal]}` : "comprar e manter");
// série diária -> "fundo" no formato do cálculo de métricas (CDI do dia anterior, como no VBA)
const pseudoFundo = (dias, valores) => prepararFundo(Array.from(dias, (d, t) => ({ d, q: valores[t] })), st.idx.cdiAnterior);

function renderCarteira() {
  if (!st.idx) return;
  $("#secCart").hidden = false;
  const c = st.cart;
  // período escolhido numa pílula ("12 meses"…): as datas andam junto com a base (últimos N meses até a cota mais recente)
  const dp = c.perMeses ? datasPerCart(c.perMeses) : null;
  if (dp) { const ini = isoDe(dp[0]), fim = isoDe(dp[1]); if (c.ini !== ini || c.fim !== fim) { c.ini = ini; c.fim = fim; salvarCart(); } }
  if (!c.ini || !c.fim) { c.perMeses = 12; const f = fimBase(); c.ini = isoDe(somarMeses(f, -12)); c.fim = isoDe(f); salvarCart(); }   // padrão: 12 meses
  if (!st.cartComp) { $("#cartNomeTit").hidden = !c.nome; $("#cartNomeTit").textContent = c.nome; }
  $("#cartRebal").value = String(c.rebal); $("#cartValor").value = c.valor; $("#cartIni").value = c.ini; $("#cartFim").value = c.fim; marcarPeriodoCart();
  $("#cartJmMeses").value = st.cartUI.jmMeses;
  // janela móvel da carteira: datas próprias (padrão: 5 anos de aplicações até a última cota)
  if (!st.cartUI.jmFim) st.cartUI.jmFim = isoDe(fimBase());
  if (!st.cartUI.jmIni) st.cartUI.jmIni = isoDe(somarMeses(fimBase(), -60));
  $("#cartJmIni").value = st.cartUI.jmIni; $("#cartJmFim").value = st.cartUI.jmFim;
  definirCombo("cbCartRef", c.ref.rot);
  $("#cartItens").innerHTML = !c.itens.length ? `<p class="nota">Nenhum ativo ainda. Use "Adicionar fundo ou índice" acima ou "Adicionar todos os fundos calculados".</p>` :
    `<div class="tb-wrap cart-lista"><table class="tb"><thead><tr><th class="t">Ativo</th>${st.rk?.lista.length ? '<th class="t">Ranking</th>' : ""}<th>Peso (%)</th><th><span class="sr-only">Remover</span></th></tr></thead><tbody>${c.itens.map((it, i) => {
      const ok = serieItem(it);
      return `<tr${ok ? "" : ' class="indisp"'}><td class="t"><span class="sw${it.tipo === "i" ? " losango" : ""}" style="background:${corItem(it)}"></span>` +
        (it.tipo === "f" && ok ? `<span class="lk-fundo" tabindex="0" role="button" data-mini="${esc(it.v)}">${esc(nomeItem(it))}</span>` : esc(nomeItem(it))) +
        (ok ? "" : ` <small>· ainda não baixado: clique em Calcular carteira</small>`) + `</td>
        ${st.rk?.lista.length ? `<td class="t cart-rk">${it.tipo === "f" ? rankingsDoFundo(it.v) : ""}</td>` : ""}
        <td><input class="cart-peso" data-i="${i}" type="number" min="0" step="1" value="${it.peso}" aria-label="Peso de ${esc(nomeItem(it))}"></td>
        <td><button class="cart-rm" data-i="${i}" type="button" title="Tirar da carteira" aria-label="Tirar ${esc(nomeItem(it))} da carteira">×</button></td></tr>`; }).join("")}</tbody></table></div>`;
  atualizarSoma();
  calcularCarteira();
}
function atualizarSoma() {
  const s = st.cart.itens.reduce((a, it) => a + (Number(it.peso) || 0), 0);
  const cem = Math.abs(s - 100) < 0.1;                  // tolerância para arredondamentos (ex.: 7 × 14,29 = 100,03)
  $("#cartSoma").innerHTML = st.cart.itens.length ? `Soma dos pesos: <b style="color:var(${cem ? "--pos" : "--neg"})">${br(s, cem ? 0 : 1)}%</b>` +
    (cem ? "" : " (o cálculo usa os pesos proporcionais, como se somassem 100%)") : "";
}
// pílulas de período da carteira: acesa a do período escolhido; "Personalizado" quando as datas foram escolhidas à mão
function marcarPeriodoCart() {
  const p = st.cart.perMeses;
  for (const b of $$("#cartPers [data-cm]")) b.setAttribute("aria-pressed", String(String(p) === b.dataset.cm));
  $("#cartPers0").setAttribute("aria-pressed", String(!p));
}

// ---------- simulação e resumo (indicadores + contribuição de cada ativo)
// simulação e estatísticas de uma carteira no período (a montada na página e cada carteira comparada usam o mesmo cálculo)
// entrada: no "Desde o início" cada ativo entra na carteira no dia da sua 1ª cota (antes, os outros dividem o peso)
function resultadoCart(c, ini, fim, ref = c.ref, entrada = st.cart.perMeses === "inicio") {
  const validos = c.itens.filter((it) => (Number(it.peso) || 0) > 0 && serieItem(it));
  const faltam = c.itens.filter((it) => it.tipo === "f" && !serieItem(it)).length;
  if (!validos.length) return { erro: c.itens.length ? (faltam ? "faltam" : "sem peso") : "vazia", faltam };
  const soma = validos.reduce((a, it) => a + Number(it.peso), 0), pesos = validos.map((it) => Number(it.peso) / soma);
  const ativos = validos.map((it) => ({ s: serieItem(it), nome: nomeItem(it) }));
  const sim = simularCarteira(ativos, pesos, { ini, fim, rebal: Number(c.rebal), entrada });
  if (!sim) return { erro: "sem dias", faltam };
  const d0 = sim.dias[0], dN = sim.dias[sim.dias.length - 1];
  const umSo = (s, nome) => (s ? simularCarteira([{ s, nome }], [1], { ini: d0, fim: dN }) : null);
  const simCdi = umSo(st.idx.niveis.CDI, "CDI"), cdiAnual = simCdi ? estatisticas(simCdi.dias, simCdi.valor).anual : null;
  // índices de taxa e de inflação quase não oscilam: o Sharpe deles não tem sentido e fica de fora
  const semSharpe = (it) => it.tipo === "i" && INDICES[it.v]?.tipo !== "preco";
  const est = (it, dias, v) => { const e = estatisticas(dias, v, cdiAnual); if (e && semSharpe(it)) e.sharpe = null; return e; };
  const eT = estatisticas(sim.dias, sim.valor, cdiAnual), eA = sim.porAtivo.map((v, k) => {
    const i = sim.entrada?.[k] || 0; return est(validos[k], sim.dias.slice(i), v.slice(i));      // cada ativo medido desde que tem cota
  });
  const simRef = umSo(serieItem(ref), ref.rot), eRef = simRef ? est(ref, simRef.dias, simRef.valor) : null;
  const rebal = Number(c.rebal), simBH = rebal ? simularCarteira(ativos, pesos, { ini, fim, rebal: 0, entrada }) : null;
  const eBH = simBH ? estatisticas(simBH.dias, simBH.valor, cdiAnual) : null;
  return { validos, pesos, ativos, sim, d0, dN, simRef, eT, eA, eRef, simBH, eBH, cdiAnual, rebal, faltam, entrada,
    nomes: validos.map(nomeItem), cores: validos.map(corItem) };
}
function calcularCarteira() {
  compNaCarteira();
  const c = st.cart, res = $("#cartRes");
  $("#cartGraf").hidden = true; st.cartRes = null;
  semZoom("gCartEvol", "gCartDD", "gCartRR", "gCartJM");          // pesos, datas ou rebalanceamento mudaram: gráficos voltam ao inteiro
  const ini = diaDe(new Date(c.ini)), fim = diaDe(new Date(c.fim));
  if (st.cartComp) return calcularComparacao(ini, fim);                    // comparando carteiras salvas: as tabelas mostram todas
  const faltam = c.itens.filter((it) => it.tipo === "f" && !serieItem(it)).length;
  $("#cartCalcular").innerHTML = ico("calc") + (faltam ? `Calcular carteira (baixar ${faltam} fundo${faltam > 1 ? "s" : ""})` : "Calcular carteira");
  const R = resultadoCart(c, ini, fim);
  if (R.erro === "vazia") { res.innerHTML = ""; return; }
  if (R.erro === "faltam" || R.erro === "sem peso") { res.innerHTML = `<p class="nota">${R.erro === "faltam" ? "Clique em Calcular carteira para baixar as cotas dos fundos." : "Dê peso maior que zero a pelo menos um ativo."}</p>`; return; }
  if (R.erro) { res.innerHTML = `<p class="nota">Sem dias em comum suficientes para todos os ativos entre ${esc(fmtData(ini))} e ${esc(fmtData(fim))}. Tente outro período ou tire o ativo mais novo.</p>`; return; }
  st.cartRes = R;

  renderCartResumo();
  $("#cartGraf").hidden = false;
  renderCartMetricas(); renderCartAcum(); renderCartDd(); renderCartRisco(); renderCartCorr();
  calcularCartJM(); renderCartJM();
}

// período calculado: a simulação só começa quando todos os ativos têm cotas e termina na última cota comum,
// então pode começar depois do "De" (ativo mais novo) ou terminar antes do "Até" (ativo com cota mais antiga)
function periodoCartHTML() {
  const R = st.cartRes, c = st.cart; if (!R) return "";
  const ini = diaDe(new Date(c.ini)), fim = diaDe(new Date(c.fim)), nome = (k) => `<b>${esc(R.nomes[k])}</b>`;
  const prim = R.ativos.map((a) => a.s.d[0]), ult = R.ativos.map((a) => a.s.d[a.s.d.length - 1]);
  const kIni = prim.indexOf((R.entrada ? Math.min : Math.max)(...prim)), kFim = ult.indexOf(Math.min(...ult));
  const motivos = [];
  if (prim[kIni] > ini) motivos.push(`começa depois de ${fmtData(ini)} porque ${nome(kIni)} só tem cotas desde ${fmtData(prim[kIni])}`);
  // "Desde o início": quem começou depois entra no dia da 1ª cota (até lá os outros dividem o peso dele)
  if (R.entrada) { const tarde = R.sim.entrada.map((t, k) => (t > 0 ? `${nome(k)} em ${fmtData(R.sim.dias[t])}` : "")).filter(Boolean);
    if (tarde.length) motivos.push(`entra${tarde.length > 1 ? "m" : ""} depois, no dia da 1ª cota: ${tarde.join(", ")} (até lá os outros ativos dividem o peso)`); }
  if (fim - ult[kFim] > 7) motivos.push(`termina antes de ${fmtData(fim)} porque a última cota de ${nome(kFim)} é de ${fmtData(ult[kFim])}`);
  return `<p class="nota cart-periodo${motivos.length ? " cart-periodo-aviso" : ""}">Período calculado: <b>${fmtData(R.d0)} a ${fmtData(R.dN)}</b> (${br(R.sim.dias.length, 0)} dias úteis)` +
    (motivos.length ? ` · ${motivos.join("; ")}.` : "") + `</p>`;
}
// ---------- resumo: indicadores e a tabela de ativos (ordenável pelo título; as linhas de totais ficam no fim)
// grupo de cada ativo na tabela de desempenho: categoria XP do fundo; sem ela, a classe CVM; índices à parte
function categoriaAtivo(it) {
  if (it.tipo === "i") return "Índices";
  const xp = st.xp ? camposXP(it.v).Categoria : null;
  return xp || st.porCnpj.get(it.v)?.CLASSIFICACAO_CVM || "Sem classificação";
}
function renderCartResumo() {
  const R = st.cartRes; if (!R) return;
  const c = st.cart, res = $("#cartRes");
  const { validos, sim, dN, simRef, eT, eRef, eBH, rebal } = R;
  const v0 = Number(c.valor) || 0, pp = (v) => (v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + br(Math.abs(v) * 100, 2) + " p.p.");
  const kpi = (rot, val, cor, dest) => `<div class="kpi${dest ? " dest" : ""}"><div class="l">${rot}</div><div class="v" style="${cor || ""}">${val}</div></div>`;
  const exc = eRef && eT.anual != null && eRef.anual != null ? eT.anual - eRef.anual : null;
  let h = `<div class="kpis">` +
    kpi("Retorno no período", brPct(eT.total), corSinal(eT.total)) + kpi("Ao ano", brPct(eT.anual), corSinal(eT.anual)) +
    kpi(`R$ ${br(v0, 0)} viram`, "R$ " + br(v0 * (1 + eT.total), 2), "", true) +
    kpi(`Contra ${esc(curto(c.ref.rot, 22))} (ao ano)`, pp(exc), corSinal(exc), true) +
    kpi("Volatilidade (ao ano)", brPct(eT.vol)) + kpi("Índice de Sharpe", eT.sharpe == null ? "–" : br(eT.sharpe, 2), corSinal(eT.sharpe)) +
    kpi("Máxima queda", brPct(eT.mdd), corSinal(eT.mdd)) +
    kpi("Meses positivos", eT.mesesPos == null ? "–" : `${br(eT.mesesPos * 100, 0)}% de ${eT.nMeses}`) +
    kpi("Melhor / pior mês", `${brPct(eT.melhorMes)} / ${brPct(eT.piorMes)}`) + `</div>` + periodoCartHTML();
  const celP = (v) => `<td style="${corSinal(v)}">${brPct(v)}</td>`;
  const nomeFx = (txt) => `<td class="fx fx-ult t" style="left:0;min-width:240px;max-width:240px" title="${esc(txt.replace(/<[^>]+>/g, ""))}">${txt}</td>`;
  // 1) a carteira inteira (e a referência / o efeito do rebalanceamento): sempre à vista, numa tabela curta
  const linhaE = (cls, rot, e, extra = "") => `<tr class="${cls}">${nomeFx(rot)}<td>${extra}</td>${celP(e.total)}${celP(e.anual)}<td>${brPct(e.vol)}</td>
    <td style="${corSinal(e.sharpe)}">${e.sharpe == null ? "–" : br(e.sharpe, 2)}</td>${celP(e.mdd)}<td></td></tr>`;
  const somaC = sim.contrib.reduce((a, b) => a + b, 0);
  const th = (rot, extra = "") => `<th${extra}><span class="th-txt">${rot}</span></th>`;
  h += `<div class="tb-wrap"><table class="tb cart-tab"><thead><tr>${th("Carteira", ' class="fx fx-ult t" style="left:0;min-width:240px;max-width:240px"')}${th("Peso")}${th("Retorno")}${th("Ao ano")}
    ${th("Volatilidade")}${th("Sharpe")}${th("Máx. queda")}${th("Contribuição para o retorno")}</tr></thead><tbody>
    <tr class="cart-total">${nomeFx(`${esc(nomeCart())} <small class="nota">· ${rotuloRebal(rebal)}</small>`)}<td>100%</td>${celP(eT.total)}${celP(eT.anual)}
      <td>${brPct(eT.vol)}</td><td style="${corSinal(eT.sharpe)}">${eT.sharpe == null ? "–" : br(eT.sharpe, 2)}</td>${celP(eT.mdd)}<td style="${corSinal(somaC)}"><b>${brPct(somaC)}</b></td></tr>` +
    (eRef ? linhaE("cart-ref", `Referência: ${esc(c.ref.rot)}`, eRef) +
      `<tr class="cart-ref ef">${nomeFx(`${esc(nomeCart())} contra a referência`)}<td></td><td style="${corSinal(eT.total - eRef.total)}">${pp(eT.total - eRef.total)}</td>
       <td style="${corSinal(exc)}">${pp(exc)}</td><td colspan="4"></td></tr>` : "") +
    (eBH ? linhaE("cart-ref", "Mesma carteira sem rebalancear", eBH, "100%") +
      `<tr class="cart-ref ef">${nomeFx(`Efeito do rebalanceamento ${REBAL[rebal]}`)}<td></td><td style="${corSinal(eT.total - eBH.total)}">${pp(eT.total - eBH.total)}</td><td colspan="5"></td></tr>` : "") +
    `</tbody></table></div>`;
  h += `<h4 class="cart-ativos-tit">Ativos <small class="nota">(${validos.length})</small></h4>` + tabelaAtivosCart(R, "cartAtivos");
  // o período calculado (e por que difere das datas escolhidas) fica na linha logo abaixo dos indicadores
  const refCurta = simRef && simRef.dias[simRef.dias.length - 1] < dN ? `A referência só tem dado até ${fmtData(simRef.dias[simRef.dias.length - 1])}. ` : "";
  h += `<p class="nota">${refCurta}${NOTA_CONTRIB}</p>`;
  res.innerHTML = h;
}
const NOTA_CONTRIB = `Contribuição = quanto cada ativo gerou de resultado sobre o valor inicial, considerando o peso que ele tinha a cada dia; a soma é o retorno da carteira.
    Sharpe sobre o CDI do mesmo período. Não considera impostos, taxas de saída nem prazos de resgate.`;
// cada ativo: a mesma tabela das métricas (ordena pelo título, filtra no topo, rola), agrupada pela categoria XP (ou classe CVM)
function tabelaAtivosCart(R, tab) {
  const { validos, pesos, sim, eA } = R, maxC = Math.max(1e-9, ...sim.contrib.map(Math.abs));
  const linhasO = validos.map((it, k) => ({ k, Fundo: nomeItem(it), peso: pesos[k], total: eA[k].total, anual: eA[k].anual, vol: eA[k].vol, sharpe: eA[k].sharpe, mdd: eA[k].mdd, contrib: sim.contrib[k],
    _cat: categoriaAtivo(it) }));
  const colsO = [
    { chave: "Fundo", nome: "Ativo", tipo: "txt", html: (v, l) => { const it = validos[l.k];
      return `<span class="sw${it.tipo === "i" ? " losango" : ""}" style="background:${corItem(it)}"></span>` +
        (it.tipo === "f" ? `<span class="lk-fundo" tabindex="0" role="button" data-mini="${esc(it.v)}">${esc(v)}</span>` : esc(v)); } },
    { chave: "peso", nome: "Peso", tipo: "pct", html: (v) => `${br(v * 100, 1)}%` },
    { chave: "total", nome: "Retorno", tipo: "pct", cor: true }, { chave: "anual", nome: "Ao ano", tipo: "pct", cor: true },
    { chave: "vol", nome: "Volatilidade", tipo: "pct" }, { chave: "sharpe", nome: "Sharpe", tipo: "num2", cor: true },
    { chave: "mdd", nome: "Máx. queda", tipo: "pct", cor: true },
    { chave: "contrib", nome: "Contribuição para o retorno", tipo: "pct", html: (v) => `<b style="${corSinal(v)}">${brPct(v)}</b>` +
      `<span class="minibar"><i class="${v >= 0 ? "up" : "down"}" style="width:${(Math.abs(v) / maxC * 50).toFixed(1)}%"></i></span>` },
  ];
  return `<div class="cart-ativos">` + tabelaHTML({ colunas: colsO, linhas: agruparLinhas(ordenar(linhasO, tab, colsO), tab, (l) => l._cat,
    (m) => `peso ${br(m.reduce((a, l) => a + l.peso, 0) * 100, 1)}% · contribuição ${brPct(m.reduce((a, l) => a + l.contrib, 0))}`),
    fixas: 1, larguras: [240], ordenavel: tab, altura: 330 }) + `</div>`;
}

const colunasMetricasCart = () => colunasResumoMetricas().map((c) => (c.chave !== "Fundo" ? c : { ...c, nome: "Carteira / ativo",
  html: (v, l) => (l._cart ? `<b>★ ${esc(v)}</b>` : `<span class="sw${l._idx ? " losango" : ""}" style="background:${l._cor}"></span>` +
    (l._c ? `<span class="lk-fundo" tabindex="0" role="button" data-mini="${esc(l._c)}">${esc(v)}</span>` : esc(v))) }));
// ---------- métricas completas (as mesmas da tabela de cima), para a carteira e cada ativo no período da carteira
const cacheAtivo = new Map();             // métricas dos ativos não mudam com os pesos: guardadas por ativo + período
function renderCartMetricas() {
  const R = st.cartRes; if (!R) return;
  const peso = Number($("#peso").value) / 100, opc = { ini: R.d0, fim: R.dN, ...opcPeso() };
  const linhaDe = (nome, f, extra = {}) => { const r = f ? calcularFundo(f, st.idx.ibov, "Personalizado", peso, opc) : null; return r && Object.assign(r, { Fundo: nome }, extra); };
  const linhas = [linhaDe(`${nomeCart()}${R.rebal ? ` (${rotuloRebal(R.rebal)})` : ""}`, pseudoFundo(R.sim.dias, R.sim.valor), { _cart: true })];
  if (R.simBH) linhas.push(linhaDe("Mesma carteira sem rebalancear", pseudoFundo(R.simBH.dias, R.simBH.valor), { _cart: true }));
  R.validos.forEach((it, k) => {
    const fc = it.tipo === "f" ? fundoCart(it.v) : null;      // nº de cotas e "Var. ponderada" na chave: cotas novas ou a opção ligada recalculam
    const chave = `${it.tipo}${it.v}|${R.d0}|${R.dN}|${peso}|${R.cores[k]}|${fc?.d.length ?? ""}|${st.pesoPeriodo ? 1 : 0}`;
    if (!cacheAtivo.has(chave)) {
      const f = fc || (it.tipo === "f" ? null : pseudoFundo(R.sim.dias, R.sim.porAtivo[k]));
      cacheAtivo.set(chave, linhaDe(R.nomes[k], f, { _c: it.tipo === "f" ? it.v : null, _cor: R.cores[k], _idx: it.tipo === "i" }));
    }
    linhas.push(cacheAtivo.get(chave));
  });
  if (cacheAtivo.size > 3000) cacheAtivo.clear();
  const fora = new Set(["CNPJ", "Classificação CVM", "Classificação ANBIMA", "Cota Inicial", "Cota Final", "Captação Líquida no Período", "Objetivo de retorno"]);
  const cols = COLUNAS.filter(([, n]) => !fora.has(n));
  // colunas completas: usadas pelo relatório (Excel/PDF)
  const colunasRel = cols.map(([, n, t]) => {
    const c = { chave: n, nome: n, tipo: t, cor: t === "pct" };
    if (n === "Fundo") c.nome = "Carteira / ativo";
    return c;
  });
  // na tela: as mesmas colunas resumidas da tabela de métricas da análise; clique na linha de um fundo abre o painel
  const colunas = colunasMetricasCart();
  const vis = linhas.filter(Boolean).map(linhaTelaCart);
  const ord = [...vis.filter((l) => l._cart), ...ordenar(vis.filter((l) => !l._cart), "cartMet", colunas)];
  R.metricas = { colunas: colunasRel, colunasTela: colunas, linhas: ord };
  $("#cartMetricas").innerHTML = tabelaMetricasCart(colunas, ord, "cartMet");
}
function linhaTelaCart(l) {
    if (!l._c) return { ...l, CNPJ: "", _classif: "" };
    const x = st.xp ? { ...l, ...camposXP(l._c) } : { ...l }, cad = st.porCnpj.get(l._c) || {};
    x.CNPJ = cnpjFmt(l._c); x._classif = x["Classificação XP"] || cad.CLASSIFICACAO_ANBIMA || cad.CLASSIFICACAO_CVM || "";
    x["Classificação ANBIMA"] = cad.CLASSIFICACAO_ANBIMA; x["Classificação CVM"] = cad.CLASSIFICACAO_CVM;
    x._pl = cad.VL_PATRIM_LIQ ?? null; x._capt = l["Captação Líquida no Período"];
    if (x["XP Nome"]) { x._nomeCVM = l.Fundo; x.Fundo = String(x["XP Nome"]).toLocaleUpperCase("pt-BR"); }
    return x;
}
function tabelaMetricasCart(colunas, ord, tab) {
  return tabelaHTML({ colunas, linhas: ord, fixas: st.xp ? 5 : 2, larguras: st.xp ? [80, 72, 48, 56, 240] : [240, 136],
    grupos: colunas.map((c) => c.g), ordenavel: tab, destacar: ord.map((l) => !l._cart && casa(st.destaque, l.Fundo, l._nomeCVM)),
    classes: ord.map((l) => (l._cart ? "cart-total" : "")), altura: 420,
    atrLinha: (l) => (l._c && !l._cart ? ` data-fundo="${esc(l._c)}" tabindex="0" title="Ver o painel do fundo"` : "") }) +
    `<p class="nota">Clique no nome de um fundo (ou na linha dele) para ver o painel com todas as métricas no período da carteira.</p>`;
}

// ---------- rentabilidade acumulada (com "Relativa a") e drawdown
function seriesCarteira(campo) {     // campo: "acum" (retorno acumulado) ou "dd" (queda desde o pico)
  const R = st.cartRes, x = R.sim.dias, conv = (v) => (campo === "acum" ? Array.from(v, (y) => y - 1) : curvaDrawdown(v));
  const s = R.validos.map((it, k) => ({ nome: R.nomes[k], c: it.tipo === "f" ? it.v : null, cor: R.cores[k], x, y: conv(R.sim.porAtivo[k]), fraca: true }));
  if (campo === "acum" && R.simRef) s.push({ nome: "Referência: " + st.cart.ref.rot, cor: corItem(st.cart.ref), x: R.simRef.dias, y: conv(R.simRef.valor), bench: true });
  s.push({ nome: nomeCart(), cor: corCarteira(), x, y: conv(R.sim.valor), forte: true });
  return s;
}
// comparação: a carteira aberta mostra os fundos dela; as outras ficam só no consolidado
// cores das carteiras comparadas: paleta própria, sem repetir as dos fundos (que usam PALETA), para não confundir a linha
// consolidada com a de um fundo quando a carteira está aberta
const CORES_CART = ["#c9a23a", "#8e44ad", "#0c8a4e", "#e8590c", "#3b5bdb", "#d6336c", "#5c940d", "#0b7285"];
const corComp = (i) => CORES_CART[i % CORES_CART.length];
const atrCartComp = (l) => (l._cart != null ? ` data-cart-alt="${l._cart}" title="Clique para ${st.cartAbertas?.has(l._cart) ? "voltar ao consolidado" : "ver os fundos desta carteira"}"` : "");
const classeCartComp = (i) => `cart-consol${st.cartAbertas?.has(i) ? " cart-aberta" : ""}`;
// nome clicável da carteira nas tabelas dos gráficos: "+" (ver os fundos) ou "−" (voltar ao consolidado)
const nomeCartAlt = (i, nome) => `<span class="cart-alt-nome"><b class="cart-tog" aria-hidden="true">${st.cartAbertas?.has(i) ? "−" : "+"}</b>${esc(nome)}</span>`;
// faixa acima de cada gráfico: como abrir uma carteira e um botão para fechar cada carteira aberta
function dicasComp() {
  for (const el of $$("[data-dica-comp]")) {
    el.hidden = !st.cartComp;
    if (!st.cartComp || !st.cartCompRes) { el.innerHTML = ""; continue; }
    const abertas = [...st.cartAbertas].filter((i) => st.cartCompRes.lista[i]);
    el.innerHTML = `<span class="nota">${ico("info")}Clique numa carteira (no gráfico ou no nome com <b>+</b> na tabela) para ver os fundos dela.</span>` +
      abertas.map((i) => `<button type="button" class="sec mini-btn cart-fechar" data-cart-fechar="${i}" title="Volta ${esc(st.cartCompRes.lista[i].nome)} ao consolidado">− Fechar ${esc(st.cartCompRes.lista[i].nome)}</button>`).join("");
  }
}
function rotuloFundoComp(R, k, nome) { return [...st.cartAbertas].filter((i) => !st.cartCompRes.lista[i]?.R.erro).length > 1 ? `${R.nomes[k]} · ${nome}` : R.nomes[k]; }
function refComp() {
  const { ini, fim } = st.cartCompRes, ref = st.cart.ref, sr = serieItem(ref);
  return sr ? simularCarteira([{ s: sr, nome: ref.rot }], [1], { ini, fim }) : null;
}
function seriesComp(campo) {
  const conv = (v) => (campo === "acum" ? Array.from(v, (y) => y - 1) : curvaDrawdown(v)), s = [];
  st.cartCompRes.lista.forEach(({ nome, R }, i) => {
    if (R.erro) return;
    const x = R.sim.dias;
    if (st.cartAbertas.has(i)) R.validos.forEach((it, k) => s.push({ nome: rotuloFundoComp(R, k, nome), c: it.tipo === "f" ? it.v : null, cor: R.cores[k], x, y: conv(R.sim.porAtivo[k]), fraca: true }));
    s.push({ nome, cor: corComp(i), x, y: conv(R.sim.valor), forte: true, _cart: i });
  });
  if (campo === "acum") { const r = refComp(); if (r) s.push({ nome: "Referência: " + st.cart.ref.rot, cor: corItem(st.cart.ref), x: r.dias, y: conv(r.valor), bench: true }); }
  return s;
}
const vistaCart = () => (st.cartComp ? (st.cartCompRes ? { d0: st.cartCompRes.ini, dN: st.cartCompRes.fim } : null) : st.cartRes);
const linhaLegCart = (s) => ({ Fundo: s.nome, _c: s.c, cor: s.cor, _cart: s._cart, _classe: s._cart != null ? classeCartComp(s._cart) : "" });
function alternarCartAberta(i) {
  if (!st.cartComp) return;
  st.cartAbertas.has(i) ? st.cartAbertas.delete(i) : st.cartAbertas.add(i);
  renderCompGraficos();
}
function renderCompGraficos() {
  if (!st.cartCompRes) return;
  $("#cartGraf").hidden = false;
  renderCartAcum(); renderCartDd(); renderCartRisco(); renderCartCorr(); calcularCartJM(); renderCartJM(); bannerComp(); dicasComp();
}
function renderCartAcum() {
  const R = vistaCart(); if (!R) return;
  const u = st.cartUI.rel;
  $("#cartRelCtl").hidden = !u.on;
  $$("#cartRelModo button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === (u.on ? u.modo : "abs"))));
  definirCombo("cbCartAlvo", u.alvo);
  let series = st.cartComp ? seriesComp("acum") : seriesCarteira("acum"), ref = null, fmtY = (v) => brPct(v, 1);
  if (u.on) {
    const k = st.idx.disponiveis.find((x) => nomeIndice(x) === u.alvo);
    let bench = null;
    if (k) { const s1 = simularCarteira([{ s: st.idx.niveis[k], nome: u.alvo }], [1], { ini: R.d0, fim: R.dN }); if (s1) bench = { x: s1.dias, y: Array.from(s1.valor, (v) => v - 1) }; }
    else bench = series.find((s) => s.nome === u.alvo);
    if (bench) {
      series = series.filter((s) => !s.bench && s.nome !== u.alvo).map((s) => relativa(s, bench, u.modo));
      ref = u.modo === "dif" ? 0 : 1; if (u.modo === "pct") fmtY = (v) => brPct(v, 0);
    }
    $("#cartRelNota").textContent = u.modo === "dif" ? `Rentabilidade acumulada menos a do ${u.alvo}.` : `Rentabilidade ÷ a do ${u.alvo}. Início omitido enquanto o alvo está perto de zero.`;
  } else $("#cartRelNota").textContent = "";
  grafico("gCartEvol", series, { fmtY, ref, xMin: R.d0, xMax: R.dN });
  $("#legCartEvol").innerHTML = tabelaLegenda("cartAcum", series.map((s) => ({ ...linhaLegCart(s), Final: finalDe(s) })), ["Final"], st.cartComp ? { todos: true, atr: atrCartComp, rotulo: "Carteira / fundo" } : {});
}
function renderCartDd() {
  const R = vistaCart(); if (!R) return;
  const series = st.cartComp ? seriesComp("dd") : seriesCarteira("dd");
  grafico("gCartDD", series, { xMin: R.d0, xMax: R.dN });
  const mdd = (s) => Math.min(0, ...s.y);
  $("#legCartDD").innerHTML = tabelaLegenda("cartDd", series.map((s) => ({ ...linhaLegCart(s), Final: finalDe(s), "Máx. queda": mdd(s) })), ["Final", "Máx. queda"], st.cartComp ? { todos: true, atr: atrCartComp, rotulo: "Carteira / fundo" } : {});
}

// ---------- risco × retorno (eixo retorno ou Sharpe) com a tabela ao lado
function pontosRiscoComp() {
  const pts = [];
  st.cartCompRes.lista.forEach(({ nome, R }, i) => {
    if (R.erro) return;
    if (st.cartAbertas.has(i)) R.validos.forEach((it, k) => pts.push({ nome: rotuloFundoComp(R, k, nome), c: it.tipo === "f" ? it.v : null, cor: R.cores[k], anual: R.eA[k].anual, vol: R.eA[k].vol, sharpe: R.eA[k].sharpe, tipo: it.tipo === "i" ? "bench" : "fundo" }));
    pts.push({ nome, cor: corComp(i), anual: R.eT.anual, vol: R.eT.vol, sharpe: R.eT.sharpe, tipo: "carteira", _cart: i });
  });
  const r = refComp(), ref = st.cart.ref;
  if (r) { const simC = simularCarteira([{ s: st.idx.niveis.CDI, nome: "CDI" }], [1], { ini: st.cartCompRes.ini, fim: st.cartCompRes.fim });
    const e = estatisticas(r.dias, r.valor, simC ? estatisticas(simC.dias, simC.valor).anual : null);
    if (ref.tipo === "i" && INDICES[ref.v]?.tipo !== "preco") e.sharpe = null;
    pts.push({ nome: "Referência: " + ref.rot, cor: corItem(ref), anual: e.anual, vol: e.vol, sharpe: e.sharpe, tipo: "bench" }); }
  return pts;
}
function renderCartRisco() {
  const R = vistaCart(); if (!R) return;
  const eixo = st.cartUI.eixo, chaveX = eixo === "ret" ? "anual" : "sharpe";
  $$("#cartRiscoEixo button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.e === eixo));
  let pts;
  if (st.cartComp) pts = pontosRiscoComp();
  else {
    pts = R.validos.map((it, k) => ({ nome: R.nomes[k], c: it.tipo === "f" ? it.v : null, cor: R.cores[k], anual: R.eA[k].anual, vol: R.eA[k].vol, sharpe: R.eA[k].sharpe, tipo: it.tipo === "i" ? "bench" : "fundo" }));
    if (R.eRef) pts.push({ nome: "Referência: " + st.cart.ref.rot, cor: corItem(st.cart.ref), anual: R.eRef.anual, vol: R.eRef.vol, sharpe: R.eRef.sharpe, tipo: "bench" });
    pts.push({ nome: nomeCart(), cor: OURO, anual: R.eT.anual, vol: R.eT.vol, sharpe: R.eT.sharpe, tipo: "carteira" });
  }
  st.cartUI.pts = pts;
  const algum = pts.some((p) => p.tipo === "fundo" && casa(st.destaque, p.nome));
  graficoRR("gCartRR", pts.filter((p) => p[chaveX] != null).map((p) => {
    const m = p.tipo === "fundo" && algum && casa(st.destaque, p.nome);
    return { nome: p.nome, cor: p.cor, x: p[chaveX], y: p.vol, tipo: p.tipo, forte: m, apagado: algum && p.tipo === "fundo" && !m, _c: p.tipo === "fundo" ? p.c || p._c || null : null, _cart: p._cart };
  }), { fmtX: chaveX === "anual" ? (v) => brPct(v, 1) : (v) => br(v, 2), tituloX: chaveX === "anual" ? "Retorno (% a.a.)" : "Sharpe (sobre o CDI)", refX: chaveX === "sharpe" ? 0 : null });
  renderTabCartRisco();
}
function renderTabCartRisco() {
  const pts = st.cartUI.pts; if (!pts) return;
  const chaveX = st.cartUI.eixo === "ret" ? "anual" : "sharpe";
  const colunas = [
    { chave: "nome", nome: st.cartComp ? "Carteira / ativo" : "Ativo", tipo: "txt", html: (v, l) => (l.tipo === "carteira" ? (l._cart != null ? `<b>★ ${nomeCartAlt(l._cart, v)}</b>` : `<b>★ ${esc(v)}</b>`) :
      `<span class="sw${l.tipo === "bench" ? " losango" : ""}" style="background:${l.cor}"></span>` + (l.c ? `<span class="lk-fundo" tabindex="0" role="button" data-mini="${esc(l.c)}">${esc(v)}</span>` : `<i>${esc(v)}</i>`)) },
    { chave: "anual", nome: "Retorno a.a.", tipo: "pct", cor: true }, { chave: "vol", nome: "Volatilidade", tipo: "pct" }, { chave: "sharpe", nome: "Sharpe", tipo: "num2", cor: true }];
  const linhas = st.ord.cartRisco ? ordenar(pts, "cartRisco", colunas) : [...pts].sort((a, b) => (b[chaveX] ?? -Infinity) - (a[chaveX] ?? -Infinity));
  $("#tabCartRisco").innerHTML = tabelaHTML({ colunas, linhas, fixas: 1, larguras: [210], ordenavel: "cartRisco", altura: 420,
    destacar: linhas.map((p) => p.tipo === "fundo" && casa(st.destaque, p.nome)),
    classes: linhas.map((p) => (p.tipo === "carteira" ? `cart-total${p._cart != null ? " " + classeCartComp(p._cart) : ""}` : "")), atrLinha: st.cartComp ? atrCartComp : null });
}

// ---------- correlação entre os ativos e a carteira
function renderCartCorr() {
  if (st.cartComp) {
    if (!st.cartCompRes) return;
    const itens = [];
    st.cartCompRes.lista.forEach(({ nome, R }, i) => {
      if (R.erro) return;
      const rets = (v) => { const m = new Map(); for (let t = 1; t < v.length; t++) m.set(R.sim.dias[t], v[t] / v[t - 1] - 1); return m; };
      if (st.cartAbertas.has(i)) R.validos.forEach((it, k) => itens.push({ nome: rotuloFundoComp(R, k, nome), c: it.tipo === "f" ? it.v : null, cnpj: it.tipo === "f" ? it.v : "", cor: R.cores[k], bench: it.tipo === "i", ret: rets(R.sim.porAtivo[k]) }));
      itens.push({ nome: `★ ${nome}`, cor: corComp(i), bench: true, ret: rets(R.sim.valor) });
    });
    st.cartCompRes.corr = { itens, m: matrizCorrelacao(itens.map((i) => i.ret)) };
    return renderMatrizCorr("tabCartCorr", "cart", itens, st.cartCompRes.corr.m);
  }
  const R = st.cartRes; if (!R) return;
  const rets = (v) => { const m = new Map(); for (let t = 1; t < v.length; t++) m.set(R.sim.dias[t], v[t] / v[t - 1] - 1); return m; };
  const itens = R.validos.map((it, k) => ({ nome: R.nomes[k], c: it.tipo === "f" ? it.v : null, cnpj: it.tipo === "f" ? it.v : "", cor: R.cores[k], bench: it.tipo === "i", ret: rets(R.sim.porAtivo[k]) }));
  itens.push({ nome: `★ ${nomeCart()}`, cor: OURO, bench: true, ret: rets(R.sim.valor) });
  R.corr = { itens, m: matrizCorrelacao(itens.map((i) => i.ret)) };
  renderMatrizCorr("tabCartCorr", "cart", itens, R.corr.m);
}

// ---------- janela móvel da carteira e dos ativos (no período da carteira)
function calcularCartJM() {
  const R = st.cartComp ? null : st.cartRes; if (!R && !st.cartCompRes) return;
  const b = st.cartUI.jmBench, meses = st.cartUI.jmMeses;
  let bench = b.tipo === "n" ? "" : b.v, nomeB = b.tipo === "n" ? "" : b.rot;
  if (b.tipo === "f") { const g = fundoCart(b.v); if (g) bench = { fundo: g }; else { bench = "CDI"; nomeB = "CDI"; } }
  const ini = diaDe(new Date(st.cartUI.jmIni)), fim = diaDe(new Date(st.cartUI.jmFim));
  // carteira refeita no período da janela móvel (mesmos pesos e rebalanceamento)
  const p = { bench, meses, ini, fim };
  const ativosJM = (R0, rot) => R0.validos.map((it, k) => {
    const s = R0.ativos[k].s;
    return { nome: rot(k), c: it.tipo === "f" ? it.v : null, cor: R0.cores[k], fraca: true, f: it.tipo === "f" ? fundoCart(it.v) : pseudoFundo(s.d, s.L) };
  });
  let lista = [], simJ = null;
  if (R) {
    simJ = simularCarteira(R.ativos, R.pesos, { ini, fim, rebal: R.rebal, entrada: R.entrada });
    lista = [...(simJ ? [{ nome: `★ ${nomeCart()}`, cor: corCarteira(), forte: true, f: pseudoFundo(simJ.dias, simJ.valor) }] : []), ...ativosJM(R, (k) => R.nomes[k])];
  } else st.cartCompRes.lista.forEach(({ nome, R: Rc }, i) => {            // comparação: cada carteira refeita no período da janela móvel
    if (Rc.erro) return;
    const sj = simularCarteira(Rc.ativos, Rc.pesos, { ini, fim, rebal: Rc.rebal, entrada: Rc.entrada });
    if (st.cartAbertas.has(i)) lista.push(...ativosJM(Rc, (k) => rotuloFundoComp(Rc, k, nome)));
    if (sj) lista.push({ nome, cor: corComp(i), forte: true, f: pseudoFundo(sj.dias, sj.valor), _cart: i });
  });
  lista = lista.filter((x) => !(b.tipo === "f" && x.c === b.v));
  for (const x of lista) { x.linhas = janelaMovel(x.f, st.idx, p); x.resumo = x.linhas.length ? resumoJanela(x.linhas) : null; }
  (R || st.cartCompRes).jm = { p, nomeB, lista: lista.filter((x) => x.resumo), simJ, comp: !R };
}
const jmCart = () => (st.cartComp ? st.cartCompRes?.jm : st.cartRes?.jm);
function renderCartJM() {
  const jm = jmCart(); if (!jm) return;
  const n = jm.lista.reduce((s, x) => s + x.linhas.length, 0);
  $("#cartJmCorpo").hidden = !jm.lista.length;
  if (!jm.lista.length) { $("#cartJmInfo").innerHTML = `<p class="nota">Nenhuma janela de ${jm.p.meses} meses cabe entre ${fmtData(jm.p.ini)} e ${fmtData(jm.p.fim)}. Diminua a duração ou amplie as datas.</p>`; return; }
  const prim = Math.min(...jm.lista.map((x) => x.resumo.primeira)), ult = Math.max(...jm.lista.map((x) => x.resumo.ultima));
  $("#cartJmInfo").innerHTML = [`<b>${jm.p.meses} meses</b> de aplicação`, `benchmark: <b>${esc(jm.nomeB || "nenhum")}</b>`,
    `aplicações de <b>${fmtData(prim)}</b> a <b>${fmtData(ult)}</b>`, `<b>${br(n, 0)}</b> janelas`].map((t) => `<span>${t}</span>`).join("") +
    (jm.simJ?.cortadoIni ? `<span class="aviso-chip">a carteira só começa em ${fmtData(jm.simJ.dias[0])}, ${jm.simJ.entrada ? "na 1ª cota do ativo mais antigo" : "quando todos os ativos têm cota"}</span>` : "") +
    (!jm.simJ && !jm.comp ? `<span class="aviso-chip">a carteira não tem dias em comum nesse intervalo; aparecem só os ativos</span>` : "");
  const series = jm.lista.map((x) => { const v = x.linhas.filter((l) => l.dif != null); return { nome: x.nome, c: x.c, cor: x.cor, forte: x.forte, fraca: x.fraca, _cart: x._cart, x: v.map((l) => l.ini), y: v.map((l) => l.dif) }; });
  grafico("gCartJM", series, { ref: 0, xMin: prim, xMax: ult, tituloX: (x) => `Aplicação em ${fmtData(x)}` });
  $("#legCartJM").innerHTML = tabelaLegenda("cartJM", jm.lista.map((x, i) => ({ ...linhaLegCart(series[i]),
    Final: series[i].y.length ? series[i].y[series[i].y.length - 1] : null, Mediana: x.resumo.med.dif })), ["Final", "Mediana"], st.cartComp ? { todos: true, atr: atrCartComp, rotulo: "Carteira / fundo" } : {});
  renderTabCartJM();
}
function renderTabCartJM() {
  const jm = jmCart(); if (!jm || !jm.lista.length) return;
  $("#tabCartJM").innerHTML = htmlResumoJM(jm.lista.map((x) => ({ _c: x.c, _cart: x._cart, Fundo: x.nome, CNPJ: x.c ? cnpjFmt(x.c) : "", resumo: x.resumo })), jm.nomeB, "cartJM",
    st.cartComp ? (l) => (l._cart != null ? classeCartComp(l._cart) : "") : null, null, null, st.cartComp ? atrCartComp : null);
}

let tCart;
const recalcularCarteiraDepois = () => { clearTimeout(tCart); tCart = setTimeout(calcularCarteira, 400); };
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.matches(".cart-peso")) { st.cart.itens[Number(t.dataset.i)].peso = Math.max(0, Number(t.value) || 0); salvarCart(); atualizarSoma(); recalcularCarteiraDepois(); }
});
document.addEventListener("change", (e) => {
  const t = e.target, c = st.cart;
  if (t.id === "cartRebal") { c.rebal = Number(t.value); salvarCart(); calcularCarteira(); }
  else if (t.id === "cartValor") { c.valor = Math.max(0, Number(t.value) || 0); salvarCart(); calcularCarteira(); }
  else if (t.id === "cartIni" || t.id === "cartFim") { c[t.id === "cartIni" ? "ini" : "fim"] = t.value; c.perMeses = 0; salvarCart(); marcarPeriodoCart(); if (c.ini && c.fim) calcularCarteira(); }

  else if (t.id === "cartJmMeses") st.cartUI.jmMeses = Math.max(1, Math.min(240, Number(t.value) || 12));
  else if (t.id === "cartJmIni" || t.id === "cartJmFim") st.cartUI[t.id === "cartJmIni" ? "jmIni" : "jmFim"] = t.value;
});
document.addEventListener("click", (e) => {
  const t = e.target, c = st.cart;
  if (t.matches(".cart-rm[data-i]")) { c.itens.splice(Number(t.dataset.i), 1); salvarCart(); renderCarteira(); }   // só o × da carteira (os outros × e lixeiras usam a mesma classe)
  else if (t.id === "cartIguais" || t.id === "cartNormalizar") {
    const n = c.itens.length, s = c.itens.reduce((a, it) => a + (Number(it.peso) || 0), 0);
    if (!n) return;
    c.itens.forEach((it) => (it.peso = t.id === "cartIguais" || !s ? Math.round(10000 / n) / 100 : Math.round(Number(it.peso) / s * 10000) / 100));
    salvarCart(); renderCarteira();
  }
  else if (t.id === "cartTodos") {
    const tem = new Set(c.itens.filter((x) => x.tipo === "f").map((x) => x.v));
    (st.res?.sel || []).forEach((x) => { if (!tem.has(x) && st.res.fundos.get(x)) c.itens.push({ tipo: "f", v: x, peso: 0 }); });
    const n = c.itens.length; c.itens.forEach((it) => (it.peso = Math.round(10000 / n) / 100));
    salvarCart(); renderCarteira();
  }
  else if (t.id === "cartLimpar") { if (c.itens.length && !confirm("Tirar todos os ativos da carteira?")) return; c.itens = []; c.nome = ""; salvarCart(); renderCarteira(); }
  else if (t.id === "cartPers0") { c.perMeses = 0; salvarCart(); marcarPeriodoCart(); $("#cartIni").focus(); }      // Personalizado: as datas ficam como estão, para editar
  else if (t.closest?.("#cartPers [data-cm]")) { c.perMeses = perCartSeguro(t.closest("[data-cm]").dataset.cm); renderCarteira(); }     // renderCarteira acerta as datas e salva
  else if (t.closest?.("#cartRelModo button")) { const m = t.closest("button").dataset.m, r = st.cartUI.rel; r.on = m !== "abs"; if (r.on) r.modo = m; semZoom("gCartEvol"); renderCartAcum(); }
  else if (t.closest?.("#cartRiscoEixo button")) { st.cartUI.eixo = t.closest("button").dataset.e; delete st.ord.cartRisco; semZoom("gCartRR"); renderCartRisco(); }
  else if (t.id === "cartJmAtualizar") {
    st.cartUI.jmMeses = Math.max(1, Math.min(240, Number($("#cartJmMeses").value) || 12));
    st.cartUI.jmIni = $("#cartJmIni").value || st.cartUI.jmIni; st.cartUI.jmFim = $("#cartJmFim").value || st.cartUI.jmFim;
    semZoom("gCartJM"); calcularCartJM(); renderCartJM();
  }
  else if (t.id === "cartJmBaixar") {
    const jm = st.cartRes?.jm; if (!jm) return;
    baixarCSVJM(jm.lista.map((x) => ({ nome: x.nome, cnpj: x.c ? cnpjFmt(x.c) : "", linhas: x.linhas })), jm.nomeB, jm.p.meses, "janela_movel_carteira");
  }
});


// ---------- "Calcular carteira": baixa as cotas dos fundos que ainda não foram carregados e recalcula
async function calcularCarteiraBotao() {
  await chartPronto;
  const faltam = [...new Set(st.cart.itens.filter((it) => it.tipo === "f" && !fundoCart(it.v) && st.porCnpj.has(it.v)).map((it) => it.v))];
  if (faltam.length) {
    abrirCarga(faltam); $("#cargaTit").textContent = `Carteira: carregando ${faltam.length} fundo${pl(faltam.length)}`;
    try {
      const novos = await carregarFundosCancelavel(faltam, (feitos, total, ev) => atualizarCarga(feitos, total, ev));
      st.cartFundos = new Map([...(st.cartFundos || new Map()), ...novos]);
      faseCarga("calculando a carteira…", 96); await pausa();
    } catch (e) { if (e.message !== INTERROMPIDO) console.error(e); fecharCarga(e.message); return; }
  }
  semZoom("gCartEvol", "gCartDD", "gCartRR", "gCartJM");
  renderCarteira();
  if (faltam.length) { fecharCarga(); atualizarEspaco(); }
}
document.addEventListener("click", (e) => { if (e.target.closest?.("#cartCalcular")) calcularCarteiraBotao(); });

// "Lista de fundos…" na carteira: a seleção da lista vira a lista de fundos da carteira (os índices ficam)
document.addEventListener("click", (e) => {
  if (e.target.id !== "cartLista") return;
  const atuais = st.cart.itens.filter((it) => it.tipo === "f").map((it) => it.v);
  abrirSeletor(atuais, (cnpjs) => {
    const quer = new Set(cnpjs), tem = new Set(atuais), vazia = !st.cart.itens.length;
    st.cart.itens = st.cart.itens.filter((it) => it.tipo !== "f" || quer.has(it.v));
    const novos = cnpjs.filter((c) => !tem.has(c));
    for (const c of novos) st.cart.itens.push({ tipo: "f", v: c, peso: 0 });
    if (vazia && st.cart.itens.length) st.cart.itens.forEach((it) => (it.peso = Math.round(10000 / st.cart.itens.length) / 100));
    salvarCart(); renderCarteira();
    const tirados = atuais.filter((c) => !quer.has(c)).length;
    $("#cartAviso").innerHTML = `<span class="ok">${novos.length} fundo${pl(novos.length)} adicionado${pl(novos.length)}${tirados ? `, ${tirados} retirado${pl(tirados)}` : ""}.</span>` +
      (novos.length && !vazia ? " Os novos entraram com peso 0: defina os pesos ou use “Pesos iguais”. Clique em Calcular carteira para baixar as cotas que faltarem." : novos.length ? " Clique em Calcular carteira para baixar as cotas que faltarem." : "");
  }, "Fundos da carteira");
});
// ============================== relatórios: PDF, PNG e Excel ==============================
// As bibliotecas só são baixadas na hora de gerar o arquivo (não pesam no uso normal do site).
const CDN = "https://cdn.jsdelivr.net/npm/";
const LIBS = {
  pdf: [CDN + "jspdf@2.5.2/dist/jspdf.umd.min.js", () => window.jspdf?.jsPDF],
  tabelaPdf: [CDN + "jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js", () => window.jspdf?.jsPDF?.API?.autoTable],
  imagem: [CDN + "html2canvas@1.4.1/dist/html2canvas.min.js", () => window.html2canvas],
  zip: [CDN + "jszip@3.10.1/dist/jszip.min.js", () => window.JSZip],
  excel: [CDN + "exceljs@4.4.0/dist/exceljs.min.js", () => window.ExcelJS],
};
const libsPromessas = {};
function carregarLib(k) {
  const [url, pronto] = LIBS[k];
  if (pronto()) return Promise.resolve();
  return (libsPromessas[k] ||= new Promise((ok, erro) => {
    const s = document.createElement("script"), limite = setTimeout(() => { delete libsPromessas[k]; erro(new Error("tempo esgotado ao baixar a biblioteca de " + k)); }, 45000);
    s.src = url; s.async = true;
    s.onload = () => { clearTimeout(limite); pronto() ? ok() : (delete libsPromessas[k], erro(new Error("a biblioteca de " + k + " não carregou"))); };
    s.onerror = () => { clearTimeout(limite); delete libsPromessas[k]; erro(new Error("não foi possível baixar a biblioteca de " + k + " (confira a internet)")); };
    document.head.appendChild(s);
  }));
}
const pausa = () => new Promise((r) => setTimeout(r, 15));

// ---------- o que pode entrar no relatório
const SECOES_REL = [
  { k: "fundos", g: "Fundos", nome: "Lista dos fundos analisados", ok: () => !!st.ctx },
  { k: "met", g: "Fundos", nome: "Métricas (todos os períodos calculados)", ok: () => !!st.ctx },
  { k: "acum", g: "Fundos", nome: "Rentabilidade acumulada", ok: () => !!st.ctx && !!st.graficos.gAcum },
  { k: "dd", g: "Fundos", nome: "Drawdown", ok: () => !!st.ctx && !!st.graficos.gDd },
  { k: "risco", g: "Fundos", nome: "Risco × retorno", ok: () => !!st.ctx?.riscoPts },
  { k: "corr", g: "Fundos", nome: "Correlação", ok: () => !!st.ctx?.dados._corr?.m },
  { k: "jm", g: "Fundos", nome: "Janela móvel", ok: () => !!st.res?.jm?.porFundo.length },
  { k: "cartResumo", g: "Carteira", nome: "Resumo (indicadores, pesos e contribuição)", ok: () => !!st.cartRes },
  { k: "cartMet", g: "Carteira", nome: "Métricas da carteira e dos ativos", ok: () => !!st.cartRes?.metricas },
  { k: "cartAcum", g: "Carteira", nome: "Rentabilidade acumulada", ok: () => !!st.cartRes && !!st.graficos.gCartEvol },
  { k: "cartDd", g: "Carteira", nome: "Drawdown", ok: () => !!st.cartRes && !!st.graficos.gCartDD },
  { k: "cartRisco", g: "Carteira", nome: "Risco × retorno", ok: () => !!st.cartUI.pts && !!st.cartRes },
  { k: "cartCorr", g: "Carteira", nome: "Correlação", ok: () => !!st.cartRes?.corr },
  { k: "cartJm", g: "Carteira", nome: "Janela móvel", ok: () => !!st.cartRes?.jm?.lista.length },
  { k: "rkTop", g: "Rankings", nome: "Top 10 de cada ranking", ok: () => !!st.rk?.lista.length },
  { k: "rkJM", g: "Rankings", nome: "Janela móvel do top 10", ok: () => !!st.rk?.lista.length },
  { k: "rkCorr", g: "Rankings", nome: "Correlação do top 10", ok: () => !!st.rk?.lista.length },
  { k: "rkPesos", g: "Rankings", nome: "Critérios e pesos", ok: () => !!st.rk?.lista.length },
  { k: "rkCompleto", g: "Rankings", nome: "Rankings completos com a pontuação de cada métrica (só no Excel)", ok: () => !!st.rk?.lista.length },
  { k: "rawCotas", g: "Dados", bruto: true, nome: "Cotas diárias dos fundos (cota, variação, CDI do dia, captação, resgate, PL, cotistas)", ok: () => !!st.ctx },
  { k: "rawIdx", g: "Dados", bruto: true, nome: "Índices diários (CDI, Selic, Ibovespa, IPCA, IGP-M, dólar, S&P 500)", ok: () => !!st.ctx },
  { k: "rawJm", g: "Dados", bruto: true, nome: "Janela móvel dos fundos: todas as janelas", ok: () => !!st.res?.jm?.porFundo.length },
  { k: "rawCart", g: "Dados", bruto: true, nome: "Carteira dia a dia: valor, peso e ganho de cada ativo", ok: () => !!st.cartRes },
  { k: "rawCartJm", g: "Dados", bruto: true, nome: "Janela móvel da carteira: todas as janelas", ok: () => !!st.cartRes?.jm?.lista.length },
];
const disponivel = (s) => s.ok() && (!s.bruto || rel.fmt === "xlsx");
const rel = { sel: new Set(pref("relSel", ["fundos", "met", "acum", "risco"])), fmt: pref("relFmt", "pdf"), pngUm: false, xlsImg: true, dest: new Set(), destIni: false };

function abrirRelatorio() {
  const grupos = [...new Set(SECOES_REL.map((s) => s.g))];
  const titulo = { Fundos: "Análise dos fundos · " + esc(rotPer(st.perAtivo || "")), Carteira: "Carteira", Rankings: "Rankings", Dados: "Dados usados nos cálculos · só no Excel" };
  $("#relSecoes").innerHTML = grupos.map((g) => `<div class="rel-grupo${g === "Dados" ? " rel-dados" : ""}"><div class="rel-g-cab"><b>${titulo[g]}</b>
      <span><button class="link" type="button" data-rel-g="${g}" data-marca="1">marcar tudo</button> · <button class="link" type="button" data-rel-g="${g}" data-marca="0">desmarcar</button></span></div>` +
    (g === "Dados" ? `<span class="nota">Uma linha por fundo (ou ativo) e por dia, "um embaixo do outro": bom para tabela dinâmica e filtros.</span>` : "") +
    SECOES_REL.filter((s) => s.g === g).map((s) => `<label class="tog" data-sec-rel="${s.k}"><input type="checkbox" data-rel="${s.k}"> ${esc(s.nome)} <small></small></label>`).join("") + `</div>`).join("");
  desenharFormatoRel();
  $("#relInterno").hidden = !st.xp; $("#relInterno").open = false;      // material interno: escondido até abrir
  // destaque do relatório: na 1ª vez, começa com os fundos destacados na tela
  if (!rel.destIni && st.res) {
    rel.destIni = true;
    if (st.destaque.trim()) for (const c of st.res.sel) if (casa(st.destaque, st.porCnpj.get(c)?.NOME, cnpjFmt(c), st.res.apelidos[c])) rel.dest.add(c);
  }
  const calculados = new Set([...(st.res?.sel || []), ...(st.rk ? [...st.rk.fundos.keys()] : [])]);
  for (const c of [...rel.dest]) if (!calculados.has(c)) rel.dest.delete(c);
  $("#relDestBusca").value = ""; $("#relDestSo").checked = false;
  renderDestRel();
  $("#relProg").textContent = ""; $("#relBaixar").disabled = false; $("#relBaixarInterno").disabled = false;
  $("#dlgRel").showModal();
}
function desenharFormatoRel() {
  $$("#relFmt button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.f === rel.fmt));
  $("#relOpPng").hidden = rel.fmt !== "png"; $("#relOpXls").hidden = rel.fmt !== "xlsx"; $("#relOpPdf").hidden = rel.fmt !== "pdf";
  for (const s of SECOES_REL) {               // marca e libera cada parte conforme o que foi calculado e o formato
    const lab = $(`[data-sec-rel="${s.k}"]`); if (!lab) continue;
    const ok = disponivel(s), inp = $("input", lab);
    inp.disabled = !ok; inp.checked = ok && rel.sel.has(s.k); lab.classList.toggle("indisp", !ok);
    $("small", lab).textContent = !s.ok() ? `(calcule ${s.g === "Carteira" || s.k.startsWith("rawCart") ? "a carteira" : s.g === "Rankings" ? "os rankings" : "os fundos"} antes)` : !ok ? "(só no Excel)" : "";
  }
  const escolhidas = SECOES_REL.filter((s) => disponivel(s) && rel.sel.has(s.k));
  const brutos = escolhidas.filter((s) => s.bruto);
  $("#relEstim").textContent = brutos.length ? `Dados usados nos cálculos: cerca de ${br(contarLinhasBrutas(brutos.map((s) => s.k)), 0)} linhas.` : "";
  const rotulo = `${({ pdf: "PDF", png: "PNG", xlsx: "Excel" })[rel.fmt]} (${escolhidas.length} parte${escolhidas.length === 1 ? "" : "s"})`;
  $("#relBaixar").innerHTML = ico("baixar") + esc(st.xp ? `Baixar material aberto, sem dados da XP: ${rotulo}` : `Baixar ${rotulo}`);
  $("#relBaixarInterno").innerHTML = ico("baixar") + esc(`Baixar material completo: ${rotulo}`);
  $("#relBaixar").disabled = $("#relBaixarInterno").disabled = !escolhidas.length;
}

// ---------- fundos destacados no relatório (clique na linha para marcar, como na lista de fundos)
function renderDestRel() {
  const q = $("#relDestBusca").value.trim().toUpperCase(), so = $("#relDestSo").checked;
  const base = [...new Set([...(st.res?.sel || []), ...(st.rk ? [...st.rk.fundos.keys()] : [])])].map((c) => st.porCnpj.get(c)).filter(Boolean)
    .filter((f) => (!so || rel.dest.has(f.CNPJ)) && (!q || f._busca.includes(q) || (q.replace(/\D/g, "").length >= 3 && f.CNPJ.includes(q.replace(/\D/g, "")))));
  const lista = ordenarFundos(base, "relDest");
  $("#relDestN").textContent = rel.dest.size;
  $("#relDestTab").innerHTML = lista.length ? `<table class="tb tab-fundos">${cabFundos("relDest", false)}<tbody>${lista.map((f) =>
    `<tr class="linha-f${rel.dest.has(f.CNPJ) ? " marcado" : ""}" data-dest="${f.CNPJ}" tabindex="0" title="${rel.dest.has(f.CNPJ) ? "Destacado · clique para tirar" : "Clique para destacar"}">` +
    colsFundo().map((c) => celFundo(f, c)).join("") + "</tr>").join("")}</tbody></table>` : `<p class="nota" style="padding:10px">Nenhum fundo ${so ? "destacado" : "encontrado"}.</p>`;
}
// nomes, apelidos e CNPJs dos fundos escolhidos (os gráficos e tabelas usam um ou outro)
function conjuntoDestaque(cnpjs) {
  const out = new Set();
  for (const c of cnpjs) { out.add(c); out.add(cnpjFmt(c)); const n = st.porCnpj.get(c)?.NOME; if (n) out.add(n); const a = st.res?.apelidos[c]; if (a) out.add(a);
    for (const R of st.rk?.lista || []) { const x = R.ordem.find((o) => o.id === c); if (x) { const nm = nomeRk(R, c); out.add(nm); out.add(`${x.pos}. ${nm}`); out.add(`${x.pos}. ${x.l.cad.NOME}`); } } }
  return out;
}
const linhaDestacada = (l) => !!st.destExtra && l.some((v) => typeof v === "string" && (st.destExtra.has(v) || st.destExtra.has(v.replace(/^\d+\.\s/, "").replace(/ \([^)]*\)$/, ""))));

// ---------- blocos de cada parte: títulos, imagens dos gráficos e tabelas completas (valores brutos + tipo)
// tabela: { nome, colunas: [{ nome, tipo }], linhas: [[...]], soExcel?, nota? }
const tipoCol = (t) => (t === "valor" ? "valor" : t);
// ---------- relatório com as mesmas colunas da tabela da tela: mesma ordem, sem as escondidas em "Colunas";
// símbolos (cadeado, selos de investidor e risco, isento, variação) viram texto com a cor do site
const PCT_PLANILHA_XP = new Set(["Taxa adm.", "Taxa perf.", "ROA"]);      // na planilha da XP 0,4 = 0,4%: no relatório vira percentual
const NOMES_REL = { _hubId: "Link Hub", "Captação": "Captação", Investidor: "Investidor", Risco: "Risco XP", pos: "Posição" };
function colunaRel(c) {
  const sim = { "Captação": "capt", Investidor: "inv", Risco: "risco", Isento: "simNao", var: "var" }[c.chave] || (c.cor && c.tipo !== "pct" ? "sinal" : undefined);
  const tipo = PCT_PLANILHA_XP.has(c.chave) ? "pct" : c.chave === "var" || c.chave === "_hubId" ? "txt" : c.escala && c.tipo === "valor" ? "num2" : c.tipo;
  return { nome: NOMES_REL[c.chave] || c.nome || c.nomeOculto || c.chave, tipo, sim, cor: !!c.cor, soExcel: c.chave === "_hubId" };
}
function valorRel(c, l) {
  switch (c.chave) {
    case "_hubId": return l._hubId ? URL_HUB(l._hubId) : "";
    case "Captação": return l["Captação"] ? l["Captação"] + (l._dinheiroNovo != null ? " · dinheiro novo" : "") : "";
    case "Isento": return l._naXP ? (l.Isento ? "Sim" : "Não") : "";
    case "var": return l.var == null ? "novo" : l.var > 0 ? `▲ ${l.var}` : l.var < 0 ? `▼ ${-l.var}` : "▬ 0";
    case "Fundo": return `${l.Fundo ?? ""}${l.curto ? " (*)" : ""}${l._parado ? ` (${String(l._parado.rot || "parado").toLowerCase()})` : ""}`;
  }
  if (PCT_PLANILHA_XP.has(c.chave)) return typeof l[c.chave] === "number" ? l[c.chave] / 100 : null;
  const v = valorCol(c, l);
  if (c.tipo === "txt") return c.html ? semTags(c.html(v, l)) : v == null ? "" : String(v);
  if (typeof v !== "number") return v ?? null;
  return c.escala && c.tipo === "valor" ? v * c.escala : v;
}
function tabelaDaTela(nome, tab, colunas, linhas) {
  const oc = new Set(st.colsOcultas[tab] || []), cols = colunas.filter((c) => COLS_SEMPRE.has(c.chave) || !oc.has(c.chave));
  const dados = linhas.filter((l) => l && !l._cab);
  return { nome, chaves: cols.map((c) => c.chave), colunas: cols.map(colunaRel), linhas: dados.map((l) => cols.map((c) => valorRel(c, l))), xpQ: dados,
    nomeCol: Math.max(0, cols.findIndex((c) => c.chave === "Fundo")) };
}
function imagemGrafico(id) {
  const g = st.graficos[id]; if (!g) return null;
  const c = g.canvas, out = document.createElement("canvas");
  out.width = c.width; out.height = c.height;
  const ctx = out.getContext("2d");
  ctx.fillStyle = getComputedStyle(document.body).getPropertyValue("--card").trim() || "#fff"; ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(c, 0, 0);
  return { url: out.toDataURL("image/png"), w: c.clientWidth || c.width, h: c.clientHeight || c.height };
}
// séries de um gráfico de linhas lado a lado: Data | série 1 | série 2 …
function tabelaDoGrafico(id, nome, tipo = "pct", rotuloX = "Data") {
  const g = st.graficos[id]; if (!g) return null;
  const dss = g.data.datasets.filter((d) => d.label !== "Zero"), xs = new Set();
  for (const d of dss) for (const p of d.data) xs.add(p.x);
  const ord = [...xs].sort((a, b) => a - b), pos = new Map(ord.map((x, i) => [x, i]));
  const linhas = ord.map((x) => [x, ...dss.map(() => null)]);
  dss.forEach((d, j) => { for (const p of d.data) linhas[pos.get(p.x)][j + 1] = p.y; });
  return { nome, soExcel: true, colunas: [{ nome: rotuloX, tipo: "data" }, ...dss.map((d) => ({ nome: d.label, tipo }))], linhas,
    nota: "Valores de cada dia, como no gráfico (respeita o controle de datas e o modo relativo, se ligados)." };
}
function tabelaFinal(id, nome, extra) {      // valor no último dia de cada série (a legenda do gráfico, completa)
  const g = st.graficos[id]; if (!g) return null;
  // mesmas colunas da legenda da tela: posição pelo valor final, fundo, final (e máxima queda no drawdown)
  const linhas = g.data.datasets.filter((d) => d.label !== "Zero").map((d) => [d.label, d.data.length ? d.data[d.data.length - 1].y : null, ...(extra ? [extra(d)] : [])])
    .sort((a, b) => (b[1] ?? -Infinity) - (a[1] ?? -Infinity)).map((l, i) => [i + 1, ...l]);
  return { nome, nomeCol: 1, colunas: [{ nome: "#", tipo: "int" }, { nome: "Fundo", tipo: "txt" }, { nome: "Final", tipo: "pct" }, ...(extra ? [{ nome: "Máx. queda", tipo: "pct" }] : [])], linhas };
}
const minimoSerie = (d) => d.data.reduce((m, p) => Math.min(m, p.y), 0);
function tabelaMatriz(nome, itens, m) {
  const n = itens.length, nomes = itens.map((it, i) => `${i + 1}. ${it.nome}`);
  return { nome, soExcel: n > 14, colunas: [{ nome: "Correlação", tipo: "txt" }, ...nomes.map((x) => ({ nome: x, tipo: "num2" }))],
    linhas: itens.map((_, i) => [nomes[i], ...itens.map((__, j) => (i === j ? 1 : Number.isNaN(m[i * n + j]) ? null : m[i * n + j]))]) };
}
// matriz inteira desenhada numa imagem (com nomes até 40 séries; acima disso, só as cores)
function imagemMatriz(itens, m) {
  const n = itens.length, r = (i, j) => (i === j ? 1 : Number.isNaN(m[i * n + j]) ? null : m[i * n + j]);
  const fundo = getComputedStyle(document.body).getPropertyValue("--card").trim() || "#fff", txt = corTexto();
  const cv = document.createElement("canvas"), g = cv.getContext("2d"), esc2 = 2;
  if (n > 40) {
    const lado = Math.max(2, Math.min(10, Math.floor(1200 / n))), tam = lado * n;
    cv.width = cv.height = tam * esc2; g.scale(esc2, esc2); g.fillStyle = fundo; g.fillRect(0, 0, tam, tam);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const v = r(i, j); g.fillStyle = i === j ? OURO : corPar(v)[0]; g.fillRect(j * lado, i * lado, lado, lado); }
    return { url: cv.toDataURL("image/png"), w: tam, h: tam };
  }
  const L = 250, C = 46, H = 24, P = 160, W = L + n * C, A = n * H + P;
  cv.width = W * esc2; cv.height = A * esc2; g.scale(esc2, esc2); g.fillStyle = fundo; g.fillRect(0, 0, W, A);
  g.font = "600 11px Manrope, sans-serif"; g.textBaseline = "middle";
  for (let i = 0; i < n; i++) {
    g.textAlign = "left"; g.fillStyle = txt; g.fillText(textoCabe(g, `${i + 1}. ${itens[i].nome}`, L - 12), 6, i * H + H / 2);
    for (let j = 0; j < n; j++) {
      const v = r(i, j), [bg, fg] = i === j ? [OURO, "#141a4a"] : corPar(v);
      g.fillStyle = bg; g.fillRect(L + j * C + 1, i * H + 1, C - 2, H - 2);
      g.fillStyle = fg; g.textAlign = "center"; g.fillText(v == null ? "n/a" : i === j ? "1" : br(v, 2), L + j * C + C / 2, i * H + H / 2);
    }
  }
  g.textAlign = "right"; g.fillStyle = txt;
  for (let j = 0; j < n; j++) { g.save(); g.translate(L + j * C + C / 2, n * H + 8); g.rotate(-Math.PI / 2); g.fillText(textoCabe(g, `${j + 1}. ${itens[j].nome}`, P - 14), 0, 0); g.restore(); }
  return { url: cv.toDataURL("image/png"), w: W, h: A };
}
function tabelaResumoJM(nome, lista, nomeB) {        // lista: [{ nome, cnpj, resumo }]
  const B = nomeB || "Benchmark", faixa = (rot, comData) => [...(comData ? [{ nome: `${rot}: data de início`, tipo: "data" }] : []),
    { nome: `${rot}: rentabilidade`, tipo: "pct" }, { nome: `${rot}: fundo a.a.`, tipo: "pct" }, { nome: `${rot}: ${B} a.a.`, tipo: "pct" }, { nome: `${rot}: diferença`, tipo: "pct" }];
  const val = (f, comData) => [...(comData ? [f.data] : []), f.ret, f.retAA, f.benchAA, f.dif];
  return { nome, colunas: [{ nome: "Fundo", tipo: "txt" }, { nome: "CNPJ", tipo: "txt" }, { nome: "Primeira aplicação", tipo: "data" }, { nome: "Última aplicação", tipo: "data" },
      ...faixa("Mínimo", true), ...faixa("Mediana", false), ...faixa("Máximo", true),
      { nome: "Janelas", tipo: "int" }, { nome: `Abaixo do ${B}`, tipo: "int" }, { nome: `Acima do ${B}`, tipo: "int" }, { nome: "Negativas", tipo: "int" }, { nome: "Positivas", tipo: "int" },
      { nome: `% acima do ${B}`, tipo: "pct" }, { nome: "% positivas", tipo: "pct" }],
    linhas: lista.map(({ nome: n, cnpj, resumo: r }) => [n, cnpj || "", r.primeira, r.ultima, ...val(r.min, true), ...val(r.med, false), ...val(r.max, true),
      r.total, r.abaixo, r.acima, r.negativas, r.positivas, r.pAcima, r.pPositivas]) };
}
const tabelaMetricasRel = (nome, linhas, colunas) => ({ nome, colunas: colunas.map((c) => ({ nome: c.nome, tipo: tipoCol(c.tipo) })),
  linhas: linhas.map((l) => colunas.map((c) => (c.chave === "Fundo" ? (l._parado ? `${l.Fundo} (${l._parado.rot.toLowerCase()})` : l.Fundo) : l[c.chave]))) });

// ---------- dados usados nos cálculos ("um embaixo do outro")
// períodos que vão para o relatório: os marcados na lateral e o aberto na tela (todos são calculados, mas o relatório não cresce à toa)
const periodosRel = () => Object.keys(st.res.periodos).filter((p) => st.periodos.has(p) || p === st.perAtivo);
function faixasFundos() {                      // período de cada fundo: da menor data inicial à maior data final entre os períodos do relatório
  const fx = new Map();
  for (const p of periodosRel().map((k) => st.res.periodos[k])) for (const l of p.linhas) {
    const a = fx.get(l._c); fx.set(l._c, a ? [Math.min(a[0], l["Data Inicial"]), Math.max(a[1], l["Data Final"])] : [l["Data Inicial"], l["Data Final"]]);
  }
  return fx;
}
function faixaIndices() {
  let a = Infinity, b = -Infinity;
  for (const [x, y] of faixasFundos().values()) { a = Math.min(a, x); b = Math.max(b, y); }
  if (st.cartRes) { a = Math.min(a, st.cartRes.d0); b = Math.max(b, st.cartRes.dN); }
  return [a, b];
}
function contarLinhasBrutas(ks) {
  let n = 0;
  for (const k of ks) {
    if (k === "rawCotas") for (const [c, [a, b]] of faixasFundos()) { const f = st.res.fundos.get(c); if (f) n += upperBound(f.d, b) - lowerBound(f.d, a); }
    else if (k === "rawIdx") { const [a, b] = faixaIndices(); for (const x of st.idx.disponiveis) { const nv = st.idx.niveis[x]; n += upperBound(nv.d, b) - lowerBound(nv.d, a); } }
    else if (k === "rawJm") n += st.res.jm.porFundo.reduce((s, x) => s + x.linhas.length, 0);
    else if (k === "rawCart") n += st.cartRes.sim.dias.length * (st.cartRes.validos.length + 1);
    else if (k === "rawCartJm") n += st.cartRes.jm.lista.reduce((s, x) => s + x.linhas.length, 0);
  }
  return n;
}
const linhasJanelas = (lista) => lista.flatMap(({ nome, cnpj, linhas }) => linhas.map((l) => [nome, cnpj || "", l.ini, l.fim, l.du, l.linhas, l.ret, l.retAA, l.benchAA, l.dif]));
const colsJanelas = (B) => [{ nome: "Fundo", tipo: "txt" }, { nome: "CNPJ", tipo: "txt" }, { nome: "Data inicial", tipo: "data" }, { nome: "Data final", tipo: "data" },
  { nome: "Dias úteis (ANBIMA)", tipo: "int" }, { nome: "Dias com cota na CVM", tipo: "int" }, { nome: "Rentabilidade no período", tipo: "pct6" },
  { nome: "Fundo anualizado", tipo: "pct6" }, { nome: `${B || "Benchmark"} anualizado`, tipo: "pct6" }, { nome: `Diferença para o ${B || "benchmark"}`, tipo: "pct6" }];
function blocosBrutos(k) {
  const B = [], bruto = (t) => B.push({ tipo: "tabela", soExcel: true, bruto: true, ...t });
  if (k === "rawCotas") {
    const linhas = [];
    for (const [c, [a, b]] of faixasFundos()) {
      const f = st.res.fundos.get(c); if (!f) continue;
      const nome = st.porCnpj.get(c)?.NOME || c, cn = cnpjFmt(c);
      for (let i = lowerBound(f.d, a), fim = upperBound(f.d, b); i < fim; i++)
        linhas.push([nome, cn, f.d[i], f.q[i], i ? f.qa[i] : null, i ? f.vari[i] : null, Number.isNaN(f.cdi[i]) ? null : f.cdi[i] / 100,
          f.capt[i], f.resg[i], Number.isNaN(f.pl[i]) ? null : f.pl[i], Number.isNaN(f.cot[i]) ? null : f.cot[i]]);
    }
    bruto({ nome: "Dados - cotas diárias", nota: "CDI do dia = taxa do dia útil anterior (% a.a.), como no cálculo das métricas. Inclui todos os períodos calculados.",
      colunas: [{ nome: "Fundo", tipo: "txt" }, { nome: "CNPJ", tipo: "txt" }, { nome: "Data", tipo: "data" }, { nome: "Cota", tipo: "cota" }, { nome: "Cota anterior", tipo: "cota" },
        { nome: "Variação do dia", tipo: "pct6" }, { nome: "CDI do dia (a.a.)", tipo: "pct6" }, { nome: "Captação", tipo: "valor" }, { nome: "Resgate", tipo: "valor" },
        { nome: "Patrimônio líquido", tipo: "valor" }, { nome: "Cotistas", tipo: "int" }], linhas });
    return { titulo: "Dados · cotas diárias dos fundos", blocos: B };
  }
  if (k === "rawIdx") {
    const [a, b] = faixaIndices(), linhas = [];
    for (const x of st.idx.disponiveis) {
      const nv = st.idx.niveis[x], tipo = INDICES[x].tipo;
      for (let i = lowerBound(nv.d, a), fim = upperBound(nv.d, b); i < fim; i++) {
        const v = i ? nv.L[i] / nv.L[i - 1] - 1 : null;
        linhas.push([nomeIndice(x), nv.d[i], nv.L[i], v, tipo === "taxa" && v != null ? (1 + v) ** 252 - 1 : null]);
      }
    }
    bruto({ nome: "Dados - índices diários", nota: "Nível = preço (Ibovespa, dólar, S&P) ou índice acumulado (CDI, Selic, IPCA e IGP-M, com a inflação do mês distribuída pelos dias úteis).",
      colunas: [{ nome: "Índice", tipo: "txt" }, { nome: "Data", tipo: "data" }, { nome: "Nível", tipo: "cota" }, { nome: "Variação do dia", tipo: "pct6" }, { nome: "Taxa ao ano (CDI e Selic)", tipo: "pct6" }], linhas });
    return { titulo: "Dados · índices diários", blocos: B };
  }
  if (k === "rawJm") {
    const jm = st.res.jm;
    bruto({ nome: "Dados - janelas dos fundos", colunas: colsJanelas(jm.nomeB),
      linhas: linhasJanelas(jm.porFundo.map(({ c, linhas }) => ({ nome: st.porCnpj.get(c)?.NOME || c, cnpj: cnpjFmt(c), linhas }))) });
    return { titulo: `Dados · janela móvel dos fundos (${jm.p.meses} meses)`, blocos: B };
  }
  if (k === "rawCart") {
    const R = st.cartRes, c = st.cart;
    const det = simularCarteira(R.ativos, R.pesos, { ini: diaDe(new Date(c.ini)), fim: diaDe(new Date(c.fim)), rebal: R.rebal, detalhe: true, entrada: R.entrada });
    const v0 = Number(c.valor) || 0, linhas = [];
    for (let t = 0; t < det.dias.length; t++) {
      R.validos.forEach((it, k2) => linhas.push([det.dias[t], R.nomes[k2], det.porAtivo[k2][t], det.posDia[k2][t] * v0, det.posDia[k2][t] / det.valor[t], det.ganhoDia[k2][t] * v0]));
      linhas.push([det.dias[t], nomeCart(), det.valor[t], det.valor[t] * v0, 1, t ? (det.valor[t] - det.valor[t - 1]) * v0 : 0]);
    }
    bruto({ nome: "Dados - carteira diária", nota: `Valores em R$ para R$ ${br(v0, 0)} aplicados. Peso no fim do dia, antes do rebalanceamento.`,
      colunas: [{ nome: "Data", tipo: "data" }, { nome: "Ativo", tipo: "txt" }, { nome: "Nível do ativo (base 1)", tipo: "cota" }, { nome: "Valor na carteira (R$)", tipo: "valor" },
        { nome: "Peso no dia", tipo: "pct6" }, { nome: "Ganho do dia (R$)", tipo: "valor" }], linhas });
    return { titulo: "Dados · carteira dia a dia", blocos: B };
  }
  if (k === "rawCartJm") {
    const jm = st.cartRes.jm;
    bruto({ nome: "Dados - janelas da carteira", colunas: colsJanelas(jm.nomeB), linhas: linhasJanelas(jm.lista.map((x) => ({ nome: x.nome, cnpj: x.c ? cnpjFmt(x.c) : "", linhas: x.linhas }))) });
    return { titulo: `Dados · janela móvel da carteira (${jm.p.meses} meses)`, blocos: B };
  }
  return null;
}

function blocosRel(k) {
  if (k.startsWith("raw")) return blocosBrutos(k);
  if (k.startsWith("rk")) return blocosRanking(k);
  const res = st.res, R = st.cartRes, apel = res?.apelidos || {};
  const per = st.perAtivo, B = [];
  const img = (id, titulo) => { const i = imagemGrafico(id); if (i) B.push({ tipo: "img", titulo, ...i }); };
  switch (k) {
    case "fundos": {
      const fim = res.fimPer ?? res.fimComum;
      B.push({ tipo: "tabela", nome: "Fundos analisados", colunas: [{ nome: "Fundo", tipo: "txt" }, { nome: "CNPJ", tipo: "txt" }, { nome: "Classificação CVM", tipo: "txt" },
          { nome: "Classificação ANBIMA", tipo: "txt" }, { nome: "Gestor", tipo: "txt" }, { nome: "1ª cota", tipo: "data" }, { nome: "Última cota", tipo: "data" }, { nome: "Situação", tipo: "txt" }],
        linhas: res.sel.map((c) => { const f = res.fundos.get(c), cad = st.porCnpj.get(c) || {}, pa = f ? situacaoParado(f, cad, fim) : null;
          return [cad.NOME || c, cnpjFmt(c), cad.CLASSIFICACAO_CVM || "", cad.CLASSIFICACAO_ANBIMA || "", cad.GESTOR || "", f ? f.d[0] : null, f ? f.d[f.d.length - 1] : null,
            !f ? "sem cotas na base" : pa ? pa.txt : "ativo"]; }) });
      B[B.length - 1] = { ...B[B.length - 1], ...anexarXPRel(B[B.length - 1], (k) => res.sel[k]) };
      return { titulo: "Fundos analisados", blocos: B };
    }
    case "met": {
      const cols = COLUNAS.map(([, n, t]) => ({ chave: n, nome: n, tipo: t }));
      for (const p of periodosRel()) { const L = res.periodos[p].linhas;
        const { chaves: _k, ...t } = tabelaDaTela(`Métricas ${p}`, "met", colunasResumoMetricas(), linhasTelaMetricas(res.periodos[p]));
        B.push({ tipo: "tabela", ...t },
          { tipo: "tabela", soExcel: true, aba: `Métricas ${p} - todas`, ...anexarXPRel(tabelaMetricasRel(`Métricas ${p} - todas as métricas`, L, cols), (k) => L[k]._c) }); }
      return { titulo: "Métricas", blocos: B, nota: "Uma tabela por período marcado na lateral (e o aberto na tela), com as colunas da tabela da tela. No Excel, uma aba a mais com todas as métricas." };
    }
    case "acum": img("gAcum", "Rentabilidade acumulada"); B.push({ tipo: "tabela", ...tabelaFinal("gAcum", "Rentab. acumulada - final") }, { tipo: "tabela", ...tabelaDoGrafico("gAcum", "Rentab. acumulada - diária") });
      return { titulo: `Rentabilidade acumulada · ${per}${st.rel.on ? ` · relativa a ${st.rel.alvo} (${st.rel.modo === "dif" ? "diferença" : "% do alvo"})` : ""}`, blocos: B };
    case "dd": img("gDd", "Drawdown"); B.push({ tipo: "tabela", ...tabelaFinal("gDd", "Drawdown - final", minimoSerie) }, { tipo: "tabela", ...tabelaDoGrafico("gDd", "Drawdown - diário") });
      return { titulo: `Drawdown · ${per}`, blocos: B };
    case "risco": img("gRisco", "Risco × retorno");
      B.push({ tipo: "tabela", nome: "Risco x retorno", colunas: [{ nome: "Fundo / índice", tipo: "txt" }, { nome: "Retorno a.a.", tipo: "pct" }, { nome: "Volatilidade a.a.", tipo: "pct" }, { nome: "Sharpe", tipo: "num2" }],
        linhas: st.ctx.riscoPts.map((p) => [p.nome, p.ret, p.vol, p.sharpe]) });
      return { titulo: `Risco × retorno · ${per}`, blocos: B };
    case "corr": { const { itens, m } = st.ctx.dados._corr; B.push({ tipo: "img", titulo: "Correlação", ...imagemMatriz(itens, m) }, { tipo: "tabela", ...tabelaMatriz("Correlação", itens, m) });
      return { titulo: `Correlação dos retornos diários · ${per}`, blocos: B }; }
    case "jm": { const jm = res.jm; img("gJM", "Janela móvel");
      B.push({ tipo: "tabela", ...tabelaResumoJM("Janela móvel - resumo", jm.porFundo.map(({ c, resumo }) => ({ nome: st.porCnpj.get(c)?.NOME || c, cnpj: cnpjFmt(c), resumo })), jm.nomeB) },
        { tipo: "tabela", ...tabelaDoGrafico("gJM", "Janela móvel - gráfico", "pct", "Data de aplicação") });
      return { titulo: `Janela móvel · ${jm.p.meses} meses · benchmark ${jm.nomeB || "nenhum"}`, blocos: B }; }
    case "cartResumo": {
      const e = R.eT, v0 = Number(st.cart.valor) || 0;
      B.push({ tipo: "tabela", nome: "Carteira - indicadores", colunas: [{ nome: "Indicador", tipo: "txt" }, { nome: "Valor", tipo: "txt" }], linhas: [
        ["Período", `${fmtData(R.d0)} a ${fmtData(R.dN)}`], ["Rebalanceamento", R.rebal ? REBAL[R.rebal] : "nunca (comprar e manter)"], ["Referência", st.cart.ref.rot],
        ["Retorno no período", brPct(e.total)], ["Retorno ao ano", brPct(e.anual)], [`R$ ${br(v0, 0)} viram`, "R$ " + br(v0 * (1 + e.total), 2)],
        ["Volatilidade ao ano", brPct(e.vol)], ["Índice de Sharpe", e.sharpe == null ? "–" : br(e.sharpe, 2)], ["Máxima queda", brPct(e.mdd)],
        ["Meses positivos", e.mesesPos == null ? "–" : `${br(e.mesesPos * 100, 0)}% de ${e.nMeses}`], ["Melhor mês", brPct(e.melhorMes)], ["Pior mês", brPct(e.piorMes)]] });
      const lin = R.validos.map((it, k2) => [R.nomes[k2], R.pesos[k2], R.eA[k2].total, R.eA[k2].anual, R.eA[k2].vol, R.eA[k2].sharpe, R.eA[k2].mdd, R.sim.contrib[k2]]);
      lin.push([nomeCart(), 1, e.total, e.anual, e.vol, e.sharpe, e.mdd, R.sim.contrib.reduce((a, b) => a + b, 0)]);
      if (R.eRef) lin.push([`Referência: ${st.cart.ref.rot}`, null, R.eRef.total, R.eRef.anual, R.eRef.vol, R.eRef.sharpe, R.eRef.mdd, null]);
      if (R.eBH) lin.push(["Mesma carteira sem rebalancear", 1, R.eBH.total, R.eBH.anual, R.eBH.vol, R.eBH.sharpe, R.eBH.mdd, null]);
      B.push({ tipo: "tabela", nome: "Carteira - ativos", colunas: [{ nome: "Ativo", tipo: "txt" }, { nome: "Peso", tipo: "pct" }, { nome: "Retorno", tipo: "pct" }, { nome: "Ao ano", tipo: "pct" },
        { nome: "Volatilidade", tipo: "pct" }, { nome: "Sharpe", tipo: "num2" }, { nome: "Máx. queda", tipo: "pct" }, { nome: "Contribuição", tipo: "pct" }], linhas: lin });
      return { titulo: "Carteira · resumo", blocos: B };
    }
    case "cartMet": { const { chaves: _k, ...t } = tabelaDaTela("Carteira - métricas", "cartMet", R.metricas.colunasTela, R.metricas.linhas);
      B.push({ tipo: "tabela", ...t }, { tipo: "tabela", soExcel: true, aba: "Carteira - todas as métricas",
        ...anexarXPRel(tabelaMetricasRel("Carteira - todas as métricas", R.metricas.linhas.map((l) => ({ ...l, Fundo: String(st.xp ? l.Fundo : l._nomeCVM || l.Fundo) })), R.metricas.colunas), (k) => R.metricas.linhas[k]._c || null) }); }
      return { titulo: "Carteira · métricas", blocos: B };
    case "cartAcum": img("gCartEvol", "Carteira - rentabilidade"); B.push({ tipo: "tabela", ...tabelaFinal("gCartEvol", "Carteira - rentab. final") }, { tipo: "tabela", ...tabelaDoGrafico("gCartEvol", "Carteira - rentab. diária") });
      return { titulo: `Carteira · rentabilidade acumulada${st.cartUI.rel.on ? ` · relativa a ${st.cartUI.rel.alvo}` : ""}`, blocos: B };
    case "cartDd": img("gCartDD", "Carteira - drawdown"); B.push({ tipo: "tabela", ...tabelaFinal("gCartDD", "Carteira - drawdown final", minimoSerie) }, { tipo: "tabela", ...tabelaDoGrafico("gCartDD", "Carteira - drawdown diário") });
      return { titulo: "Carteira · drawdown", blocos: B };
    case "cartRisco": img("gCartRR", "Carteira - risco x retorno");
      B.push({ tipo: "tabela", nome: "Carteira - risco x retorno", colunas: [{ nome: "Ativo", tipo: "txt" }, { nome: "Retorno a.a.", tipo: "pct" }, { nome: "Volatilidade a.a.", tipo: "pct" }, { nome: "Sharpe", tipo: "num2" }],
        linhas: st.cartUI.pts.map((p) => [p.nome, p.anual, p.vol, p.sharpe]) });
      return { titulo: "Carteira · risco × retorno", blocos: B };
    case "cartCorr": B.push({ tipo: "img", titulo: "Carteira - correlação", ...imagemMatriz(R.corr.itens, R.corr.m) }, { tipo: "tabela", ...tabelaMatriz("Carteira - correlação", R.corr.itens, R.corr.m) });
      return { titulo: "Carteira · correlação", blocos: B };
    case "cartJm": { const jm = R.jm; img("gCartJM", "Carteira - janela móvel");
      B.push({ tipo: "tabela", ...tabelaResumoJM("Carteira - janela móvel", jm.lista.map((x) => ({ nome: x.nome, cnpj: x.c ? cnpjFmt(x.c) : "", resumo: x.resumo })), jm.nomeB) },
        { tipo: "tabela", ...tabelaDoGrafico("gCartJM", "Carteira - janela gráfico", "pct", "Data de aplicação") });
      return { titulo: `Carteira · janela móvel · ${jm.p.meses} meses · benchmark ${jm.nomeB || "nenhum"}`, blocos: B }; }
  }
  return null;
}

// ---------- formatação de texto (PDF e PNG)
const dataJs = (dia) => new Date(dia * 86400000);

// a fonte padrão do PDF só tem os caracteres latinos básicos
// símbolos da tela nos relatórios: a coluna diz o tipo (sim) e a célula ganha a mesma cor do site; selo = fundo colorido
function estiloCel(b, r, j) {
  const c = b.colunas[j], v = b.linhas[r]?.[j]; if (!c?.sim || v == null || v === "") return null;
  switch (c.sim) {
    // cor na letra (o amarelo da tela fica mais escuro para dar leitura no fundo branco)
    case "inv": return { IG: { cor: "#087040" }, IQ: { cor: "#b8860b" }, IP: { cor: "#b35000" } }[v] || null;
    case "capt": return /^Aberto/.test(v) ? { cor: "#087040" } : /^Fechado/.test(v) ? { cor: "#c4222a" } : null;
    case "sinal": return typeof v !== "number" ? null : v > 0 ? { cor: "#087040", leve: true } : v < 0 ? { cor: "#b81f25", leve: true } : null;
    case "simNao": return /^Sim/.test(v) ? { cor: "#087040" } : null;
    case "var": return /^▲/.test(v) ? { cor: "#087040" } : /^▼/.test(v) ? { cor: "#b81f25" } : v === "novo" ? { cor: "#0b6a9a" } : { cor: "#6b7280" };
    case "risco": { const f = faixaRisco(b.xpQ?.[r]?._riscoDesc);
      return f === "rb" ? { cor: "#087040" } : f === "rm" ? { cor: "#b8860b" } : f === "ra" ? { cor: "#c4222a" } : null; }
  }
  return null;
}
const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const pdfTxt = (s) => String(s ?? "").replace(/−/g, "-").replace(/▬/g, "=").replace(/[–—]/g, "-").replace(/★/g, "*").replace(/⊘/g, "(!)").replace(/▲/g, "+").replace(/▼/g, "-")
  .replace(/…/g, "...").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/≈/g, "~").replace(/[^\x00-\xFF]/g, "");
const cabecalhoRel = () => {
  const m = st.meta, n = st.res?.sel.length || 0;
  return `Gerado em ${new Date().toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })} · dados da CVM até ${fmtData(diaDe(new Date(m.ultimo_dado)))} · ${n} fundo${pl(n)}`;
};

// ---------- PDF (A4 deitado; tabelas largas continuam na página seguinte, repetindo a 1ª coluna)
async function gerarPDF(partes, prog) {
  prog("baixando a biblioteca de PDF…"); await carregarLib("pdf"); await carregarLib("tabelaPdf");
  const doc = new window.jspdf.jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 10;
  doc.setFont("helvetica", "bold"); doc.setFontSize(20); doc.setTextColor(43, 44, 120); doc.text("Análise de Fundos", M, 24);
  doc.setFont("helvetica", "normal"); doc.setFontSize(11); doc.setTextColor(80); doc.text(pdfTxt(cabecalhoRel()), M, 32);
  doc.setDrawColor(201, 162, 58); doc.setLineWidth(0.8); doc.line(M, 36, W - M, 36);
  doc.setFontSize(10); doc.text(pdfTxt("Conteúdo: " + partes.map((p) => p.titulo).join(" · ")), M, 44, { maxWidth: W - 2 * M });
  doc.setFontSize(8); doc.setTextColor(120); doc.text("Conteúdo informativo, não é recomendação de investimento. Rentabilidade passada não garante rentabilidade futura.", M, H - 8);
  for (let i = 0; i < partes.length; i++) {
    const p = partes[i]; prog(`montando o PDF: ${p.titulo} (${i + 1} de ${partes.length})…`); await pausa();
    doc.addPage(); let y = 16; const meia = { col: 0, alt: 0 };
    doc.setFont("helvetica", "bold"); doc.setFontSize(14); doc.setTextColor(43, 44, 120); doc.text(pdfTxt(p.titulo), M, y); y += 3;
    doc.setDrawColor(201, 162, 58); doc.line(M, y, W - M, y); y += 5;
    if (p.nota) { doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(90); doc.text(pdfTxt(p.nota), M, y); y += 5; }
    for (const b of p.blocos) {
      if (b.tipo === "img") {
        // a imagem nunca é encolhida para caber no fim da página: se não couber, vai para a página seguinte
        const tit = b.mostrarTitulo ? 6 : 0, larg = b.meia ? (W - 2 * M - 8) / 2 : W - 2 * M, maxH = (H - 30) * (b.meia ? 0.9 : 1);
        let w = larg, h = w * b.h / b.w;
        if (h > maxH) { h = maxH; w = h * b.w / b.h; }
        const x = b.meia && meia.col === 1 ? M + larg + 8 : M;
        if (!(b.meia && meia.col === 1)) {
          if (meia.col === 1) { y += meia.alt + 5; meia.col = 0; }
          if (y + h + tit > H - 10) { doc.addPage(); y = 14; }
        }
        if (tit) { doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(43, 44, 120); doc.text(pdfTxt(b.titulo), x, y + 3.5, { maxWidth: larg }); }
        doc.addImage(b.url, "PNG", x, y + tit, w, h, undefined, "FAST");
        if (b.meia && meia.col === 0) { meia.col = 1; meia.alt = h + tit; }
        else if (b.meia) { y += Math.max(meia.alt, h + tit) + 5; meia.col = 0; }
        else y += h + tit + 5;
      } else if (b.tipo === "tabela" && !b.soExcel) {
        if (meia.col === 1) { y += meia.alt + 5; meia.col = 0; }
        doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(43, 44, 120);
        if (y > H - 30) { doc.addPage(); y = 14; }
        // imagemAoLado: a tabela fica estreita à esquerda e a imagem (ex.: pizza dos pesos) à direita
        const lado = b.imagemAoLado, largTab = lado ? Object.values(b.pdfCompacto || {}).reduce((s2, x) => s2 + x, 0) : 0;
        if (lado && y + Math.max(62, b.linhas.length * 4.2 + 8) > H - 12) { doc.addPage(); y = 14; doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(43, 44, 120); }
        doc.text(pdfTxt(b.nome), M, y); y += 2;
        const yTab = y;
        b._dest = st.destExtra ? b.linhas.map(linhaDestacada) : null;
        doc.autoTable({ startY: y, margin: { left: M, right: M, top: 12, bottom: 12 }, theme: "grid",
          head: [b.colunas.map((c) => pdfTxt(cab3(c.nome, b.pdfCompacto ? 12 : 14)))], body: b.linhas.map((l) => l.map((v, j) => pdfTxt(fmtCel(v, b.colunas[j].tipo)))),
          // pdfCompacto: { coluna: largura em mm } -> a tabela inteira cabe na largura da página (letra menor, textos cortados com "...")
          styles: b.pdfCompacto ? { fontSize: 5.6, cellPadding: 0.8, overflow: "ellipsize", minCellWidth: 6, lineColor: [221, 226, 239], lineWidth: 0.1 }
            : b.colunas.length > 12 ? { fontSize: 5.8, cellPadding: 0.8, overflow: "linebreak", minCellWidth: 11, lineColor: [221, 226, 239], lineWidth: 0.1 }   // muitas colunas: menos espaço
            : { fontSize: 6.5, cellPadding: 1.2, overflow: "linebreak", minCellWidth: 15, lineColor: [221, 226, 239], lineWidth: 0.1 },
          headStyles: { fillColor: [43, 44, 120], textColor: 255, fontStyle: "bold", fontSize: b.pdfCompacto ? 5.6 : 6.5, overflow: "linebreak" },
          alternateRowStyles: { fillColor: [246, 248, 253] },
          columnStyles: b.pdfCompacto ? Object.fromEntries(Object.entries(b.pdfCompacto).map(([i, w]) => [i, { cellWidth: w }])) : { [b.nomeCol ?? 0]: { cellWidth: 44, fontStyle: "bold" } },
          horizontalPageBreak: !b.pdfCompacto, horizontalPageBreakRepeat: 0,
          ...(lado ? { tableWidth: largTab, margin: { left: M, right: W - M - largTab, top: 12, bottom: 12 } } : {}),
          didParseCell: (d) => { if (d.section === "body" && d.column.index > 0 && b.colunas[d.column.index]?.tipo !== "txt") d.cell.styles.halign = "right";
            const cl = d.section === "body" && b.corLinha?.[d.row.index];
            if (cl) { d.cell.styles.fillColor = [parseInt(cl.slice(1, 3), 16), parseInt(cl.slice(3, 5), 16), parseInt(cl.slice(5, 7), 16)]; d.cell.styles.fontStyle = "bold"; }
            if (d.section === "body" && b._dest?.[d.row.index]) { d.cell.styles.fillColor = [255, 236, 179]; d.cell.styles.fontStyle = "bold"; }
            const v = b.linhas[d.row.index]?.[d.column.index];
            if (d.section === "body" && b.colunas[d.column.index]?.tipo === "pct" && b.colunas[d.column.index]?.cor !== false && typeof v === "number") d.cell.styles.textColor = v > 0 ? [12, 138, 78] : v < 0 ? [208, 38, 44] : [40, 40, 40];
            const es = d.section === "body" && estiloCel(b, d.row.index, d.column.index);
            if (es) { if (!es.leve) d.cell.styles.fontStyle = "bold"; if (es.cor) d.cell.styles.textColor = hexRgb(es.cor); if (es.fundo) { d.cell.styles.fillColor = hexRgb(es.fundo); d.cell.styles.halign = "center"; } } } });
        y = doc.lastAutoTable.finalY + 6;
        if (lado) {
          const lw = Math.min(W - 2 * M - largTab - 10, 75), lh = Math.min(lw * lado.h / lado.w, 58), lw2 = lh * lado.w / lado.h;
          doc.addImage(lado.url, "PNG", M + largTab + 10 + (lw - lw2) / 2, yTab, lw2, lh, undefined, "FAST");
          y = Math.max(y, yTab + lh + 6);
        }
      }
    }
    if (meia.col === 1) { y += meia.alt + 5; meia.col = 0; }
    if (p.blocos.some((b) => b.soExcel)) { doc.setFont("helvetica", "italic"); doc.setFontSize(8); doc.setTextColor(110);
      if (y > H - 14) { doc.addPage(); y = 14; } doc.text("As séries diárias e as tabelas muito largas desta parte saem completas no Excel.", M, y); }
  }
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(130); doc.text(`Página ${i} de ${n}`, W - M, H - 5, { align: "right" }); }
  prog("salvando…");
  return doc.output("blob");
}

// ---------- PNG (cada parte vira uma imagem; várias vão num .zip)
const LIMITE_LINHAS_PNG = 80;
// título de coluna com no máximo 3 linhas: corta no fim de uma palavra e põe "…" (cpl = letras por linha na largura da coluna)
function cab3(nome, cpl = 17) {
  const t = String(nome ?? "").replace(/\s+/g, " ").trim(), max = cpl * 3; if (t.length <= max) return t;
  const corte = t.slice(0, max - 1), sp = corte.lastIndexOf(" ");
  return (sp > max * 0.6 ? corte.slice(0, sp) : corte) + "…";
}
function htmlParte(p) {
  let h = `<section class="rel-parte"><h2>${esc(p.titulo)}</h2><p class="rel-sub">${esc(cabecalhoRel())}</p>` + (p.nota ? `<p class="rel-sub">${esc(p.nota)}</p>` : "");
  for (const b of p.blocos) {
    if (b.tipo === "img") h += (b.mostrarTitulo ? `<h3>${esc(b.titulo)}</h3>` : "") + `<img src="${b.url}" style="width:${Math.min(b.meia ? 640 : 1300, b.w)}px;height:auto" alt="">`;
    else if (b.tipo === "tabela" && !b.soExcel) {
      const lin = b.linhas.slice(0, LIMITE_LINHAS_PNG);
      h += `<h3>${esc(b.nome)}</h3><table><thead><tr>${b.colunas.map((c, j) => `<th class="${j === (b.nomeCol ?? 0) || c.tipo === "txt" ? "t" : ""}"><div class="rc rc-cab">${esc(cab3(c.nome, 15))}</div></th>`).join("")}</tr></thead><tbody>${lin.map((l, li) => `<tr${linhaDestacada(l) ? ' class="dest"' : ""}${b.corLinha?.[li] ? ` style="--fundo-linha:${b.corLinha[li]}" data-cor-linha="1"` : ""}>${l.map((v, j) => {
        const t = b.colunas[j].tipo, cor = t === "pct" && b.colunas[j].cor !== false && typeof v === "number" ? (v > 0 ? "color:#087040" : v < 0 ? "color:#b81f25" : "") : "";
        const es = estiloCel(b, li, j);
        if (es) { const txt = esc(cab3(fmtCel(v, t), 22));        // símbolo da tela: selo colorido (investidor, risco) ou texto colorido
          return `<td class="${t === "txt" ? "t" : ""}" style="${es.leve ? "" : "font-weight:800;"}${es.fundo ? "text-align:center" : `color:${es.cor}`}">${es.fundo
            ? `<span style="display:inline-block;min-width:22px;padding:1px 6px;border-radius:5px;background:${es.fundo};color:${es.cor}">${txt}</span>` : txt}</td>`; }
        // textos: caixa com largura máxima (o navegador ignora max-width direto na célula) e no máximo 3 linhas
        const nm = j === (b.nomeCol ?? 0);
        return t === "txt" ? `<td class="t"><div class="rc${nm ? " rc-nome" : ""}">${esc(cab3(fmtCel(v, t), nm ? 30 : 22))}</div></td>`
          : `<td style="${cor}">${esc(fmtCel(v, t))}</td>`; }).join("")}</tr>`).join("")}</tbody></table>` +
        (b.linhas.length > LIMITE_LINHAS_PNG ? `<p class="rel-sub">Mostrando ${LIMITE_LINHAS_PNG} de ${b.linhas.length} linhas; a tabela completa sai no Excel.</p>` : "");
    }
  }
  return h + "</section>";
}
async function gerarPNG(partes, prog, umaSo) {
  prog("baixando a biblioteca de imagem…"); await carregarLib("imagem"); if (!umaSo && partes.length > 1) await carregarLib("zip");
  const area = document.createElement("div"); area.className = "rel-render";
  area.innerHTML = partes.map(htmlParte).join("");
  document.body.appendChild(area);
  // tabela mais larga que a página: espaçamento e letra menores (a imagem cresce até caber a tabela inteira)
  for (const tb of $$("table", area)) if (tb.offsetWidth > 1344) tb.classList.add("compacta");
  try {
    await Promise.all($$("img", area).map((im) => (im.complete ? 1 : new Promise((r) => { im.onload = im.onerror = r; }))));
    const capturar = async (el) => (await window.html2canvas(el, { backgroundColor: "#ffffff", scale: 1.5, logging: false, useCORS: true }));
    const blob = (cv) => new Promise((r) => cv.toBlob(r, "image/png"));
    if (umaSo || partes.length === 1) { prog("desenhando a imagem…"); await pausa(); return { blob: await blob(await capturar(area)), ext: "png" }; }
    const zip = new window.JSZip(), secoes = $$(".rel-parte", area);
    for (let i = 0; i < secoes.length; i++) {
      prog(`desenhando ${partes[i].titulo} (${i + 1} de ${secoes.length})…`); await pausa();
      zip.file(`${String(i + 1).padStart(2, "0")} ${nomeArquivo(partes[i].titulo)}.png`, await blob(await capturar(secoes[i])));
    }
    prog("compactando…");
    return { blob: await zip.generateAsync({ type: "blob" }), ext: "zip" };
  } finally { area.remove(); }
}
const nomeArquivo = (s) => pdfTxt(s).replace(/[\\/:*?"<>|·]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

// ---------- Excel (uma aba por tabela, com formatos, filtro e cabeçalho fixo; gráficos numa aba própria)
async function gerarExcel(partes, prog, comImagens) {
  prog("baixando a biblioteca do Excel…"); await carregarLib("excel");
  const wb = new window.ExcelJS.Workbook(); wb.creator = "Análise de Fundos"; wb.created = new Date();
  const usados = new Set(), nomeAba = (s) => {
    let base = pdfTxt(s).replace(/[\\/:*?\[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 28) || "Aba", n = base, k = 2;
    while (usados.has(n.toLowerCase())) n = `${base.slice(0, 26)} ${k++}`;
    usados.add(n.toLowerCase()); return n;
  };
  const FMT = FORMATO_EXCEL;
  // capa com o índice das abas
  const capa = wb.addWorksheet(nomeAba("Sobre"));
  capa.addRow(["Análise de Fundos"]).font = { bold: true, size: 16, color: { argb: "FF2B2C78" } };
  capa.addRow([cabecalhoRel()]); capa.addRow([]);
  capa.addRow(["Aba", "Conteúdo"]).font = { bold: true };
  capa.getColumn(1).width = 34; capa.getColumn(2).width = 90;
  for (let i = 0; i < partes.length; i++) {
    const p = partes[i]; prog(`montando o Excel: ${p.titulo} (${i + 1} de ${partes.length})…`); await pausa();
    for (const b of p.blocos.filter((x) => x.tipo === "tabela")) {
      const ws = wb.addWorksheet(nomeAba(b.aba || b.nome), { views: [{ state: "frozen", xSplit: (b.nomeCol ?? 0) + 1, ySplit: 1 }] });
      capa.addRow([ws.name, p.titulo + (b.nota ? " · " + b.nota : "")]);
      ws.columns = b.colunas.map((c, j) => ({ header: c.nome, width: j === (b.nomeCol ?? 0) ? 44 : Math.min(24, Math.max(12, c.nome.length + 2)), style: FMT[c.tipo] ? { numFmt: FMT[c.tipo] } : {} }));
      const cab = ws.getRow(1); cab.font = { bold: true, color: { argb: "FFFFFFFF" } }; cab.alignment = { vertical: "middle", wrapText: true }; cab.height = 32;
      cab.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2B2C78" } }; });
      const marcar = st.destExtra && !b.bruto;
      for (let r = 0; r < b.linhas.length; r++) {
        const row = ws.addRow(b.linhas[r].map((v, j) => (v == null ? null : b.colunas[j].tipo === "data" && typeof v === "number" ? dataJs(v) : v)));
        const cl = b.corLinha?.[r];
        if (cl) { row.font = { bold: true }; row.eachCell({ includeEmpty: true }, (c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF" + cl.slice(1).toUpperCase() } }; }); }
        if (marcar && linhaDestacada(b.linhas[r])) { row.font = { bold: true }; row.eachCell({ includeEmpty: true }, (c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFECB3" } }; }); }
        if (!b.bruto) for (let j = 0; j < b.colunas.length; j++) {     // símbolos da tela: a mesma cor do site
          const es = b.colunas[j].sim && estiloCel(b, r, j); if (!es) continue;
          const cel = row.getCell(j + 1); cel.font = { bold: !es.leve, color: { argb: "FF" + es.cor.slice(1).toUpperCase() } };
          if (es.fundo) { cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF" + es.fundo.slice(1).toUpperCase() } }; cel.alignment = { horizontal: "center" }; }
        }
        if (r % 4000 === 3999) await pausa();
      }
      ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: b.colunas.length } };
    }
  }
  if (comImagens) {
    const imgs = partes.flatMap((p) => p.blocos.filter((b) => b.tipo === "img").map((b) => ({ ...b, parte: p.titulo })));
    if (imgs.length) {
      prog("colocando os gráficos…"); await pausa();
      const ws = wb.addWorksheet(nomeAba("Gráficos")); capa.addRow([ws.name, "Imagens dos gráficos"]);
      let linha = 1;
      for (const im of imgs) {
        ws.getCell(linha, 1).value = im.parte; ws.getCell(linha, 1).font = { bold: true, size: 13, color: { argb: "FF2B2C78" } };
        const largura = Math.min(1100, im.w), altura = largura * im.h / im.w;
        ws.addImage(wb.addImage({ base64: im.url, extension: "png" }), { tl: { col: 0, row: linha }, ext: { width: largura, height: altura } });
        linha += Math.ceil(altura / 20) + 3;
      }
    }
  }
  prog("salvando…"); await pausa();
  return new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

// ---------- CSV (dados grandes demais para o Excel): ponto e vírgula, vírgula decimal, datas dd/mm/aaaa
const NF_CSV = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 10, useGrouping: false });
async function csvDeTabela(b) {
  const q = (s) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const cel = (v, t) => (v == null || v === "" ? "" : typeof v !== "number" ? q(String(v)) : t === "data" ? fmtData(v) : NF_CSV.format(v));
  const partes = ["\ufeff" + b.colunas.map((c) => q(c.nome + (c.tipo === "pct" || c.tipo === "pct6" ? " (decimal)" : ""))).join(";") + "\r\n"];
  for (let i = 0; i < b.linhas.length; i += 20000) {
    partes.push(b.linhas.slice(i, i + 20000).map((l) => l.map((v, j) => cel(v, b.colunas[j].tipo)).join(";")).join("\r\n") + "\r\n");
    await pausa();
  }
  return new Blob(partes, { type: "text/csv;charset=utf-8" });
}

// ---------- gerar e baixar
// material aberto: o relatório é montado com os dados da XP desligados (nenhuma coluna, nome ou link da XP entra no arquivo)
async function baixarRelatorio(interno = false) {
  const xp = st.xp, rk = st.rk, outro = $(interno ? "#relBaixar" : "#relBaixarInterno");
  if (!interno) {
    st.xp = null;
    if (rk?.lista.some((x) => x._xp)) { const lista = rk.lista.filter((x) => !x._xp); st.rk = lista.length ? { ...rk, lista, ativo: 0 } : null; }   // o ranking da XP também é confidencial
  }
  outro.disabled = true;
  try { await baixarRelatorioBase(interno ? "#relBaixarInterno" : "#relBaixar"); }
  finally {
    st.xp = xp; st.rk = rk; outro.disabled = false;
    if (!interno && xp) { if (st.ctx) renderMetricas(); if (st.rk?.lista.length) renderRkTabela(); }   // a tela volta com as colunas da XP
  }
}
async function baixarRelatorioBase(seletorBotao) {
  const escolhidas = SECOES_REL.filter((s) => disponivel(s) && rel.sel.has(s.k));
  if (!escolhidas.length) return;
  const btn = $(seletorBotao), prog = (t) => { $("#relProg").textContent = t; };
  btn.disabled = true;
  const destTela = st.destaque, comDest = rel.dest.size > 0;
  // seções minimizadas são abertas durante a geração (senão os gráficos delas sairiam vazios)
  const minimizadas = $$(".cartao.min");
  try {
    prog("preparando…"); await pausa();
    if (minimizadas.length) minimizadas.forEach((s) => s.classList.remove("min"));
    mostrarTodasPaginas(); await pausa();
    if (comDest) {                       // o relatório usa os fundos escolhidos na janela (o texto do topo fica de lado)
      st.destaque = ""; st.destExtra = conjuntoDestaque(rel.dest);
      prog("aplicando o destaque nos gráficos…"); renderResultado(); if (st.rk) renderRankings(); await pausa();
    }
    if (st.rk?.lista.some((R) => R._pre) && escolhidas.some((s) => s.k === "rkJM" || s.k === "rkCorr")) {
      prog("baixando as cotas do top 10 dos rankings…"); await garantirCotasRk(st.rk.lista.flatMap((R) => topRk(R).map((x) => x.id)));
    }
    const partes = escolhidas.map((s) => blocosRel(s.k)).filter(Boolean);
    // proteção contra arquivos enormes (o navegador pode travar)
    const tabs = partes.flatMap((p) => p.blocos.filter((b) => b.tipo === "tabela"));
    const celulas = tabs.filter((b) => !b.bruto || b.linhas.length * b.colunas.length <= 3e6).reduce((s, b) => s + b.linhas.length * b.colunas.length, 0);
    const celPdf = tabs.filter((b) => !b.soExcel).reduce((s, b) => s + b.linhas.length * b.colunas.length, 0);
    if (rel.fmt === "xlsx" && celulas > 12e6) throw new Error(`o Excel teria ${br(celulas / 1e6, 1)} milhões de células, mais do que o navegador consegue montar. Escolha menos partes ou um período mais curto.`);
    if (rel.fmt === "xlsx" && celulas > 2.5e6 && !(await confirmar("Arquivo grande", `O Excel terá cerca de <b>${br(celulas / 1e6, 1)} milhões</b> de células. Pode levar alguns minutos e usar bastante memória. Continuar?`, "Continuar"))) { prog(""); return; }
    if (rel.fmt === "pdf" && celPdf > 150000 && !(await confirmar("PDF grande", `As tabelas somam cerca de ${br(celPdf / 1000, 0)} mil células (centenas de páginas). Continuar?`, "Continuar"))) { prog(""); return; }
    let blob, ext = rel.fmt;
    if (rel.fmt === "xlsx") {
      // dados usados nos cálculos: se não couberem bem no Excel, vão em CSV dentro de um .zip junto com o Excel
      const brutos = tabs.filter((b) => b.bruto), linBrutas = brutos.reduce((s2, b) => s2 + b.linhas.length, 0);
      if (linBrutas > 8e6) throw new Error(`os dados brutos teriam ${br(linBrutas / 1e6, 1)} milhões de linhas, mais do que o navegador consegue montar. Escolha um período mais curto ou menos fundos.`);
      const grandes = brutos.filter((b) => b.linhas.length > 1e6 || b.linhas.length * b.colunas.length > 3e6);
      if (grandes.length) {
        const nLin = grandes.reduce((s2, b) => s2 + b.linhas.length, 0), passa = grandes.some((b) => b.linhas.length > 1048575);
        if (!(await confirmar("Dados grandes demais para o Excel", `Os dados de <b>${grandes.map((b) => esc(b.nome.replace("Dados - ", ""))).join(", ")}</b> têm ${br(nLin, 0)} linhas` +
            (passa ? " (o Excel aceita até 1.048.576 por aba)" : ", volume que o navegador demoraria muito para montar como Excel") +
            `. Vou gerar um <b>.zip</b> com o Excel do relatório e esses dados em <b>CSV</b> (ponto e vírgula, vírgula decimal), que também abre no Excel.`, "Gerar .zip"))) { prog(""); return; }
        await carregarLib("zip");
        for (const p of partes) p.blocos = p.blocos.map((b) => (grandes.includes(b) ? { ...b, foraDoExcel: true } : b));
        const zip = new window.JSZip(), restantes = partes.map((p) => ({ ...p, blocos: p.blocos.filter((b) => !b.foraDoExcel) })).filter((p) => p.blocos.length);
        if (restantes.length) zip.file("relatorio_fundos.xlsx", await gerarExcel(restantes, prog, rel.xlsImg));
        for (const b of grandes) { prog(`escrevendo ${b.nome} em CSV (${br(b.linhas.length, 0)} linhas)…`); zip.file(`${nomeArquivo(b.nome)}.csv`, await csvDeTabela(b)); }
        prog("compactando…");
        blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 3 } }, (m) => prog(`compactando… ${Math.round(m.percent)}%`));
        ext = "zip";
      } else blob = await gerarExcel(partes, prog, rel.xlsImg);
    }
    else if (rel.fmt === "pdf") blob = await gerarPDF(semColunasSoExcel(partes.filter((p) => p.blocos.some((b) => !b.bruto))), prog);
    else ({ blob, ext } = await gerarPNG(semColunasSoExcel(partes.filter((p) => p.blocos.some((b) => !b.bruto))), prog, rel.pngUm));
    const a = document.createElement("a"), hoje = new Date().toISOString().slice(0, 10);
    a.href = URL.createObjectURL(blob); a.download = `relatorio_fundos_${hoje}.${ext}`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    prog(`pronto: arquivo de ${br(blob.size / 1024 / 1024, 1)} MB baixado.`);
  } catch (e) {
    console.error(e); prog("erro: " + (e?.message || e));
  } finally {
    btn.disabled = false;
    if (comDest) { st.destExtra = null; st.destaque = destTela; renderResultado(); if (st.rk) renderRankings(); }
    if (minimizadas.length) aplicarMinimizados();
    mostrarPagina(st.pagina, { rolar: false });
  }
}

document.addEventListener("click", (e) => {
  const t = e.target;
  if (t.id === "btnRel" || t.id === "btnRelRk" || t.id === "btnRelCart") return abrirRelatorio();
  const f = t.closest?.("#relFmt button"); if (f) { rel.fmt = f.dataset.f; salvar("relFmt", rel.fmt); return desenharFormatoRel(); }
  if (t.id === "relTudo" || t.id === "relNada") {
    $$("#relSecoes input[data-rel]:not(:disabled)").forEach((i) => { const sec = SECOES_REL.find((s) => s.k === i.dataset.rel);
      const marca = t.id === "relTudo" && !sec.bruto;          // "marcar tudo" não inclui os dados brutos (podem ser grandes)
      i.checked = marca; marca ? rel.sel.add(i.dataset.rel) : rel.sel.delete(i.dataset.rel); });
    salvar("relSel", [...rel.sel]); return desenharFormatoRel();
  }
  if (t.id === "relBaixar") return baixarRelatorio(false);
  if (t.id === "relBaixarInterno") return baixarRelatorio(true);
  const gb = t.closest?.("[data-rel-g]");
  if (gb) {
    const marca = gb.dataset.marca === "1";
    for (const sec of SECOES_REL.filter((x) => x.g === gb.dataset.relG && disponivel(x))) marca ? rel.sel.add(sec.k) : rel.sel.delete(sec.k);
    salvar("relSel", [...rel.sel]); return desenharFormatoRel();
  }
  const ld = t.closest?.("#relDestTab tr.linha-f");
  if (ld) { const c = ld.dataset.dest; rel.dest.has(c) ? rel.dest.delete(c) : rel.dest.add(c); return renderDestRel(); }
  const bo = t.closest?.("#relDestTab button.ord-f");
  if (bo) return renderDestRel();          // a ordenação em si é tratada no módulo de seleção
  if (t.id === "relDestLimpar") { rel.dest.clear(); return renderDestRel(); }
  if (t.id === "relDestTela") {
    rel.dest.clear();
    if (st.destaque.trim()) for (const c of st.res.sel) if (casa(st.destaque, st.porCnpj.get(c)?.NOME, cnpjFmt(c), st.res.apelidos[c])) rel.dest.add(c);
    return renderDestRel();
  }
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.("#relDestTab tr.linha-f")) { e.preventDefault(); e.target.click(); }
});
document.addEventListener("input", (e) => { if (e.target.id === "relDestBusca") renderDestRel(); });
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset?.rel) { t.checked ? rel.sel.add(t.dataset.rel) : rel.sel.delete(t.dataset.rel); salvar("relSel", [...rel.sel]); desenharFormatoRel(); }
  else if (t.name === "relPng") rel.pngUm = t.value === "um";
  else if (t.id === "relXlsImg") rel.xlsImg = t.checked;
  else if (t.id === "relDestSo") renderDestRel();
});

// ============================== zoom de arrastar dentro dos gráficos ==============================
// Arraste na diagonal = zoom nos dois eixos; na horizontal = só no eixo X; na vertical = só no eixo Y.
// Os zooms se acumulam; "Voltar" desfaz um passo e o clique duplo (ou "Ver tudo") volta ao início.
st.zoomG = {};                                   // id do gráfico -> pilha de { x: [min, max] | null, y: [min, max] | null }
const ZOOM_MIN = 10;                             // px: abaixo disso, o movimento conta como só horizontal ou só vertical

function aplicarZoomG(ch, id) {
  const z = st.zoomG[id]?.at(-1), b = ch.$base || { x: [undefined, undefined], y: [undefined, undefined] };
  const sx = ch.options.scales.x, sy = ch.options.scales.y;
  [sx.min, sx.max] = z?.x || b.x;
  [sy.min, sy.max] = z?.y || b.y;
  sy.ticks.includeBounds = !z?.y;                 // com zoom, não escreve o valor exato do limite (evita números sobrepostos)
  if (ch.config.type === "scatter") sx.ticks.includeBounds = !z?.x;
  barraZoom(id);
}
function posCriar(id, base) {
  const ch = st.graficos[id]; if (!ch) return;
  ch.$base = base;
  ativarZoom(id);
  if (st.zoomG[id]?.length) { aplicarZoomG(ch, id); ch.update("none"); } else barraZoom(id);
}
function limparZoom(...ids) { for (const id of ids) { delete st.zoomG[id]; const ch = st.graficos[id]; if (ch?.$base) { aplicarZoomG(ch, id); ch.update("none"); } } }
function voltarZoom(id, tudo) {
  const pilha = st.zoomG[id]; if (!pilha?.length) return;
  if (tudo) pilha.length = 0; else pilha.pop();
  const ch = st.graficos[id]; aplicarZoomG(ch, id); ch.update("none");
}

// botões "Voltar" e "Ver tudo" no canto do gráfico (aparecem só com zoom)
function barraZoom(id) {
  const cv = $("#" + id), caixa = cv?.parentElement; if (!caixa) return;
  let barra = $(".zoom-bar", caixa);
  if (!barra) {
    caixa.insertAdjacentHTML("beforeend", `<div class="zoom-bar" data-zoom-de="${id}"><span class="zoom-dica">arraste para dar zoom · clique duplo volta</span>
      <button type="button" class="zoom-lupa" aria-pressed="false" title="Lupa: clique e depois arraste no gráfico para escolher a área do zoom" aria-label="Lupa: escolher a área do zoom"><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/><path d="M10.5 7.5v6M7.5 10.5h6"/></svg></button>
      <button type="button" class="zoom-voltar" title="Desfaz o último zoom">↶ Voltar</button><button type="button" class="zoom-tudo" title="Volta ao gráfico inteiro (ou clique duplo no gráfico)">⤢ Ver tudo</button></div>`);
    barra = $(".zoom-bar", caixa);
  }
  const n = st.zoomG[id]?.length || 0;
  barra.classList.toggle("com-zoom", n > 0);
  $(".zoom-voltar", barra).textContent = n > 1 ? `↶ Voltar (${n})` : "↶ Voltar";
}

// seleção desenhada por cima do gráfico durante o arraste
function desenharSelecao(caixa, area, r, modo) {
  let el = $(".zoom-sel", caixa);
  if (!el) { caixa.insertAdjacentHTML("beforeend", `<svg class="zoom-sel" aria-hidden="true"></svg>`); el = $(".zoom-sel", caixa); }
  if (!r) { el.style.display = "none"; return; }
  const { left: L, top: T, right: R, bottom: B } = area, sombra = escuro() ? "rgba(0,0,0,.45)" : "rgba(20,26,74,.22)";
  const { x0, y0, x1, y1 } = r, cor = escuro() ? "#ffffff" : ANIL, w = 2;
  let marcas = "";
  if (modo === "xy") {
    const k = Math.min(12, (x1 - x0) / 3, (y1 - y0) / 3);
    marcas = [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]
      .map(([x, y, sx, sy]) => `<path d="M${x + sx * k},${y} L${x},${y} L${x},${y + sy * k}"/>`).join("");
  } else if (modo === "x") {
    const m = (y0 + y1) / 2, h = Math.min(24, (y1 - y0) / 4);
    marcas = `<path d="M${x0},${m - h} L${x0},${m + h} M${x1},${m - h} L${x1},${m + h}"/>`;
  } else {
    const m = (x0 + x1) / 2, h = Math.min(24, (x1 - x0) / 4);
    marcas = `<path d="M${m - h},${y0} L${m + h},${y0} M${m - h},${y1} L${m + h},${y1}"/>`;
  }
  el.style.display = "block";
  el.innerHTML = `<path fill="${sombra}" fill-rule="evenodd" d="M${L},${T} H${R} V${B} H${L} Z M${x0},${y0} V${y1} H${x1} V${y0} Z"/>` +
    `<g fill="none" stroke="${cor}" stroke-width="${w}" stroke-linecap="square">${marcas}</g>`;
}

function ativarZoom(id) {
  const cv = $("#" + id); if (!cv || cv.dataset.zoom) return;
  cv.dataset.zoom = "1";
  const caixa = cv.parentElement;
  let ini = null, modo = null, ret = null;
  // posição do canvas dentro da caixa (a seleção é desenhada em coordenadas da caixa)
  const off = () => ({ x: cv.offsetLeft, y: cv.offsetTop });
  const areaCaixa = (ch) => { const o = off(), a = ch.chartArea; return { left: a.left + o.x, top: a.top + o.y, right: a.right + o.x, bottom: a.bottom + o.y }; };
  cv.addEventListener("pointerdown", (e) => {
    const lupa = cv.dataset.lupa === "1";                              // com a lupa ligada, toque/caneta também selecionam a área
    if ((e.pointerType !== "mouse" && !lupa) || (e.pointerType === "mouse" && e.button !== 0)) return;   // sem lupa, no celular arrastar rola a página
    const ch = st.graficos[id]; if (!ch) return;
    const b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, a = ch.chartArea;
    if (x < a.left || x > a.right || y < a.top || y > a.bottom) return;
    ini = { x, y }; modo = null; ret = null;
    ch.$tt = ch.options.plugins.tooltip.enabled; ch.options.plugins.tooltip.enabled = false;   // sem a caixinha de valores durante o arraste
    cv.setPointerCapture(e.pointerId); e.preventDefault();
  });
  cv.addEventListener("pointermove", (e) => {
    if (!ini) return;
    const ch = st.graficos[id]; if (!ch) return;
    const b = cv.getBoundingClientRect(), a = ch.chartArea;
    const x = Math.min(a.right, Math.max(a.left, e.clientX - b.left)), y = Math.min(a.bottom, Math.max(a.top, e.clientY - b.top));
    const dx = Math.abs(x - ini.x), dy = Math.abs(y - ini.y);
    if (dx < 3 && dy < 3) return;
    modo = dy < ZOOM_MIN && dx >= ZOOM_MIN ? "x" : dx < ZOOM_MIN && dy >= ZOOM_MIN ? "y" : dx >= ZOOM_MIN && dy >= ZOOM_MIN ? "xy" : null;
    const o = off();
    ret = modo === "x" ? { x0: Math.min(x, ini.x), x1: Math.max(x, ini.x), y0: a.top, y1: a.bottom }
      : modo === "y" ? { x0: a.left, x1: a.right, y0: Math.min(y, ini.y), y1: Math.max(y, ini.y) }
      : modo === "xy" ? { x0: Math.min(x, ini.x), x1: Math.max(x, ini.x), y0: Math.min(y, ini.y), y1: Math.max(y, ini.y) } : null;
    ch.tooltip?.setActiveElements([], { x: 0, y: 0 }); ch.draw();
    desenharSelecao(caixa, areaCaixa(ch), ret && { x0: ret.x0 + o.x, x1: ret.x1 + o.x, y0: ret.y0 + o.y, y1: ret.y1 + o.y }, modo);
  });
  const terminar = () => {
    if (!ini) return;
    const ch = st.graficos[id], r = ret, m = modo;
    ini = null; ret = null; modo = null;
    desenharSelecao(caixa, null, null);
    if (ch) ch.options.plugins.tooltip.enabled = ch.$tt ?? true;
    if (!ch || !r || !m) return;
    const sx = ch.scales.x, sy = ch.scales.y, topo = st.zoomG[id]?.at(-1);
    const novo = {
      x: m === "y" ? (topo?.x || null) : [sx.getValueForPixel(r.x0), sx.getValueForPixel(r.x1)],
      y: m === "x" ? (topo?.y || null) : [sy.getValueForPixel(r.y1), sy.getValueForPixel(r.y0)],
    };
    (st.zoomG[id] ||= []).push(novo);
    cv._zoomEm = Date.now();                                              // o "clique" que vem junto com o fim do arrasto não abre nada
    aplicarZoomG(ch, id); ch.update("none");
    ligarLupa(id, false);                                                 // a lupa vale para uma seleção
  };
  cv.addEventListener("pointerup", terminar);
  cv.addEventListener("pointerdown", (e) => { cv._apertou = { x: e.clientX, y: e.clientY }; }, true);   // para distinguir clique de arrasto
  cv.addEventListener("pointercancel", () => { ini = null; desenharSelecao(caixa, null, null); const ch = st.graficos[id]; if (ch) ch.options.plugins.tooltip.enabled = ch.$tt ?? true; });
  cv.addEventListener("dblclick", () => voltarZoom(id, true));
  cv.title = "Arraste para dar zoom (na diagonal, na horizontal ou na vertical). Clique duplo volta ao gráfico inteiro.";
}
function ligarLupa(id, on) {
  const cv = $("#" + id); if (!cv) return;
  cv.dataset.lupa = on ? "1" : ""; cv.parentElement.classList.toggle("lupa-ativa", on);
  const b = $(".zoom-lupa", cv.parentElement); if (b) b.setAttribute("aria-pressed", String(on));
  const d = $(".zoom-dica", cv.parentElement); if (d) d.textContent = on ? "arraste no gráfico para escolher a área" : "arraste para dar zoom · clique duplo volta";
}
document.addEventListener("click", (e) => {
  const lu = e.target.closest?.(".zoom-lupa");
  if (lu) { const id = lu.closest(".zoom-bar").dataset.zoomDe; ligarLupa(id, $("#" + id)?.dataset.lupa !== "1"); return; }
  const b = e.target.closest?.(".zoom-bar button"); if (!b) return;
  voltarZoom(b.closest(".zoom-bar").dataset.zoomDe, b.classList.contains("zoom-tudo"));
});

const semZoom = (...ids) => { for (const id of ids) delete st.zoomG[id]; };

// ---------- rolagem suave só para quem não pediu "reduzir movimento" no sistema
const rolagemSuave = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

// ---------- endereço da página = estado da análise (fundos, períodos, datas e índices): um link compartilhado abre a mesma tela
function sincronizarUrl() {
  const url = new URL(location.href), p = url.searchParams;
  const pon = (k, v) => (v ? p.set(k, v) : p.delete(k));
  // até ~100 fundos a seleção vai no endereço (link compartilhável); acima disso o endereço ficaria longo demais
  // (o GitHub recusa com "URI Too Long"): a seleção fica só salva no navegador, e para compartilhar usa-se os Grupos
  salvar("sel", st.sel);
  const fundos = st.sel.join(",");
  pon("fundos", fundos.length <= 1500 ? fundos : "");
  pon("per", [...st.periodos].join(","));
  pon("mes", st.periodos.has("Mês") || st.periodos.has("Mês anterior") ? $("#refMes").value : "");
  pon("ano", st.periodos.has("Ano") ? $("#refAno").value : "");
  pon("ini", st.periodos.has("Personalizado") ? $("#pIni").value : "");
  pon("fim", st.periodos.has("Personalizado") ? $("#pFim").value : "");
  pon("idx", [...st.idxSel].join(","));
  pon("pagina", st.pagina && st.pagina !== "analise" ? st.pagina : "");
  pon("fundo", st.pagina === "comp" && cnpjOk(st.comp?.c) ? st.comp.c : "");                     // página da composição: o fundo aberto
  history.replaceState(null, "", url);
}
function lerUrl() {
  const p = new URLSearchParams(location.search);
  const fundos = p.get("fundos");
  if (fundos) adicionar(fundos.split(",").map(normCnpj));
  else { const salvos = pref("sel", []); if (Array.isArray(salvos) && salvos.length) adicionar(salvos.filter((c) => /^[0-9A-Z]{14}$/.test(c))); }
  const per = (p.get("per") || "").split(",").filter((x) => PERIODOS.includes(x));
  if (per.length) st.periodos = new Set(per);
  if (p.get("mes")) $("#refMes").value = p.get("mes");
  if (p.get("ano")) $("#refAno").value = p.get("ano");
  if (p.get("ini")) $("#pIni").value = p.get("ini");
  if (p.get("fim")) $("#pFim").value = p.get("fim");
  if (p.has("idx")) {
    st.idxSel = new Set((p.get("idx") || "").split(",").filter((k) => st.idx.niveis[k]));
    desenharChipsIndices();
  }
}

// ---------- três páginas: Análise de fundos, Rankings e Montagem de carteira (cada uma mostra só o que é dela)
const PAGINAS = ["analise", "rankings", "xp", "carteira", "comp"];
const TITULOS = {
  analise: ["Análise de fundos", "Métricas, gráficos, correlação e janela móvel dos fundos selecionados"],
  rankings: ["Rankings", "Pontuação dos fundos por métricas, janela móvel e correlação de cada ranking"],
  carteira: ["Carteira", "Pesos, rebalanceamento, desempenho e contribuição de cada ativo"],
  xp: ["Fundos XP", "Visão geral dos fundos da XP, cálculo de todos de uma vez e análise do ROA"],
  comp: ["Composição", "Ativos de cada fundo por tipo de aplicação, mês a mês, conforme informado à CVM"],
};
function mostrarPagina(pg, { rolar = true, foco = false } = {}) {
  // a página da XP só existe com login: enquanto os dados da equipe carregam, mostra a análise e volta para a XP quando chegarem
  const esperaXP = pg === "xp" && !st.xp; st.paginaEsperando = esperaXP ? "xp" : null;
  if (!PAGINAS.includes(pg) || (pg === "xp" && !st.xp)) pg = "analise";
  // os resultados da análise (tabelas e gráficos) aparecem também na página da XP: o mesmo bloco muda de lugar
  const nucleo = $("#nucleoAnalise");
  if (pg === "xp" && nucleo.parentElement.id !== "xpSlot") $("#xpSlot").append(nucleo);
  else if (pg === "analise" && nucleo.parentElement.id !== "pgAnalise") $("#pgAnalise").append(nucleo);
  st.pagina = pg; if (!esperaXP) salvar("pagina", pg);           // esperando a XP: a página guardada continua "xp"
  if (pg === "carteira" && st.cartSuja) { st.cartSuja = false; renderCarteira(); }
  if (pg === "comp") compNaPagina(); else if (pg === "carteira") compNaCarteira();     // destaque mudou enquanto a carteira estava escondida
  const [tit, sub] = TITULOS[pg];
  $("#tituloPagina").textContent = tit; $("#subtituloPagina").textContent = sub; document.title = `${tit} · Análise de Fundos`;
  for (const el of $$(".pagina")) el.hidden = el.dataset.pagina !== pg;
  for (const b of $$(".abas [role=tab]")) { const on = b.dataset.aba === pg; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; if (on && foco) b.focus(); }
  for (const el of $$(".lateral [data-pg]")) el.hidden = !el.dataset.pg.split(" ").includes(pg);
  // gráficos criados com a página escondida precisam medir de novo o tamanho
  requestAnimationFrame(() => Object.values(st.graficos).forEach((g) => { try { g?.resize(); } catch { /* gráfico já destruído */ } }));
  if (st.idx) sincronizarUrl();
  if (rolar) scrollTo({ top: 0, behavior: "auto" });
  if (pg === "xp") { renderXPGeral(); renderROA(); }
  if (pg === "rankings") rankingsAoAbrir();
  agendarFiltrosFixos();                                                     // tabelas que estavam escondidas
}
// durante o relatório todas as páginas ficam visíveis (as imagens dos gráficos saem da tela)
function mostrarTodasPaginas() { for (const el of $$(".pagina")) el.hidden = false; Object.values(st.graficos).forEach((g) => { try { g?.resize(); } catch { /* */ } }); }
document.addEventListener("click", (e) => { const b = e.target.closest?.(".abas [role=tab]"); if (b) mostrarPagina(b.dataset.aba); });
document.addEventListener("keydown", (e) => {                      // setas entre as abas (padrão de abas acessíveis)
  const b = e.target.closest?.(".abas [role=tab]"); if (!b) return;
  const i = PAGINAS.indexOf(b.dataset.aba), n = PAGINAS.length;
  const prox = e.key === "ArrowRight" || e.key === "ArrowDown", ant = e.key === "ArrowLeft" || e.key === "ArrowUp";
  const vis = PAGINAS.filter((p) => !$(`.abas [data-aba="${p}"]`).hidden), iv = vis.indexOf(b.dataset.aba), nv = vis.length;   // pula abas escondidas
  const alvo = prox ? vis[(iv + 1) % nv] : ant ? vis[(iv - 1 + nv) % nv] : e.key === "Home" ? vis[0] : e.key === "End" ? vis[nv - 1] : null;
  if (alvo) { e.preventDefault(); mostrarPagina(alvo, { rolar: false, foco: true }); }
});

// ---------- backup completo das configurações (grupos, rankings, tipos de cálculo, carteira e preferências)
// As configurações ficam no navegador e presas ao endereço do site: mudar de computador, de navegador ou de endereço
// (ex.: trocar o usuário do GitHub) começa do zero. O backup leva tudo num arquivo.
const CHAVES_BACKUP = ["colsOcultas", "pesoPeriodo", "carteirasSalvas", "favoritos", "sel", "grupos", "rankings", "rankingsSel", "modelosRank", "rkCompPadrao", "carteira", "indices", "agrupar", "gruposFechados", "compRecentes",
  "minimizados", "pagina", "relFmt", "relSel", "riscoEixo", "travar", "guardar"];
function salvarBackup() {
  const dados = {};
  for (const k of CHAVES_BACKUP) { const v = localStorage.getItem("fundos." + k); if (v != null) { try { dados[k] = JSON.parse(v); } catch { /* valor inválido: fica de fora */ } } }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ tipo: "backup-analise-de-fundos", versao: 1, criado: new Date().toISOString(), origem: location.origin, dados }, null, 1)],
    { type: "application/json" }));
  a.download = `backup_analise_de_fundos_${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  const n = (x) => (Array.isArray(x) ? x.length : x && typeof x === "object" ? Object.keys(x).length : 0);
  avisoSel(`<span class="ok">Backup salvo: ${n(dados.grupos)} grupo${pl(n(dados.grupos))}, ${n(dados.rankings)} ranking${pl(n(dados.rankings))}, ${n(dados.modelosRank)} tipo${pl(n(dados.modelosRank))} de cálculo próprio${pl(n(dados.modelosRank))}` +
    `${dados.carteira?.itens?.length ? `, carteira com ${dados.carteira.itens.length} ativo${pl(dados.carteira.itens.length)}` : ""} e as preferências.</span>`);
}
async function restaurarBackup(arquivo) {
  let b;
  try { b = JSON.parse(await arquivo.text()); } catch { b = null; }
  if (b?.tipo !== "backup-analise-de-fundos" || !b.dados) {
    await avisar("Arquivo inválido", "Este arquivo não é um backup da Análise de Fundos. Para grupos ou rankings soltos, use os botões de importar de cada janela.");
    return;
  }
  const d = b.dados, n = (x) => (x && typeof x === "object" ? Object.keys(x).length : 0);
  const ok = await confirmar("Restaurar o backup?", `Backup de ${new Date(b.criado).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` +
    `${b.origem ? ` (feito em ${esc(b.origem.replace(/^https?:\/\//, ""))})` : ""}: ${n(d.grupos)} grupo${pl(n(d.grupos))}, ${n(d.rankings)} ranking${pl(n(d.rankings))}, ${n(d.modelosRank)} tipo${pl(n(d.modelosRank))} de cálculo` +
    `${d.carteira?.itens?.length ? ` e uma carteira com ${d.carteira.itens.length} ativo${pl(d.carteira.itens.length)}` : ""}.<br><b>As configurações deste navegador serão substituídas</b> e a página vai recarregar.`, "Restaurar");
  if (!ok) return;
  for (const k of CHAVES_BACKUP) { if (k in d) localStorage.setItem("fundos." + k, JSON.stringify(d[k])); else localStorage.removeItem("fundos." + k); }
  location.reload();
}
document.addEventListener("click", (e) => { if (e.target.id === "bkSalvar") salvarBackup(); });
document.addEventListener("change", (e) => { if (e.target.id === "bkRestaurar" && e.target.files[0]) { restaurarBackup(e.target.files[0]); e.target.value = ""; } });

// ---------- "Limpar tela": tira os resultados da análise e volta ao início (a seleção de fundos e os períodos continuam)
function limparTela() {
  if (!st.res) return;
  for (const id of ["gAcum", "gDd", "gRisco", "gJM"]) { st.graficos[id]?.destroy(); delete st.graficos[id]; }
  semZoom("gAcum", "gDd", "gRisco", "gJM");
  st.res = null; st.ctx = null; st.params = null; st.zoom = {};
  $("#resultado").hidden = true; $("#secJM").hidden = true; $("#vazio").hidden = false;
  $("#barraPer").innerHTML = ""; $("#semDados").innerHTML = ""; $("#progTxt").textContent = "";
  atualizarSidebar(); renderCarteira();
  scrollTo({ top: 0, behavior: "auto" });
  $("#calcular").focus();
}
document.addEventListener("click", (e) => { if (e.target.id === "limparTela") limparTela(); });

// ---------- área da equipe: login pelo Apps Script e dados confidenciais (planilha da XP)
// Os dados confidenciais ficam só na memória desta página: nunca no armazenamento do navegador, no backup, nos relatórios nem no endereço.
// A sessão (uma chave aleatória, que vale 30 dias) fica salva no navegador: continua ao recarregar e ao fechar e reabrir.
// "Sair" apaga a sessão aqui e no servidor; tirar a pessoa da lista da equipe corta o acesso na hora.
st.equipe = null; st.xp = null; st.xpCols = [];
// Login pelo Portal Alcance: o portal abre o site com ?sso=<passe>. Lido aqui, antes de a carga reescrever o endereço,
// e tirado do endereço na hora (não fica no histórico nem em links copiados).
const PORTAL_ATIVO = /^https:\/\//.test(PORTAL_URL || "");
// ?ir=fundos: o portal devolve a pessoa direto para cá com o passe (sem passar pela tela de cartões)
const PORTAL_ENTRAR = PORTAL_ATIVO ? PORTAL_URL + (PORTAL_URL.includes("?") ? "&" : "?") + "ir=fundos" : "";
const VOLTA_PORTAL = "fundos.voltaPortal";    // tela em que estava ao clicar em "Área da equipe", para voltar a ela
// de onde veio o login (vai para a aba Acessos do Apps Script): "site" = clicou em "Área da equipe" aqui; "portal" = abriu pelo cartão do Portal
let ORIGEM_PASSE = "portal";
const PASSE_PORTAL = (() => {
  try {
    const u = new URL(location.href), p = u.searchParams.get("sso");
    if (p) {
      u.searchParams.delete("sso");
      try {                                       // voltou do portal: reabre a tela em que estava (fundos, página, períodos)
        const v = JSON.parse(localStorage.getItem(VOLTA_PORTAL) || "null"); localStorage.removeItem(VOLTA_PORTAL);
        if (v && Date.now() - v.em < 15 * 60000) ORIGEM_PASSE = "site";     // saiu daqui pelo botão "Área da equipe" (janela bloqueada)
        if (v && typeof v.q === "string" && Date.now() - v.em < 15 * 60000 && !u.search) u.search = v.q;
      } catch { /* sem armazenamento */ }
      history.replaceState(null, "", u);
    }
    return p && p.replace(/ /g, "+");               // base64 com "+" sem codificar no link chega como espaço; o passe nunca tem espaço
  } catch { return null; }
})();
function irAoPortal() {
  try { localStorage.setItem(VOLTA_PORTAL, JSON.stringify({ q: location.search, em: Date.now() })); } catch { /* ok */ }
  location.href = PORTAL_ENTRAR;
}
const SESSAO_EQUIPE = "fundos.sessaoEquipe";
const VERSAO_MIN_EQUIPE = "2026-10-06.5";        // versão do Apps Script que envia o ID (link do Hub)
const lerSessaoEquipe = () => { try { return localStorage.getItem(SESSAO_EQUIPE) || sessionStorage.getItem(SESSAO_EQUIPE); } catch { return null; } };
const gravarSessaoEquipe = (t) => { try { t ? localStorage.setItem(SESSAO_EQUIPE, t) : (localStorage.removeItem(SESSAO_EQUIPE), sessionStorage.removeItem(SESSAO_EQUIPE), localStorage.removeItem(PERFIL_EQUIPE)); } catch { /* sem armazenamento */ } };
// nome e e-mail de quem entrou (não é confidencial): a tela mostra o login na hora, antes de os dados chegarem
const PERFIL_EQUIPE = "fundos.perfilEquipe";
const lerPerfilEquipe = () => { try { return JSON.parse(localStorage.getItem(PERFIL_EQUIPE) || "null"); } catch { return null; } };
const gravarPerfilEquipe = (p) => { try { localStorage.setItem(PERFIL_EQUIPE, JSON.stringify({ nome: p.nome, email: p.email, expira: p.expira })); } catch { /* ok */ } };
// só a resposta "sessão inválida" do servidor desloga; demora, falta de conexão ou erro passageiro mantêm o login
const sessaoInvalida = (r) => !!r?.semSessao || /Sessão expirada|não autorizado/i.test(r?.erro || "");
async function apiEquipe(acao, dados = {}, limiteMs = 30000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), limiteMs);
  try {
    const r = await fetch(EQUIPE_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ acao, ...dados }), signal: ctl.signal });
    return await r.json();
  } catch (e) {
    return { ok: false, erro: e.name === "AbortError" ? "O servidor demorou para responder. Tente de novo." : "Sem conexão com o servidor da equipe." };
  } finally { clearTimeout(t); }
}
function desenharEquipe() {
  $("#equipeBox").hidden = !EQUIPE_URL;
  $("#abaXP").hidden = !st.xp;
  $$("#agrupar option[data-xp]").forEach((o) => (o.hidden = !st.xp));
  if (!st.xp && ["Categoria XP", "Gestora (XP)", "Tipo XP"].includes(st.agrupar)) { st.agrupar = ""; $("#agrupar").value = ""; }
  if (!st.xp && st.pagina === "xp") mostrarPagina("analise", { rolar: false });
  const on = !!st.equipe;
  $("#equipeEntrar").hidden = on; $("#equipeLogado").hidden = !on;
  if (on) {
    $("#equipeNome").textContent = st.equipe.nome;
    $("#equipeInfo").innerHTML = st.xp ? esc(`${st.xp.size} fundos XP` + (st.xpOfertas > st.xp.size ? ` (${st.xpOfertas} ofertas)` : ""))
      : st.equipeFalha ? `<span class="neg" title="${esc(st.equipeFalha)}">Dados da XP não carregados.</span> <button type="button" class="link" id="equipeTentar">Tentar de novo</button>`
      : `<span class="nota">carregando dados da XP…</span>`;
  }
  $("#dlgFiltrosXP").hidden = !st.xp;
  if (!st.xp) { $("#dlgXP").checked = false; $("#dlgXPAberto").checked = false; }
  if ($("#seletor").open) renderSeletor();
}
async function carregarDadosEquipe(tentativa = 0) {
  const token = lerSessaoEquipe(); if (!token) return;
  clearTimeout(carregarDadosEquipe.t); st.equipeFalha = null; desenharEquipe();
  const r = await apiEquipe("dados", { token }, 60000);
  if (!r.ok) {
    if (sessaoInvalida(r)) { sairEquipe(true); avisoEquipe(r.erro || "Sessão expirada. Entre de novo."); return; }
    // falha passageira: continua logado, avisa e tenta de novo sozinho (depois de 5 s e de 15 s)
    st.equipeFalha = r.erro || "Não foi possível carregar os dados da XP agora."; desenharEquipe();
    if (tentativa < 2) carregarDadosEquipe.t = setTimeout(() => carregarDadosEquipe(tentativa + 1), [5000, 15000][tentativa]);
    else fimAguardoRk();                                                  // desistiu: tira o aviso de rankings carregando
    return;
  }
  st.equipeFalha = null;
  if (r.nome) { st.equipe = { nome: r.nome, email: r.email, expira: r.expira }; gravarPerfilEquipe(st.equipe); }
  else if (!st.equipe?.email) {                                       // Apps Script antigo: o nome vem da conferência da sessão
    const s = await apiEquipe("sessao", { token }); if (s.ok) { st.equipe = { nome: s.nome, email: s.email, expira: s.expira }; gravarPerfilEquipe(st.equipe); }
  }
  st.xpCols = r.colunas;
  st.xp = new Map(Object.entries(r.fundos).map(([c, linhas]) => [c, linhas.map((l) => Object.fromEntries(r.colunas.map((k, i) => [k, l[i]])))]));
  st.xpPrev = 0;
  for (const [c, linhas] of Object.entries(r.prev?.fundos || {})) {                     // fundos de previdência (aba "Previdencia XP")
    const ofs = linhas.map((l) => traduzirPrev(Object.fromEntries(r.prev.colunas.map((k, i) => [k, l[i]]))));
    if (st.xp.has(c)) st.xp.get(c).push(...ofs); else st.xp.set(c, ofs);
    st.xpPrev++;
  }
  st.xpOfertas = r.linhas;
  carregarNuvem();                                                    // grupos e rankings salvos na conta (em paralelo)
  if (!r.colunas.includes("ID") || (r.versao && r.versao < VERSAO_MIN_EQUIPE)) {         // instrução técnica só no console; o analista vê um aviso curto
    console.warn(`Apps Script da equipe na versão ${r.versao || "anterior a " + VERSAO_MIN_EQUIPE}: publique a nova (Implantar → Gerenciar implantações → lápis → Nova versão).`);
    setTimeout(() => avisoSel(`<span class="neg">Os dados da equipe estão numa versão antiga. Avise o administrador da planilha.</span>`), 50);
  }
  incluirFundosSoXP();
  desenharEquipe(); aplicarDadosEquipe();
}
async function sairEquipe(silencioso = false) {
  const token = lerSessaoEquipe();
  gravarSessaoEquipe(null); removerFundosSoXP(); st.equipe = null; st.xp = null; st.xpCols = []; st.nuvem = null; atualizarListasSalvos(); fimAguardoRk();
  if (st.rk?.lista.some((x) => x._xp)) { st.rk.lista = st.rk.lista.filter((x) => !x._xp); st.rk.ativo = 0; if (!st.rk.lista.length) st.rk = null; renderRankings(); }
  desenharEquipe(); aplicarDadosEquipe();
  if (token && !silencioso) apiEquipe("sair", { token });
}
// oferta da XP "aberta" = alguma oferta do CNPJ sem captação bloqueada
const xpAberto = (cnpj) => !!st.xp?.get(cnpj)?.some((o) => !verdadeiro(o.FUNDINGBLOCKED));
// A entrada é pelo portal, numa janela pequena: já logado lá, ela fecha sozinha e o site entra sem sair da página;
// se não, a pessoa entra nela e ela fecha. Só vale a resposta que vem de dentro dessa janela.
let janelaPortal = null;
function entrarPelaJanela() {
  const url = PORTAL_URL + (PORTAL_URL.includes("?") ? "&" : "?") + "janela=fundos";
  const w = 480, h = 640, x = Math.max(0, Math.round((screen.availWidth - w) / 2)), y = Math.max(0, Math.round((screen.availHeight - h) / 2));
  janelaPortal = window.open(url, "portalAlcance", `popup,width=${w},height=${h},left=${x},top=${y}`);
  if (!janelaPortal) irAoPortal();                 // janela bloqueada pelo navegador: vai pelo portal (?ir=fundos) e volta à mesma tela
}
window.addEventListener("message", (e) => {
  const d = e.data;
  if (!janelaPortal || !d || d.tipo !== "portal-login" || typeof d.passe !== "string") return;
  try {
    if (!/(^|\.)(googleusercontent\.com|script\.google\.com)$/.test(new URL(e.origin).hostname)) return;   // só páginas do Apps Script
    if (e.source?.top !== janelaPortal) return;                                                          // e de dentro da janela aberta aqui
  } catch { return; }
  janelaPortal = null;
  entrarPeloPortal(d.passe.replace(/ /g, "+"), "site");
});
function abrirLogin() {
  if (PORTAL_ATIVO) { entrarPelaJanela(); return; }
  $("#loginPasso1").hidden = false; $("#loginPasso2").hidden = true; $("#loginErro").textContent = "";
  $("#dlgLogin").showModal(); $("#loginEmail").focus();
}
async function enviarCodigo() {
  const email = $("#loginEmail").value.trim(), b = $("#loginEnviar");
  $("#loginErro").textContent = "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $("#loginErro").textContent = "Digite um e-mail válido."; $("#loginEmail").focus(); return; }
  b.disabled = true; b.textContent = "Enviando…";
  const r = await apiEquipe("pedirCodigo", { email });
  b.disabled = false; b.textContent = "Enviar código";
  if (!r.ok) { $("#loginErro").textContent = r.erro; return; }
  $("#loginMsg").textContent = r.msg; $("#loginPasso1").hidden = true; $("#loginPasso2").hidden = false; $("#loginCodigo").value = ""; $("#loginCodigo").focus();
}
async function entrarEquipe() {
  const codigo = $("#loginCodigo").value.replace(/\D/g, ""), b = $("#loginEntrar");
  $("#loginErro").textContent = "";
  if (codigo.length !== 6) { $("#loginErro").textContent = "Digite o código de 6 números."; $("#loginCodigo").focus(); return; }
  b.disabled = true; b.textContent = "Entrando…";
  const r = await apiEquipe("entrar", { email: $("#loginEmail").value.trim(), codigo });
  b.disabled = false; b.textContent = "Entrar";
  if (!r.ok) { $("#loginErro").textContent = r.erro; $("#loginCodigo").select(); return; }
  gravarSessaoEquipe(r.token);
  st.equipe = { nome: r.nome, email: r.email, expira: r.expira }; gravarPerfilEquipe(st.equipe);
  $("#dlgLogin").close(); desenharEquipe();
  await carregarDadosEquipe();
  if (st.xp) avisoSel(`<span class="ok">Bem-vindo, ${esc(r.nome)}! Dados da equipe carregados: ${st.xp.size} fundos XP${st.xpOfertas > st.xp.size ? ` (${st.xpOfertas} ofertas: alguns fundos têm mais de uma)` : ""}.</span>` + avisoCotasIgnoradas());
}
// aviso fixo embaixo do botão "Área da equipe" (o do menu lateral fica escondido com o menu fechado); some ao entrar
function avisoEquipe(texto) { $("#equipeErro").textContent = texto; $("#equipeErro").hidden = false; }
async function entrarPeloPortal(passe, origem = ORIGEM_PASSE) {
  st.equipe = { nome: "…" }; desenharEquipe();
  const r = await apiEquipe("portal", { passe, origem });
  if (!r.ok) {
    st.equipe = null; desenharEquipe();
    const erro = r.erro || "Não foi possível entrar pelo portal.";
    avisoEquipe(`Login pelo portal: ${erro}`); console.warn("Login pelo portal recusado:", erro);
    return false;
  }
  $("#equipeErro").hidden = true;
  gravarSessaoEquipe(r.token);
  st.equipe = { nome: r.nome, email: r.email, expira: r.expira }; gravarPerfilEquipe(st.equipe);
  desenharEquipe();
  await carregarDadosEquipe();
  return true;
}
async function iniciarEquipe() {
  desenharEquipe();
  if (PASSE_PORTAL && EQUIPE_URL && await entrarPeloPortal(PASSE_PORTAL)) return;
  const token = EQUIPE_URL && lerSessaoEquipe(); if (!token) return;
  // mostra o login na hora (nome guardado) e busca os dados num pedido só: a conferência da sessão vem junto
  const p = lerPerfilEquipe();
  st.equipe = p && (!p.expira || p.expira > Date.now()) ? p : { nome: "…" };
  desenharEquipe();
  await carregarDadosEquipe();
}
// Voltou para esta aba: confere se a sessão continua (saiu do portal = sai daqui). No máximo uma vez por minuto.
let ultimaConferenciaEquipe = Date.now();
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !st.equipe?.email || Date.now() - ultimaConferenciaEquipe < 60000) return;
  const token = lerSessaoEquipe(); if (!token) return;
  ultimaConferenciaEquipe = Date.now();
  const r = await apiEquipe("sessao", { token });
  if (!r.ok && sessaoInvalida(r)) { sairEquipe(true); avisoEquipe(r.erro || "Sessão expirada. Entre de novo."); }
  else if (r.ok && r.expira && st.equipe) { st.equipe.expira = r.expira; gravarPerfilEquipe(st.equipe); }   // prazo renovado pelo uso
});
document.addEventListener("click", (e) => {
  const id = e.target.id;
  if (id === "equipeEntrar") abrirLogin();
  if (id === "equipeTentar") carregarDadosEquipe(2);
  else if (id === "equipeSair") sairEquipe();
  else if (id === "loginEnviar") enviarCodigo();
  else if (id === "loginEntrar") entrarEquipe();
  else if (id === "loginVoltar") { $("#loginPasso1").hidden = false; $("#loginPasso2").hidden = true; $("#loginErro").textContent = ""; $("#loginEmail").focus(); }
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  if (e.target.id === "loginEmail") { e.preventDefault(); enviarCodigo(); }
  else if (e.target.id === "loginCodigo") { e.preventDefault(); entrarEquipe(); }
});
document.addEventListener("change", (e) => { if (e.target.id === "dlgXP" || e.target.id === "dlgXPAberto") renderSeletor(); });

// ---------- dados da XP no site (só com login): colunas, gross up, cotas mais recentes e planilha
const IR_GROSS_UP = 0.15;
st.grossUp = false;
// sim/não da planilha: aceita true/false, VERDADEIRO/FALSO (Sheets em português), SIM/NÃO e 1/0.
// "########" também é verdadeiro: é como o Excel mostra "VERDADEIRO" numa coluna estreita, e copiar/colar leva esse texto
// (nessas colunas o "FALSO" cabe e aparece escrito; só o "VERDADEIRO" vira ########)
const verdadeiro = (v) => v === true || v === 1 || /^(true|verdadeiro|sim|s|yes|1(\.0+)?|#{3,})$/i.test(String(v ?? "").trim());
// prazo em dias para ordenar: "D+30 (Dias Corridos)" -> 30; com o mesmo número, corridos antes de úteis; textos especiais no fim
function prazoDias(v) {
  const m = String(v ?? "").match(/D\s*\+\s*(\d+)/i); if (!m) return null;
  return Number(m[1]) + (/[uú]teis/i.test(String(v)) ? 0.5 : 0);
}
function diaXP(v) {                                   // "2026-09-18", "2026-09-18T00:00:00" ou "18/09/2026"
  const s = String(v ?? "");
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return diaYMD(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/); if (m) return diaYMD(+m[3], +m[2], +m[1]);
  return null;
}
// uma linha por CNPJ: usa a oferta aberta (se houver) e guarda quantas ofertas existem
function ofertaXP(cnpj) {
  const of = st.xp?.get(cnpj); if (!of?.length) return null;
  return of.find((o) => !verdadeiro(o.FUNDINGBLOCKED)) || of[0];
}
const tipoInvestidor = (o) => (verdadeiro(o.ONLYPROFESSIONAL) ? "IP" : verdadeiro(o.ONLYQUALIFIED) ? "IQ" : "IG");
const numXP = (v) => (typeof v === "number" ? v : v == null || v === "" ? null : Number(String(v).replace(",", ".")));
function camposXP(cnpj) {
  const o = ofertaXP(cnpj), n = st.xp?.get(cnpj)?.length || 0;
  if (!o) return { "XP Nome": null, _naXP: false };
  const abertas = st.xp.get(cnpj).filter((x) => !verdadeiro(x.FUNDINGBLOCKED));
  const ofsMin = abertas.length ? abertas : st.xp.get(cnpj);
  const minimos = ofsMin.map((x) => numXP(x.MINIMALINITIALINVESTMENT)).filter((x) => x != null);
  const movs = ofsMin.map((x) => numXP(x.MINIMALINVESTMENT)).filter((x) => x != null);      // movimentação mínima (aplicações seguintes)
  return { _naXP: true, _xpOfertas: n, "XP Nome": o.NAME, "Investidor": tipoInvestidor(o), "Captação": abertas.length ? "Aberto" : "Fechado",
    "Cotização": resumirPrazo(o.REDEMPTIONQUOTATION), "Liquidação": resumirPrazo(o.REDEMPTIONSETTLEMENT), "Classificação XP": o.CLASSIFICATIONXP,
    "Resgate": [prazoCompacto(o.REDEMPTIONQUOTATION), prazoCompacto(o.REDEMPTIONSETTLEMENT)].filter(Boolean).join("+"),
    _dinheiroNovo: (() => { for (const x of st.xp.get(cnpj)) { const t = lerTags(x.TAGS).find((g) => /dinheiro\s*novo/i.test(g.titulo)); if (t) return t.descricao || ""; } return null; })(),
    "Taxa adm.": numXP(o.ADMINISTRATIONRATE), "Taxa perf.": numXP(o.PERFORMANCERATE), "ROA": numXP(o.RETURNONASSETS),
    "Risco": numXP(o.RISKGENIUS), _riscoCor: o.RISKGENIUSCOLOR, _riscoDesc: o.RISKGENIUSDESCRIPTION,
    "Aplicação mín.": minimos.length ? Math.min(...minimos) : null, "Movimentação mín.": movs.length ? Math.min(...movs) : null, _isento: verdadeiro(o.ISTAXFREEONINCOMEPF), "Isento": verdadeiro(o.ISTAXFREEONINCOMEPF) ? "Sim" : "",
    _hubId: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(o.ID || "")) ? String(o.ID) : null,
    ...camposXPNovos(cnpj, o, abertas) };
}
// texto da planilha sem as quebras de linha do Excel ("_x000D_")
const limpaXP = (v) => (v == null ? "" : String(v).replace(/_x000D_/gi, "").replace(/\s+/g, " ").trim());
// documentos: colunas DOC_* (planilha nova) e as antigas DOCUMENTREGULATION / DOCUMENTPROMOTIONALMATERIAL
const NOMES_DOC = { REGULAMENTO: "Regulamento", LAMINA: "Lâmina", CARACTERISTICA: "Características", PROSPECTO: "Prospecto", DESEMPENHO: "Desempenho",
  CARTAGESTOR: "Carta do gestor", PROSPECTODEFINITIVO: "Prospecto definitivo", PROSPECTOPRELIMINAR: "Prospecto preliminar", VIDEO: "Vídeo",
  ANUNCIOINICIO: "Anúncio de início", COMUNICADOMERCADO: "Comunicado ao mercado" };
function docsXP(o) {
  const out = [], vistos = new Set();
  const add = (rot, url) => { url = limpaXP(url); if (!/^https?:\/\//i.test(url) || vistos.has(url)) return; vistos.add(url); out.push({ rot, url }); };
  add("Regulamento", o.DOCUMENTREGULATION); add(o._prev ? "Material de divulgação" : "Características", o.DOCUMENTPROMOTIONALMATERIAL);
  if (o._prev) add("Material de divulgação", o.DOC_CARACTERISTICA);
  for (const [k, v] of Object.entries(o)) { const m = k.match(/^DOC_([A-Z]+)/); if (m) add(NOMES_DOC[m[1]] || m[1].toLowerCase(), v); }
  return out;
}
const publicoDe = (t) => { const s = limpaXP(t).toLowerCase();
  return /profission/.test(s) ? "IP" : /n[ãa]o\s*qualificad/.test(s) || /geral/.test(s) ? "IG" : /qualificad/.test(s) ? "IQ" : null; };
function camposXPNovos(cnpj, o, abertas) {
  const ofs = st.xp.get(cnpj), soma = (k) => { const v = ofs.map((x) => numXP(x[k])).filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
  const pub = limpaXP(o.TARGETAUDIENCE), pubSigla = publicoDe(pub);
  const motivo = abertas.length ? "" : limpaXP(ofs.map((x) => x.FUNDINGBLOCKJUSTIFICATION).find((x) => limpaXP(x)));
  const tags = [...new Set(ofs.flatMap((x) => lerTags(x.TAGS).map((g) => g.titulo)))];
  return { Gestora: limpaXP(o.MANAGER) || null, Administradora: limpaXP(o.ADMINISTRATOR) || null, Auditoria: limpaXP(o.AUDITOR) || null, Custodiante: limpaXP(o.CUSTODIAN) || null,
    Categoria: limpaXP(o.CATEGORY) || null, "Público-alvo": pub || null, _publicoDiverge: !!(pubSigla && pubSigla !== tipoInvestidor(o)),
    "ANBIMA (XP)": limpaXP(o.ANBIMADESCRIPTION) || null, "Cotização da aplicação": resumirPrazo(limpaXP(o.INVESTMENTQUOTATION)) || null,
    "Aplicação adicional": numXP(o.MINIMALINVESTMENT), "Resgate mínimo": numXP(o.MINIMALREDEMPTION), "Saldo de permanência": numXP(o.PERMANENCEBALANCE),
    "Tributação": limpaXP(o.TAXATION) || null, IOF: limpaXP(o.IOFRATE) || null, "Taxa perf. máx.": numXP(o.MAXPERFORMANCERATE),
    Objetivo: limpaXP(o.OBJECTIVE) || null, "Política": limpaXP(o.MANAGEMENTPOLICY) || null, _motivoFechado: motivo,
    "Na lista da rede": o.NALISTAREDE == null || o.NALISTAREDE === "" ? null : verdadeiro(o.NALISTAREDE) ? "Sim" : "Não",
    _tags: tags, Clientes: soma("QTDCLIENTES"), "Volume clientes": soma("VOLUMECLIENTES"), _docs: docsXP(o),
    "Tipo XP": o._prev ? "Previdência" : "Fundo de investimento", _prev: !!o._prev,
    ...(o._prev ? { Seguradora: limpaXP(o.PREV_SEGURADORA) || null, "SUSEP PGBL": limpaXP(o.PREV_SUSEP_PGBL) || null, "SUSEP VGBL": limpaXP(o.PREV_SUSEP_VGBL) || null,
      "Política do plano": limpaXP(o.PREV_POLITICA) || null, "RV mín.": numXP(o.PREV_RV_MIN), "RV máx.": numXP(o.PREV_RV_MAX),
      Carregamento: numXP(o.PREV_CARREGAMENTO), "Crédito do resgate": limpaXP(o.PREV_CREDITO) || null } : {}) };
}
// risco da XP pela faixa: baixo verde, médio amarelo, alto vermelho
const faixaRisco = (d) => { const t = String(d || "").toLowerCase(); return t.startsWith("baix") ? "rb" : t.startsWith("m") ? "rm" : t.startsWith("alt") ? "ra" : ""; };
// captação: cadeado aberto (verde) ou fechado (vermelho)
const SVG_CADEADO = { ab: '<path d="M7 11V7a5 5 0 0 1 9.6-2"/>', fe: '<path d="M7 11V7a5 5 0 0 1 10 0v4"/>' };
const cadeado = (v, motivo = "") => { if (!v) return ""; const k = v === "Aberto" ? "ab" : "fe", txt = v === "Aberto" ? "Aberto para aplicação" : `Fechado para aplicação${motivo ? ": " + motivo : ""}`;
  return `<span class="xp-cad ${k}" title="${txt}" role="img" aria-label="${txt}"><svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2" fill="currentColor" stroke="none"/>${SVG_CADEADO[k]}</svg></span>`; };
const resumirPrazo = (t) => (t == null ? t : String(t).replace(/\(\s*dias?\s+[uú]teis\s*\)/gi, "(Úteis)").replace(/\(\s*dias?\s+corridos\s*\)/gi, "(Corridos)"));
// prazo compacto: "D+30 (Corridos)" -> "D30(C)"; o resgate junta cotização e liquidação: "D30(C)+D1(U)"
const prazoCompacto = (t) => { const m = String(t ?? "").match(/D\s*\+\s*(\d+)/i); if (!m) return t ? "…" : "";
  return `${m[1]}${/[uú]teis/i.test(t) ? "(U)" : /corrid/i.test(t) ? "(C)" : ""}`; };
// etiquetas da XP (coluna TAGS, texto no formato do Python): devolve [{ titulo, descricao }]
function lerTags(t) {
  const s = String(t ?? ""); if (!s.trim() || s.trim() === "[]") return [];
  const campo = (bloco, k) => { const m = bloco.match(new RegExp(`['"]${k}['"]\\s*:\\s*(?:'((?:[^'\\\\]|\\\\.)*)'|"((?:[^"\\\\]|\\\\.)*)")`)); return m ? (m[1] ?? m[2]) : ""; };
  const antigas = s.split("}").map((b) => ({ titulo: campo(b, "title"), descricao: campo(b, "description") })).filter((x) => x.titulo);
  if (antigas.length || /['"]title['"]\s*:/.test(s)) return antigas;
  return s.split(/[|;,]/).map((x) => ({ titulo: x.trim(), descricao: "" })).filter((x) => x.titulo);   // planilha nova: só os títulos
}
// nota verde de "dinheiro novo" (exigência de captação nova), com a descrição ao passar o mouse
const dinheiroNovo = (desc) => (desc == null ? "" : `<span class="xp-dn" title="${esc("Dinheiro novo" + (desc ? ": " + desc : ""))}" role="img" aria-label="${esc("Dinheiro novo" + (desc ? ": " + desc : ""))}"><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><rect x="1.5" y="6" width="21" height="12" rx="2" fill="currentColor"/><circle cx="12" cy="12" r="3.2" fill="#fff"/><circle cx="5.5" cy="12" r="1.1" fill="#fff"/><circle cx="18.5" cy="12" r="1.1" fill="#fff"/></svg></span>`);
const pctXP = (v, d = 2) => (v == null ? "" : `${br(v, d)}%`);          // na planilha 0,1 já é 0,1%
const badgeInv = (v) => (v ? `<span class="xp-inv xp-${v.toLowerCase()}" title="${{ IG: "Investidor em geral", IQ: "Investidor qualificado", IP: "Investidor profissional" }[v]}">${v}</span>` : "");
const textoCurto = (v, n = 26) => (v == null ? "" : String(v).length > n ? `<span title="${esc(v)}">${esc(String(v).slice(0, n - 1))}…</span>` : esc(v));
function colunasXP(g = "XP · confidencial", semInternas = false, foraNoResgate = false) {
  const cols = [
    { chave: "XP Nome", nome: "Nome comercial", tipo: "txt", g, html: (v, l) => (l._naXP ? textoCurto(v, 34) + (l._xpOfertas > 1 ? ` <small class="nota" title="${l._xpOfertas} ofertas deste CNPJ na XP">(${l._xpOfertas})</small>` : "") : `<span class="nota">não está na XP</span>`) },
    { chave: "Investidor", nome: "Inv.", centro: true, dica: "Tipo de investidor", tipo: "txt", g, html: badgeInv },
    { chave: "Captação", nome: "Capt.", centro: true, dica: "Captação: aberto ou fechado para aplicação (e dinheiro novo)", tipo: "txt", g, html: (v, l) => cadeado(v, l._motivoFechado) + dinheiroNovo(l._dinheiroNovo) },
    { chave: "Isento", nome: "Isento", centro: true, dica: "Isento de IR para pessoa física", tipo: "txt", g, html: (v) => (v ? `<span class="xp-isento" title="Isento de IR para pessoa física" aria-label="Isento de IR para pessoa física">$</span>` : "") },
    { chave: "Resgate", nome: "Resgate (Dias)", centro: true, dica: "Prazo de resgate: cotização + liquidação (C = corridos, U = úteis)", tipo: "txt", g, crescente: true,
      html: (v, l) => (l._naXP ? `<span class="xp-resg" title="${esc(`Cotização: ${l["Cotização"] || "–"}\nLiquidação: ${l["Liquidação"] || "–"}`)}">${esc(l.Resgate || "")}</span>`
        : foraNoResgate ? `<span class="fora-xp">não está na XP</span>` : ""),
      valor: (l) => { const a = prazoDias(l["Cotização"]), b = prazoDias(l["Liquidação"]); return a == null && b == null ? null : (a || 0) + (b || 0); } },
    { chave: "Classificação XP", nome: "Classificação XP", tipo: "txt", g, html: (v) => textoCurto(v, 30) },
    { chave: "Taxa adm.", nome: "Taxa de adm.", tipo: "num2", g, html: (v) => pctXP(v) },
    { chave: "Taxa perf.", nome: "Taxa de perf.", tipo: "num2", g, html: (v) => pctXP(v, 0) },
    { chave: "ROA", nome: "ROA", tipo: "num2", g, html: (v) => pctXP(v), interno: true },
    { chave: "Risco", nome: "Risco XP", tipo: "int", g, html: (v, l) => (v == null ? "" : `<span class="xp-risco ${faixaRisco(l._riscoDesc)}" title="Risco ${esc(l._riscoDesc || "")}">${br(v, 0)}</span>`) },
    { chave: "Aplicação mín.", nome: "Aplicação mínima", tipo: "valor", g, html: (v) => (v == null ? "" : `R$ ${br(v, v % 1 ? 2 : 0)}`) },
  ];
  return semInternas ? cols.filter((c) => !c.interno) : cols;
}
// gross up: para fundos isentos de IR para pessoa física, a rentabilidade equivalente a um fundo tributado (IR de 15%)
function aplicarGrossUp(l) {
  const r = l["% Acumulado"];
  if (!st.grossUp || !l._isento || typeof r !== "number" || r <= 0) return l;
  const rg = r / (1 - IR_GROSS_UP), out = { ...l, _gu: true, "% Acumulado": rg };
  const aa = l["% Anualizado"];
  if (typeof aa === "number" && aa > -1) { const k = Math.log(1 + aa) / Math.log(1 + r); out["% Anualizado"] = (1 + rg) ** k - 1;
    if (typeof l["CDI +"] === "number") out["CDI +"] = out["% Anualizado"] - (aa - l["CDI +"]); }
  if (typeof l["%CDI"] === "number" && l["%CDI"] !== 0) out["%CDI"] = rg / (r / l["%CDI"]);
  return out;
}
// cotas da XP mais recentes que as da CVM entram no cálculo (aplicadas ao baixar os fundos)
function cotasXP() {
  const m = new Map(), hoje = diaDe(new Date()), base = st.meta ? diaDe(new Date(st.meta.ultimo_dado)) : hoje, limite = Math.min(hoje, base + 10);
  st.xpCotasIgnoradas = [];
  for (const [c, ofs] of st.xp || []) for (const o of ofs) {
    const d = diaXP(o.QUOTADATE), q = numXP(o.QUOTAVALUE);
    if (!d || !(q > 0)) continue;
    if (d > limite) { st.xpCotasIgnoradas.push({ c, nome: o.NAME, d, motivo: d > hoje ? "data no futuro" : "data muito depois da base da CVM" }); continue; }
    if (!m.has(c) || d > m.get(c).d) m.set(c, { d, q, origem: "XP" });
  }
  return m;
}
function avisoCotasIgnoradas() {
  const L = st.xpCotasIgnoradas || [];
  return L.length ? `<br><span class="neg">${L.length} cota${pl(L.length)} da XP ignorada${pl(L.length)} por data impossível: ${L.slice(0, 3).map((x) => `${esc(x.nome || cnpjFmt(x.c))} (${fmtData(x.d)}, ${x.motivo})`).join("; ")}${L.length > 3 ? "…" : ""}.</span>` : "";
}
// fundos que estão na XP mas não na base da CVM do site (ex.: FIDC, FII, FIP, FIAGRO ou fundo novo): entram na lista com aviso
function incluirFundosSoXP() {
  for (const [c] of st.xp || []) {
    if (st.porCnpj.has(c)) continue;
    const o = ofertaXP(c), nome = String(o?.NAME || cnpjFmt(c));
    const f = { CNPJ: c, NOME: nome, CLASSIFICACAO_CVM: o?.CLASSIFICATIONCVM || null, CLASSIFICACAO_ANBIMA: null, GESTOR: null, _busca: nome.toUpperCase(), _dia: null, _soXP: true };
    st.lista.push(f); st.porCnpj.set(c, f);
  }
}
function removerFundosSoXP() {
  const so = new Set(st.lista.filter((f) => f._soXP).map((f) => f.CNPJ)); if (!so.size) return;
  st.lista = st.lista.filter((f) => !f._soXP); for (const c of so) st.porCnpj.delete(c);
  st.sel = st.sel.filter((c) => !so.has(c)); atualizarSidebar();
}
async function baixarPlanilhaXP() {
  if (!st.xp) return;
  const b = $("#equipeBaixar"); b.disabled = true; b.textContent = "Gerando…";
  try {
    await carregarLib("excel");
    const wb = new window.ExcelJS.Workbook(), ws = wb.addWorksheet("Fundos XP", { views: [{ state: "frozen", xSplit: 2, ySplit: 1 }] });
    ws.columns = [{ header: "CNPJ", width: 20 }, ...st.xpCols.map((c) => ({ header: c, width: c === "NAME" ? 44 : Math.min(30, Math.max(12, c.length + 2)) }))];
    for (const [c, ofs] of st.xp) for (const o of ofs) ws.addRow([cnpjFmt(c), ...st.xpCols.map((k) => o[k])]);
    const cab = ws.getRow(1); cab.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cab.eachCell((x) => { x.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2B2C78" } }; });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: st.xpCols.length + 1 } };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = `fundos_xp_${new Date().toISOString().slice(0, 10)}.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  } catch (e) { avisoSel(`<span class="neg">Não foi possível gerar a planilha: ${esc(e.message || e)}</span>`); }
  finally { b.disabled = false; b.textContent = "Planilha XP"; }
}
document.addEventListener("click", (e) => { if (e.target.id === "equipeBaixar") baixarPlanilhaXP(); });
document.addEventListener("change", (e) => { if (e.target.id === "grossUp") { st.grossUp = e.target.checked; redesenharMantendo($("#tabMetricas"), renderMetricas); } });
// ao entrar ou sair: aplica as cotas, mostra/esconde as colunas e avisa se é preciso recalcular
function aplicarDadosEquipe() {
  st._xpMemo = null;
  for (const f of st.lista) { f._buscaBase ??= f._busca; const n = st.xp && ofertaXP(f.CNPJ)?.NAME; f._busca = n ? `${f._buscaBase} ${String(n).toUpperCase()}` : f._buscaBase;
    delete f._buscaSA; delete f._buscaN; }                    // as chaves de busca sem acento são refeitas com o nome da XP
  D.definirCotasExtras(st.xp ? cotasXP() : null);
  $("#guBox").hidden = !st.xp; if (!st.xp) { st.grossUp = false; $("#grossUp").checked = false; }
  if (st.ctx) renderMetricas();
  if (st.rk?.lista.length) renderRkTabela();
  if (st.xp && st.paginaEsperando === "xp" && st.pagina === "analise") mostrarPagina("xp", { rolar: false });   // atualizou a página estando na XP
  if (st.res && st.xp) avisoSel(`<span class="ok">Dados da equipe carregados.</span> Clique em <b>Calcular</b> para usar as cotas da XP mais recentes que as da CVM.` + avisoCotasIgnoradas());
}

// coluna "Link Hub": abre a página do fundo no Hub da XP numa nova aba
const URL_HUB = (id) => `https://hub.xpi.com.br/new/fundos-de-investimento#/${id}/detalhes`;
const colunaHub = () => ({ chave: "_hubId", nome: "Link Hub", tipo: "txt", ord: false, g: "XP", centro: true,
  html: (v, l) => (v ? `<a class="hub-link" href="${URL_HUB(v)}" target="_blank" rel="noopener noreferrer" title="Abrir no Hub XP (nova aba)" aria-label="Abrir ${esc(l.Fundo || "")} no Hub XP">↗ Hub</a>`
    : `<span class="nota" title="${l._naXP ? "Sem o ID da XP: o Apps Script precisa estar na versão " + VERSAO_MIN_EQUIPE + " ou mais nova" : "Fundo fora da XP"}">–</span>`) });

// ---------- enviar fundos de uma página para outra (análise, ranking ou carteira), sem buscar de novo
// origem: "analise" (também na página XP, que mostra a mesma análise), "rk" (o ranking aberto) ou "cart"; o destino se escolhe no topo da janela
// modo: o destino já tem fundos → "add" junta os enviados aos que já estão lá; "sub" troca tudo (o padrão de cada destino é o de antes)
const env = { origem: null, destino: null, lista: [], marcados: new Set(), modo: { analise: "sub", cart: "add", rk: "sub" }, modelo: null };
// o que já existe no destino (para a escolha Adicionar / Substituir)
function jaNoDestino(dest) {
  if (dest === "analise") return { n: st.sel.length, txt: `A análise já tem ${st.sel.length} fundo${pl(st.sel.length)} selecionado${pl(st.sel.length)}` };
  if (dest === "cart") return { n: st.cart.itens.length, txt: `A carteira já tem ${st.cart.itens.length} ativo${pl(st.cart.itens.length)}` };
  const R = st.rk?.lista.find((x) => x._env), n = R ? R.def.cnpjs.length : 0;
  return { n, cnpjs: R ? R.def.cnpjs : [], txt: `O ranking “${NOME_RK_ENV}” já tem ${n} fundo${pl(n)}` };
}
const modoEnv = (dest) => (jaNoDestino(dest).n ? env.modo[dest] : "sub");
const DESTINOS_ENV = { analise: "Para a análise", rk: "Para um ranking", cart: "Para a carteira" };
const NOME_RK_ENV = "⚡ Fundos enviados";
async function abrirEnviar(origem) {
  env.origem = origem;
  if (origem === "rk") {
    const R = rkAtivo(); if (!R) return;
    env.titulo = `do ranking ${R.nome}`; env.periodo = `nas métricas do ranking, de ${R.M.periodo.toLowerCase()}`;
    env.lista = R.ordem.map((x) => ({ c: x.id, nome: x.l.cad.NOME, pos: x.pos, classif: x.l.cad.CLASSIFICACAO_CVM, rentAA: x.l.r["% Anualizado"], vol: x.l.r.Volatilidade,
      rk: { total: x.total, perf: x.grupos.Performance, cons: x.grupos["Consistência"], risco: x.grupos.Risco } }));
  } else if (origem === "cart") {
    const R = st.cartRes, cad = (c) => st.porCnpj.get(c) || {};
    env.titulo = "da carteira"; env.periodo = R ? `na carteira, de ${fmtData(R.d0)} a ${fmtData(R.dN)}` : "na carteira (ainda não calculada)";
    env.lista = st.cart.itens.filter((it) => it.tipo === "f").map((it) => { const k = R ? R.validos.indexOf(it) : -1;
      return { c: it.v, nome: cad(it.v).NOME || nomeItem(it), classif: cad(it.v).CLASSIFICACAO_CVM, rentAA: R?.eA[k]?.anual, vol: R?.eA[k]?.vol }; });
  } else {
    const porC = new Map((st.ctx?.dados.linhas || []).map((l) => [l._c, l]));
    env.titulo = "da análise"; env.periodo = `no período ${st.perAtivo || ""}`;
    env.lista = !st.res ? [] : st.res.sel.filter((c) => st.res.fundos.get(c)).map((c) => { const l = porC.get(c), cad = st.porCnpj.get(c) || {};
      return { c, nome: cad.NOME || cnpjFmt(c), classif: cad.CLASSIFICACAO_CVM, rentAA: l?.["% Anualizado"], vol: l?.Volatilidade }; });
  }
  if (!env.lista.length) { await avisar("Nenhum fundo para enviar", origem === "cart" ? "A carteira ainda não tem fundos." : "Calcule os fundos primeiro."); return; }
  if (!env.destino || env.destino === origem) env.destino = Object.keys(DESTINOS_ENV).find((d) => d !== origem);
  env.marcados = new Set(env.lista.map((x) => x.c));          // começa com todos: o caso comum é trocar de tipo de análise com os mesmos fundos
  if (!modelos()[env.modelo]) env.modelo = modelos()[st.rkXPModelo] ? st.rkXPModelo : "MM";
  $("#envIr").checked = true;
  renderEnviar(); $("#dlgEnviar").showModal();
}
// prazo de resgate em uma linha: "D+30 / D+2" (cotização / liquidação), com o texto completo ao passar o mouse
const prazoCurto = (t) => { const m = String(t ?? "").match(/D\s*\+\s*(\d+)/i); return m ? `D+${m[1]}` : t ? "…" : ""; };
function renderEnviar() {
  const dest = env.destino, rk = env.origem === "rk", xp = !!st.xp, ja = jaNoDestino(dest), add = modoEnv(dest) === "add";
  const naCart = new Set(st.cart.itens.filter((it) => it.tipo === "f").map((it) => it.v)), bloq = (c) => dest === "cart" && add && naCart.has(c);
  const n = [...env.marcados].filter((c) => !bloq(c)).length, nf = (k) => `${k} fundo${pl(k)}`;
  const nRk = add ? new Set([...ja.cnpjs || [], ...env.marcados]).size : n;           // fundos do ranking depois de enviar
  $("#envDest").innerHTML = Object.entries(DESTINOS_ENV).filter(([d]) => d !== env.origem)
    .map(([d, rot]) => `<button type="button" data-env-dest="${d}" aria-pressed="${d === dest}">${rot}</button>`).join("");
  const M = modeloDe(env.modelo);
  $("#envInfo").innerHTML = dest === "cart"
    ? `Marque os fundos ${esc(env.titulo)} que vão para a carteira (rentabilidade e volatilidade ${esc(env.periodo)}). ` +
      (!ja.n ? "A carteira está vazia: os fundos enviados entram com pesos iguais." : add ? "Os novos entram com peso 0 (defina os pesos depois ou use “Pesos iguais”); os que já estão nela ficam marcados como “na carteira”."
        : "Os ativos de agora <b>saem</b> e os enviados entram com pesos iguais.")
    : dest === "analise"
    ? `Marque os fundos ${esc(env.titulo)} que vão para a análise (rentabilidade e volatilidade ${esc(env.periodo)}). Eles são calculados no período escolhido na lateral` +
      (!ja.n ? "." : add ? ` junto com os ${nf(ja.n)} que já estão selecionados.` : ` e <b>substituem</b> os ${nf(ja.n)} selecionados na análise.`)
    : `Marque os fundos ${esc(env.titulo)} para calcular um ranking com eles (pelo menos 2) e escolha o tipo de cálculo: as métricas, os pesos e o período. ` +
      `O ranking “${esc(NOME_RK_ENV)}” é temporário (não fica salvo); para guardá-lo, use <b>Montar rankings</b>.` +
      (ja.n && add ? ` Os enviados entram junto com os ${nf(ja.n)} que ele já tem.` : "");
  // o destino já tem fundos: adicionar aos de lá ou substituir (como em Grupos)
  const modoHTML = ja.n ? `<span class="env-modo"><span class="nota">${esc(ja.txt)}:</span><span class="pilulas mini seg-ouro" role="group" aria-label="O que fazer com o que já está lá">` +
    `<button type="button" data-env-modo="add" aria-pressed="${add}">${ico("mais")}Adicionar</button><button type="button" data-env-modo="sub" aria-pressed="${!add}">Substituir</button></span></span>` : "";
  $("#envOpcoes").innerHTML = modoHTML + (dest === "rk" ? `<label class="ordem">Tipo de cálculo <select id="envModelo">${Object.entries(modelos()).map(([k, X]) => `<option value="${esc(k)}"${k === env.modelo ? " selected" : ""}>${esc(X.nome)}</option>`).join("")}</select></label>
      <span class="nota">${esc(M.periodo)} · ${Object.keys(M.pesos).map((k) => `${esc(metricaRank(k)?.nome || k)} ${Math.abs(M.pesos[k])}%`).join(" · ")}</span>` : "");
  // colunas pequenas com largura fixa; o nome ocupa o que sobrar (a tabela nunca passa da largura da janela)
  // [chave, largura, título curto, título completo (ao passar o mouse)]
  const cols = [["sel", 30, ""], ...(rk ? [["pos", 42, "Pos.", "Posição no ranking"]] : []), ["nome", null, "Fundo"], ["classif", 96, "Classificação", "Classificação CVM"],
    ["rent", 68, "Rent. a.a.", "Rentabilidade ao ano"], ["vol", 60, "Volat.", "Volatilidade ao ano"],
    ...(rk ? [["tot", 52, "Pont.", "Pontuação no ranking (0 a 100)"], ["perf", 48, "Perf.", "Pontos de Performance"], ["cons", 52, "Cons.", "Pontos de Consistência"], ["risco", 48, "Risco", "Pontos de Risco"]] : []),
    ...(xp ? [["inv", 54, "Invest.", "Tipo de investidor"], ["cap", 42, "Capt.", "Captação: aberto ou fechado para aplicação"], ["resg", 96, "Resgate", "Prazo de resgate: cotização + liquidação (C = dias corridos, U = dias úteis)"],
      ["roa", 52, "ROA", "ROA"], ["rxp", 50, "Risco XP", "Risco XP"]] : [])];
  const minimo = cols.reduce((s2, [, w]) => s2 + (w || 150), 0);     // abaixo disso (tela muito estreita) a lista rola para o lado
  const n1 = (v) => (typeof v === "number" ? br(v, 1) : "");
  $("#envLista").innerHTML = `<table class="tb env-tab" style="min-width:${minimo}px"><colgroup>${cols.map(([, w]) => `<col${w ? ` style="width:${w}px"` : ""}>`).join("")}</colgroup>
    <thead><tr>${cols.map(([k, , t, compl]) => `<th class="${k === "nome" ? "t env-fundo" : k === "classif" ? "t" : ""}"${compl ? ` title="${compl}"` : ""}>${k === "sel" ? '<span class="sr-only">Enviar</span>' : `<span class="th-txt">${t}</span>`}</th>`).join("")}</tr></thead><tbody>${env.lista.map((x) => {
    const ja = bloq(x.c), on = ja || env.marcados.has(x.c), q = xp ? camposXP(x.c) : null;
    const cel = {
      sel: `<td><input type="checkbox" ${on ? "checked" : ""} ${ja ? "disabled" : ""} aria-label="Enviar ${esc(x.nome)}" tabindex="-1"></td>`,
      pos: `<td>${posHTML(x.pos)}</td>`,
      nome: `<td class="t env-nome env-fundo" title="${esc(x.nome)} · ${cnpjFmt(x.c)}${ja ? " · já está na carteira" : ""}">${ja ? '<span class="env-ja">na carteira</span>' : ""}` +
        `<span class="lk-fundo" data-pf="${x.c}" tabindex="0" role="button" title="Abrir o painel do fundo">${esc(x.nome)}</span></td>`,
      classif: `<td class="t env-nome" title="${esc(x.classif || "")}">${esc(x.classif || "")}</td>`,
      rent: `<td style="${corSinal(x.rentAA)}">${typeof x.rentAA === "number" ? brPct(x.rentAA) : ""}</td>`,
      vol: `<td>${typeof x.vol === "number" ? brPct(x.vol) : ""}</td>`,
      tot: `<td><b>${n1(x.rk?.total)}</b></td>`, perf: `<td>${n1(x.rk?.perf)}</td>`, cons: `<td>${n1(x.rk?.cons)}</td>`, risco: `<td>${n1(x.rk?.risco)}</td>`,
      inv: `<td>${q?._naXP ? badgeInv(q.Investidor) : ""}</td>`, cap: `<td>${q?._naXP ? cadeado(q["Captação"], q._motivoFechado) + dinheiroNovo(q._dinheiroNovo) : ""}</td>`,
      resg: `<td title="${q?._naXP ? esc(`Cotização: ${q["Cotização"] || "–"}\nLiquidação: ${q["Liquidação"] || "–"}`) : ""}">${q?._naXP ? esc(q.Resgate || "") : ""}</td>`,
      roa: `<td>${q?._naXP && q.ROA != null ? pctXP(q.ROA) : ""}</td>`,
      rxp: `<td>${q?._naXP && q.Risco != null ? `<span class="xp-risco ${faixaRisco(q._riscoDesc)}" title="Risco ${esc(q._riscoDesc || "")}">${br(q.Risco, 0)}</span>` : ""}</td>`,
    };
    const XPK = new Set(["inv", "cap", "resg", "roa", "rxp"]), foraXP = xp && !q?._naXP;
    const tds = cols.filter(([k]) => !(foraXP && XPK.has(k))).map(([k]) => cel[k]).join("") + (foraXP ? `<td colspan="5" class="env-fora">não está na XP</td>` : "");
    return `<tr class="linha-f${on ? " marcado" : ""}${ja ? " env-bloq" : ""}" data-env="${x.c}" ${ja ? "" : 'tabindex="0"'}>${tds}</tr>`; }).join("")}</tbody></table>`;
  $("#envIrTxt").textContent = { analise: "Abrir a análise depois de enviar", rk: "Abrir o ranking depois de calcular", cart: "Abrir a carteira depois de enviar" }[dest];
  $("#envOk").textContent = dest === "rk" ? `Calcular o ranking com ${nf(nRk)}` : dest === "analise" ? `Calcular ${nf(add ? new Set([...st.sel, ...env.marcados]).size : n)} na análise`
    : add || !ja.n ? `Enviar ${nf(n)}` : `Substituir por ${nf(n)}`;
  $("#envOk").disabled = !n || (dest === "rk" && nRk < 2);
}
async function enviar() {
  const dest = env.destino, ir = $("#envIr").checked;
  if (dest === "cart") return enviarParaCarteira();
  const add = modoEnv(dest) === "add", ja = jaNoDestino(dest);
  let lista = env.lista.map((x) => x.c).filter((c) => env.marcados.has(c));            // na ordem da lista de origem
  if (dest === "rk" && add) lista = [...new Set([...ja.cnpjs, ...lista])];               // junta aos que o ranking enviado já tem
  if (lista.length < (dest === "rk" ? 2 : 1)) return;
  $("#dlgEnviar").close();
  if (dest === "analise") {
    if (!add) st.sel = [];
    adicionar(lista); atualizarXPSelInfo();
    if (ir) mostrarPagina("analise");
    await calcular();
  } else {
    st.rkXPModelo = env.modelo;
    const R = await calcularRankingTemp(lista, env.modelo, NOME_RK_ENV, "_env");
    if (R && ir) mostrarPagina("rankings");
  }
}
function enviarParaCarteira() {
  if (modoEnv("cart") === "sub" && env.lista.some((x) => env.marcados.has(x.c))) st.cart.itens = [];   // substituir: a carteira fica só com os enviados
  const naCart = new Set(st.cart.itens.filter((it) => it.tipo === "f").map((it) => it.v));
  const novos = env.lista.map((x) => x.c).filter((c) => env.marcados.has(c) && !naCart.has(c)); if (!novos.length) return;
  const vazia = !st.cart.itens.length;
  for (const c of novos) st.cart.itens.push({ tipo: "f", v: c, peso: 0 });
  if (vazia) st.cart.itens.forEach((it) => (it.peso = Math.round(10000 / st.cart.itens.length) / 100));
  salvarCart(); $("#dlgEnviar").close();
  renderCarteira();
  $("#cartAviso").innerHTML = `<span class="ok">${novos.length} fundo${pl(novos.length)} enviado${pl(novos.length)} ${esc(env.titulo)}.</span>` + (vazia ? " Pesos iguais aplicados." : " Entraram com peso 0: defina os pesos ou use “Pesos iguais”.");
  if ($("#envIr").checked) mostrarPagina("carteira");
  else avisoSel(`<span class="ok">${novos.length} fundo${pl(novos.length)} enviado${pl(novos.length)} para a carteira.</span> <button class="link" type="button" data-ir-carteira>Abrir a carteira</button>`);
}
document.addEventListener("click", (e) => {
  const t = e.target;
  const b = t.closest?.("[data-enviar]"); if (b) return abrirEnviar(b.dataset.enviar);
  const d = t.closest?.("[data-env-dest]"); if (d) { env.destino = d.dataset.envDest; return renderEnviar(); }
  const md = t.closest?.("[data-env-modo]"); if (md) { env.modo[env.destino] = md.dataset.envModo; return renderEnviar(); }
  if (t.id === "envOk") return enviar();
  if (t.closest?.("[data-ir-carteira]")) return mostrarPagina("carteira");
  if (t.id === "envTodos" || t.id === "envNenhum") { env.marcados = t.id === "envTodos" ? new Set(env.lista.map((x) => x.c)) : new Set(); return renderEnviar(); }
  const tr = t.closest?.("#envLista tr[data-env]");
  if (tr && !tr.classList.contains("env-bloq") && !arrasto.recente) { const c = tr.dataset.env; env.marcados.has(c) ? env.marcados.delete(c) : env.marcados.add(c); renderEnviar(); }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "envModelo") { env.modelo = e.target.value; renderEnviar(); }
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.("#envLista tr[data-env]")) { e.preventDefault(); e.target.click(); }
});
// posição do fundo nos rankings calculados (coluna da tabela de pesos da carteira)
function rankingsDoFundo(c) {
  const out = [];
  for (const R of st.rk?.lista || []) { const x = R.ordem.find((o) => o.id === c); if (x) out.push(`${posHTML(x.pos)} <span class="nota">${esc(R.nome)}</span>`); }
  return out.join("<br>");
}

// colunas da XP para os relatórios (com login): os valores em % da planilha (0,4 = 0,4%) viram percentual de verdade
function colunasXPRel() {
  if (!st.xp) return [];
  const pct = (v) => (typeof v === "number" ? v / 100 : null);
  return [
    { nome: "Nome comercial (XP)", tipo: "txt", v: (q) => q["XP Nome"] ?? "" }, { nome: "Investidor", tipo: "txt", sim: "inv", v: (q) => q.Investidor ?? "" },
    { nome: "Captação", tipo: "txt", sim: "capt", v: (q) => q["Captação"] ?? "" },
    { nome: "Dinheiro novo", tipo: "txt", sim: "simNao", v: (q) => (q._dinheiroNovo == null ? "Não" : q._dinheiroNovo ? `Sim: ${q._dinheiroNovo}` : "Sim") },
    { nome: "Isento de IR (PF)", tipo: "txt", sim: "simNao", v: (q) => (q.Isento ? "Sim" : "Não") },
    { nome: "Cotização do resgate", tipo: "txt", v: (q) => q["Cotização"] ?? "" }, { nome: "Liquidação do resgate", tipo: "txt", v: (q) => q["Liquidação"] ?? "" },
    { nome: "Classificação XP", tipo: "txt", v: (q) => q["Classificação XP"] ?? "" }, { nome: "Taxa de adm.", tipo: "pct", v: (q) => pct(q["Taxa adm."]) },
    { nome: "Taxa de perf.", tipo: "pct", v: (q) => pct(q["Taxa perf."]) }, { nome: "ROA", tipo: "pct", v: (q) => pct(q.ROA) },
    { nome: "Risco XP", tipo: "int", sim: "risco", v: (q) => q.Risco ?? null }, { nome: "Aplicação mínima", tipo: "valor", v: (q) => q["Aplicação mín."] ?? null },
    { nome: "Tipo (XP)", tipo: "txt", v: (q) => q["Tipo XP"] ?? "" }, { nome: "Seguradora (previdência)", tipo: "txt", v: (q) => q.Seguradora ?? "" },
    { nome: "SUSEP PGBL", tipo: "txt", v: (q) => q["SUSEP PGBL"] ?? "" }, { nome: "SUSEP VGBL", tipo: "txt", v: (q) => q["SUSEP VGBL"] ?? "" },
    { nome: "Categoria XP", tipo: "txt", v: (q) => q.Categoria ?? "" }, { nome: "Gestora (XP)", tipo: "txt", v: (q) => q.Gestora ?? "" },
    { nome: "Público-alvo (XP)", tipo: "txt", v: (q) => q["Público-alvo"] ?? "" }, { nome: "Tributação", tipo: "txt", v: (q) => q["Tributação"] ?? "" },
    { nome: "Cotização da aplicação", tipo: "txt", v: (q) => q["Cotização da aplicação"] ?? "" }, { nome: "Movimentação mínima", tipo: "valor", v: (q) => q["Aplicação adicional"] ?? null },
    { nome: "Resgate mínimo", tipo: "valor", v: (q) => q["Resgate mínimo"] ?? null }, { nome: "Saldo mínimo de permanência", tipo: "valor", v: (q) => q["Saldo de permanência"] ?? null },
    { nome: "Taxa de perf. máxima", tipo: "pct", v: (q) => (typeof q["Taxa perf. máx."] === "number" ? q["Taxa perf. máx."] / 100 : null) },
    { nome: "Etiquetas", tipo: "txt", v: (q) => (q._tags || []).join(" | ") }, { nome: "Motivo do fechamento", tipo: "txt", v: (q) => q._motivoFechado || "" },
    { nome: "Clientes no fundo", tipo: "int", v: (q) => q.Clientes ?? null }, { nome: "Volume dos clientes (R$)", tipo: "valor", v: (q) => q["Volume clientes"] ?? null },
    { nome: "Link Hub", tipo: "txt", soExcel: true, v: (q) => (q._hubId ? URL_HUB(q._hubId) : "") },
    { nome: "Regulamento", tipo: "txt", soExcel: true, v: (q) => q._docs?.find((d) => d.rot === "Regulamento")?.url || "" },
    { nome: "Lâmina", tipo: "txt", soExcel: true, v: (q) => q._docs?.find((d) => d.rot === "Lâmina")?.url || "" },
  ];
}
// acrescenta as colunas da XP a uma tabela do relatório; cnpjDe(i) dá o CNPJ da linha i (ou null para linhas sem fundo, como a carteira)
function anexarXPRel(t, cnpjDe) {
  const cols = colunasXPRel(); if (!cols.length) return t;
  const qs = t.linhas.map((_, i) => { const c = cnpjDe(i); return c ? camposXP(c) : {}; });
  return { ...t, colunas: [...t.colunas, ...cols.map(({ nome, tipo, soExcel, sim }) => ({ nome, tipo, soExcel, sim }))], xpQ: qs,
    linhas: t.linhas.map((l, i) => [...l, ...cols.map((k) => (qs[i]._naXP ? k.v(qs[i]) : ""))]) };
}
// PDF e PNG não levam colunas marcadas como "só Excel" (ex.: o link do Hub, longo demais para a página)
function semColunasSoExcel(partes) {
  return partes.map((p) => ({ ...p, blocos: p.blocos.map((b) => {
    if (b.tipo !== "tabela" || !b.colunas.some((c) => c.soExcel)) return b;
    const manter = b.colunas.map((c, j) => (c.soExcel ? -1 : j)).filter((j) => j >= 0);
    return { ...b, colunas: manter.map((j) => b.colunas[j]), linhas: b.linhas.map((l) => manter.map((j) => l[j])), nomeCol: Math.max(0, manter.indexOf(b.nomeCol ?? 0)),
      pdfCompacto: b.pdfCompacto && Object.fromEntries(Object.entries(b.pdfCompacto).map(([i, w]) => [manter.indexOf(Number(i)), w]).filter(([i]) => i >= 0)) };
  }) }));
}

// classificação única: a da XP primeiro, senão a ANBIMA, senão a CVM; ao passar o mouse, as três
// (lê dos campos "Classificação XP" + "Classificação ANBIMA"/"Classificação CVM" ou anbima/cvm, conforme a tabela)
function colunaClassif(g) {
  return { chave: "_classif", nome: "Classificação", tipo: "txt", g,
    html: (v, l) => { const an = l["Classificação ANBIMA"] ?? l.anbima, cv = l["Classificação CVM"] ?? l.cvm;
      return `<span class="xp-classif" title="${esc(`${st.xp ? `XP: ${l["Classificação XP"] || "–"}\n` : ""}ANBIMA: ${an || "–"}\nCVM: ${cv || "–"}`)}">${esc(v || "")}</span>`; } };
}
// captação (aberto/fechado) como coluna fixa sem título visível, entre o Link Hub e o fundo
const colunaCadeado = () => ({ chave: "Captação", nome: "Capt.", centro: true, dica: "Captação: aberto ou fechado para aplicação (e dinheiro novo)", tipo: "txt", g: "XP",
  titulo: () => "", html: (v, l) => cadeado(v, l._motivoFechado) + dinheiroNovo(l._dinheiroNovo) });

// ---------- painel do fundo: clique numa linha da tabela de métricas
// todas as métricas do período ativo, separadas por tipo, com o cadastro, os dados da XP (com login) e dois minigráficos
const PF_SECOES = [
  ["Cadastro", (g, n) => ["Fundo", "Cadastro", "Data", "Cotas", "Captação", "Objetivo"].includes(g) && n !== "Fundo"],
  ["Performance", (g, n) => (g === "Rentabilidade" && n !== "% de dias acima do CDI") || n === "IBOV +"],
  ["Risco", (g, n) => ["VaR", "Risco", "MDD", "Outras"].includes(g) || n === "Beta"],
  ["Consistência", (g, n) => g === "Underwater" || n === "% de dias acima do CDI" || n === "% de dias acima do IBOV"],
];
// métricas que não são ganho nem perda ficam sem cor (verde/vermelho só para retorno, quedas e VaR)
const PF_SEM_COR = new Set(["Volatilidade", "% de dias acima do CDI", "% de dias acima do IBOV", "Índice de Dor", "% recuperado até hoje"]);
function valorPF(t, v, nome = "") {
  if (v == null || v === "" || (typeof v === "number" && !Number.isFinite(v))) return "–";
  if (t === "valor") return `R$ ${br(v / 1e6, 1)} mi`;
  if (t === "pct") return `<span style="${PF_SEM_COR.has(nome) ? "" : corSinal(v)}">${esc(brPct(v))}</span>`;
  if (nome === "CNPJ") return `<span class="nowrap">${esc(v)}</span>`;
  return esc(FMT[t] ? FMT[t](v) : v);
}
// minigráfico em SVG: séries [{ nome, cor, d, v, area, tracejado }] com valores em fração (0,05 = 5%)
function grafPF(series, { titulo, h = 170 } = {}) {
  // as séries de cotas vêm em arrays tipados (Float64Array/Int32Array): .map() deles só devolve números e flatMap não os abre
  series = series.map((x) => ({ ...x, d: Array.from(x.d), v: Array.from(x.v) })).filter((x) => x.d.length > 1);
  if (!series.length) return "";
  const W = 560, H = h, m = { l: 46, r: 10, t: 10, b: 22 };
  const todos = series.flatMap((s) => s.v.filter(Number.isFinite)); if (!todos.length) return "";
  let lo = Math.min(0, ...todos), hi = Math.max(0, ...todos); if (hi - lo < 1e-9) hi = lo + 0.01;
  const d0 = Math.min(...series.map((s) => s.d[0])), d1 = Math.max(...series.map((s) => s.d[s.d.length - 1]));
  const X = (d) => m.l + ((d - d0) / Math.max(1, d1 - d0)) * (W - m.l - m.r), Y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b);
  const linha = (s) => { const pts = s.d.map((d, i) => (Number.isFinite(s.v[i]) ? `${X(d).toFixed(1)},${Y(s.v[i]).toFixed(1)}` : null)).filter(Boolean);
    return (s.area ? `<polygon points="${X(s.d[0]).toFixed(1)},${Y(0).toFixed(1)} ${pts.join(" ")} ${X(s.d[s.d.length - 1]).toFixed(1)},${Y(0).toFixed(1)}" fill="${s.cor}" opacity=".15"/>` : "") +
      `<polyline points="${pts.join(" ")}" fill="none" stroke="${s.cor}" stroke-width="${s.tracejado ? 1.6 : 2}"${s.tracejado ? ' stroke-dasharray="5 4"' : ""} stroke-linejoin="round"/>`; };
  const marcas = [hi, (hi + lo) / 2, lo].map((v) => `<text x="${m.l - 6}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${esc(brPct(v, 1))}</text>`).join("");
  return `<figure class="pf-graf"><figcaption>${esc(titulo)}${series.length > 1 ? `<span class="pf-leg">${series.map((s) => `<i style="background:${s.cor}"></i>${esc(s.nome)}`).join(" ")}</span>` : ""}</figcaption>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(titulo)}"><line x1="${m.l}" x2="${W - m.r}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" class="pf-zero"/>${marcas}
    <text x="${m.l}" y="${H - 5}">${esc(fmtData(d0))}</text><text x="${W - m.r}" y="${H - 5}" text-anchor="end">${esc(fmtData(d1))}</text>${series.map(linha).join("")}</svg></figure>`;
}
// de onde vêm as métricas: da análise (o período pedido ou o ativo), do ranking (período do ranking) ou da carteira (período da carteira)
function fontePainel(c, onde, per = null) {
  const cad = st.porCnpj.get(c) || {};
  if (onde === "rk") {
    for (const R of [rkAtivo(), ...(st.rk?.lista || [])].filter(Boolean)) {
      const x = R.ordem.find((o) => o.id === c); if (!x) continue;
      // pré-calculado: só as métricas do ranking vieram prontas; as demais saem das cotas do fundo, com a mesma data final
      const f0 = st.rk.fundos.get(c);
      if (R._pre && f0 && !x.l.rTodas) x.l.rTodas = calcularFundo(f0, st.idx.ibov, R.M.periodo, Number($("#peso").value) / 100, { fimComum: R.fim, ...opcPeso() });
      const r = x.l.rTodas || x.l.r;
      return { l: { Fundo: cad.NOME, CNPJ: cnpjFmt(c), ...r }, f: st.rk.fundos.get(c), dIni: r["Data Inicial"], dFim: r["Data Final"],
        rotulo: `Ranking ${R.nome} · ${R.M.periodo.toLowerCase()}`, extra: `${x.pos}º lugar · pontuação ${br(x.total, 1)} (Performance ${br(x.grupos.Performance, 1)} · Consistência ${br(x.grupos["Consistência"], 1)} · Risco ${br(x.grupos.Risco, 1)})` };
    }
  }
  if (onde === "cart" && st.cartRes) {
    const l = st.cartRes.metricas?.linhas.find((x) => x?._c === c);
    if (l) return { l: { CNPJ: cnpjFmt(c), ...l, Fundo: cad.NOME || l.Fundo }, f: fundoCart(c), dIni: st.cartRes.d0, dFim: st.cartRes.dN, rotulo: "Período da carteira" };
  }
  // outro período calculado na análise (botões do painel): as métricas e as datas desse período
  if (per && per !== st.perAtivo && st.res?.periodos[per]) {
    const l = st.res.periodos[per].linhas.find((x) => x._c === c);
    if (l) return { l, f: st.res.fundos.get(c), dIni: l["Data Inicial"], dFim: l["Data Final"], rotulo: rotPer(per), per };
  }
  const l = st.ctx?.dados.linhas.find((x) => x._c === c);
  if (l) return { l, f: st.res?.fundos.get(c), dIni: st.ctx.dIni, dFim: st.ctx.dFim, rotulo: rotPer(st.perAtivo), per: st.perAtivo };
  // fundo carregado mas fora da análise: últimos 12 meses até a cota mais recente
  const f = fundoCart(c) || st.fundosPainel?.get(c); if (!f?.d.length) return null;
  const r = calcularFundo(f, st.idx.ibov, "12 Meses", Number($("#peso").value) / 100, { fimComum: f.d[f.d.length - 1], ...opcPeso() });
  return r && { l: { Fundo: cad.NOME, CNPJ: cnpjFmt(c), ...r }, f, dIni: r["Data Inicial"], dFim: r["Data Final"], rotulo: "Últimos 12 meses" };
}
// faixa "Período" no topo do painel: com mais de um período calculado na análise, um botão para cada; senão, o rótulo do período
function barraPerPF(c, fonte) {
  const pers = fonte.per && st.res ? Object.keys(st.res.periodos) : [];
  const tem = (p) => st.res.periodos[p].linhas.some((x) => x._c === c);
  return `<div class="pf-per"><span class="pf-per-rot">Período</span>` + (pers.length > 1
    ? `<span class="pilulas mini seg-ouro" role="group" aria-label="Período das métricas do painel">${pers.map((p) => `<button type="button" data-pf-per="${esc(p)}" aria-pressed="${p === fonte.per}"` +
      `${tem(p) ? "" : ' disabled title="Sem cotas neste período"'}>${esc(rotPer(p))}</button>`).join("")}</span>`
    : `<span class="pf-per-tag">${esc(fonte.rotulo)}</span>`) + `<span class="nota">${esc(fmtData(fonte.dIni))} a ${esc(fmtData(fonte.dFim))}</span></div>`;
}
function abrirPainelFundo(c, onde = "analise", per = null) {
  if (onde === "rk" && st.rk && !st.rk.fundos.has(c) && st.rk.lista.some((R) => R._pre && R.ordem.some((x) => x.id === c))) {
    garantirCotasRk([c]).then(() => { if (st.rk?.fundos.has(c)) abrirPainelFundo(c, onde, per); }); return;
  }
  const fonte = fontePainel(c, onde, per); if (!fonte) return;
  st.pf = { c, onde };
  const { l, f } = fonte, cad = st.porCnpj.get(c) || {}, q = st.xp ? camposXP(c) : {};
  const nomeXP = q["XP Nome"] ? String(q["XP Nome"]).toLocaleUpperCase("pt-BR") : null, cnpjTxt = l.CNPJ || cnpjFmt(c);
  $("#pfTit").textContent = nomeXP || l.Fundo;
  $("#pfCnpj").innerHTML = `CNPJ ${esc(cnpjTxt)}${botaoCopiar(cnpjTxt, "o CNPJ")}`;
  $("#pfCopiar").innerHTML = botaoCopiar(nomeXP || l.Fundo, "o nome");
  $("#pfHubTopo").innerHTML = (q._hubId ? `<a class="sec mini-btn" href="${URL_HUB(q._hubId)}" target="_blank" rel="noopener noreferrer" title="Abrir a página do fundo no Hub XP">${ico("externo")}Hub XP</a>` : "");
  $("#pfSub").innerHTML = [nomeXP ? `CVM: ${esc(l.Fundo)}` : "", fonte.extra ? `<b>${esc(fonte.extra)}</b>` : ""].filter(Boolean).join("<br>");
  $("#pfSelos").innerHTML = q._naXP ? `${cadeado(q["Captação"], q._motivoFechado)}${dinheiroNovo(q._dinheiroNovo)} ${badgeInv(q.Investidor)}` : "";
  const kpi = (rot, v, t = "pct", nome = "") => `<div class="kpi"><div class="l">${rot}</div><div class="v">${valorPF(t, v, nome)}</div></div>`;
  const kpis = `<div class="kpis pf-kpis">${kpi("Acumulado", l["% Acumulado"])}${kpi("Ao ano", l["% Anualizado"])}${kpi("% do CDI", l["%CDI"])}${kpi("Volatilidade", l.Volatilidade, "pct", "Volatilidade")}${kpi("Sharpe", l["Sharpe Anualizado"], "num2")}${kpi("Maior queda", l.Queda)}</div>`;
  // gráficos do período (mesma função dos outros gráficos: zoom de arrastar, lupa e valor ao passar o mouse)
  let grafs = "", desenhar = null;
  if (f?.d.length) {
    const i0 = lowerBound(f.d, fonte.dIni), i1 = upperBound(f.d, fonte.dFim);
    const d = Array.from(f.d.slice(i0, i1)), qq = Array.from(f.q.slice(i0, i1));
    if (d.length > 1) {
      const acum = qq.map((x) => x / qq[0] - 1); let pico = -Infinity; const dd = qq.map((x) => { pico = Math.max(pico, x); return x / pico - 1; });
      const sAc = [{ nome: "Fundo", cor: "#1f5aa6", x: d, y: acum, forte: true }], cdi = st.idx.niveis.CDI;
      if (cdi?.d.length) { const j0 = lowerBound(cdi.d, d[0]), j1 = upperBound(cdi.d, d[d.length - 1]); const cd = Array.from(cdi.d.slice(j0, j1)), cl = Array.from(cdi.L.slice(j0, j1));
        if (cd.length > 1) sAc.push({ nome: "CDI", cor: "#c9a23a", x: cd, y: cl.map((x) => x / cl[0] - 1), bench: true }); }
      const leg = sAc.length > 1 ? `<span class="pf-leg"><i style="background:#1f5aa6"></i>Fundo <i style="background:#c9a23a"></i>CDI</span>` : "";
      grafs = `<div class="pf-grafs"><figure class="pf-graf"><figcaption>Rentabilidade acumulada${leg}</figcaption><div class="graf"><canvas id="gPfAcum" aria-label="Rentabilidade acumulada do fundo e do CDI"></canvas></div></figure>
        <figure class="pf-graf"><figcaption>Drawdown (queda desde o pico)</figcaption><div class="graf"><canvas id="gPfDd" aria-label="Drawdown do fundo"></canvas></div></figure></div>`;
      desenhar = () => {
        grafico("gPfAcum", sAc, { xMin: d[0], xMax: d[d.length - 1], fmtY: (v) => brPct(v, 2), ref: 0 });
        grafico("gPfDd", [{ nome: "Drawdown", cor: "#d0262c", x: d, y: dd, forte: true }], { xMin: d[0], xMax: d[d.length - 1], fmtY: (v) => brPct(v, 2), ref: 0 });
      };
    }
  }
  const tipos = Object.fromEntries(COLUNAS.map(([g, n, t]) => [n, [g, t]]));
  const itens = (filtro) => COLUNAS.filter(([g, n]) => filtro(g, n)).map(([, n, t]) => [n, valorPF(t, n === "Objetivo de retorno" && l[n] === "N/D" ? null : l[n], n)]);
  const bloco = (titulo, pares, classe = "", extra = "") => `<section class="pf-sec ${classe}"><h3>${esc(titulo)}${extra}</h3><dl>${pares.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl></section>`;
  const cadExtra = [["Gestor", esc(cad.GESTOR || "–")], ["Administrador", esc(cad.ADMINISTRADOR || "–")], ["Situação na CVM", esc(cad.SITUACAO || "–")],
    ["Público-alvo (CVM)", esc(cad.PUBLICO_ALVO || "–")], ["PL mais recente", cad.VL_PATRIM_LIQ != null ? `R$ ${br(cad.VL_PATRIM_LIQ / 1e6, 1)} mi` : "–"]];
  const cadPares = [["Nome (CVM)", esc(cad.NOME || l.Fundo || "–") + botaoCopiar(cad.NOME || l.Fundo, "o nome")],
    ...[...itens(PF_SECOES[0][1]), ...cadExtra].map(([k, v]) => (k === "CNPJ" ? [k, v + botaoCopiar(cnpjTxt, "o CNPJ")] : [k, v]))];
  const secoes = [bloco("Cadastro", cadPares, "pf-cad")];
  if (q._naXP) {
    const R$ = (v, d = 0) => (v != null ? `R$ ${br(v, d)}` : "–"), txt = (v) => esc(v || "–");
    const linkHub = q._hubId ? `<a class="hub-link pf-hub" href="${URL_HUB(q._hubId)}" target="_blank" rel="noopener noreferrer" title="Abrir a página do fundo no Hub XP">Página do Hub ↗</a>` : "";
    secoes.push(bloco("XP · confidencial", [["Nome comercial", txt(q["XP Nome"]) + botaoCopiar(q["XP Nome"], "o nome")], ["Tipo", q._prev ? '<span class="xp-tag xp-tag-prev">Previdência</span>' : "Fundo de investimento"], ["Categoria XP", txt(q.Categoria)], ["Classificação XP", txt(q["Classificação XP"])],
      ["Gestora", txt(q.Gestora)], ["Investidor", (badgeInv(q.Investidor) || "–") + (q._publicoDiverge ? ` <span class="xp-aviso-pub" title="O público-alvo escrito pela XP é diferente das marcações de qualificado/profissional">⚠ ${esc(q["Público-alvo"])}</span>` : "")],
      ["Captação", `${cadeado(q["Captação"], q._motivoFechado)} ${esc(q["Captação"] || "")}${q._motivoFechado ? ` <small class="nota">(${esc(q._motivoFechado)})</small>` : ""}`],
      ["Dinheiro novo", q._dinheiroNovo == null ? "Não" : `${dinheiroNovo(q._dinheiroNovo)} ${esc(q._dinheiroNovo || "Sim")}`],
      ["Etiquetas", q._tags?.length ? q._tags.map((t) => `<span class="xp-tag">${esc(t)}</span>`).join(" ") : "–"],
      ["Isento de IR (PF)", q.Isento ? "Sim" : "Não"], ["Tributação", txt(q["Tributação"])],
      ["Cotização da aplicação", txt(q["Cotização da aplicação"])], ["Cotização do resgate", txt(q["Cotização"])], ["Liquidação do resgate", txt(q["Liquidação"])],
      ["Taxa de administração", q["Taxa adm."] != null ? `${br(q["Taxa adm."], 2)}% a.a.` : "–"], ["Taxa de performance", q["Taxa perf."] != null ? `${br(q["Taxa perf."], 2)}%` : "–"],
      ["Taxa de performance máxima", q["Taxa perf. máx."] != null ? `${br(q["Taxa perf. máx."], 2)}%` : "–"],
      ["ROA", q.ROA != null ? `${br(q.ROA, 2)}%` : "–"], ["Risco XP", q.Risco != null ? `<span class="xp-risco ${faixaRisco(q._riscoDesc)}">${br(q.Risco, 0)}</span> ${esc(q._riscoDesc || "")}` : "–"],
      ["Aplicação mínima inicial", R$(q["Aplicação mín."])], ["Movimentação mínima", R$(q["Aplicação adicional"])],
      ["Resgate mínimo", R$(q["Resgate mínimo"])], ["Saldo mínimo de permanência", R$(q["Saldo de permanência"])], ["IOF", txt(q.IOF)],
      ["Clientes no fundo", q.Clientes != null ? `${br(q.Clientes, 0)} cliente${pl(q.Clientes)} · ${q["Volume clientes"] != null ? `R$ ${br(q["Volume clientes"] / 1e6, 2)} mi` : "–"}` : "–"],
      ["Na lista da rede", txt(q["Na lista da rede"])], ["Administradora (XP)", txt(q.Administradora)], ["Custodiante", txt(q.Custodiante)], ["Auditoria", txt(q.Auditoria)]], "pf-xp", linkHub));
    if (q._prev) secoes.push(bloco("Previdência (XP)", [["Seguradora", txt(q.Seguradora)], ["Processo SUSEP (PGBL)", txt(q["SUSEP PGBL"])], ["Processo SUSEP (VGBL)", txt(q["SUSEP VGBL"])],
      ["Política do plano", txt(q["Política do plano"])],
      ["Renda variável (mín. – máx.)", q["RV mín."] != null || q["RV máx."] != null ? `${br(q["RV mín."] ?? 0, 0)}% a ${br(q["RV máx."] ?? 0, 0)}%` : "–"],
      ["Taxa de carregamento", q.Carregamento != null ? `${br(q.Carregamento, 2)}%` : "–"], ["Crédito do resgate na conta", txt(q["Crédito do resgate"])],
      ["ROA", q.ROA != null ? `${br(q.ROA, 2)}% (comissão de administração)` : "–"]], "pf-xp pf-prev"));
    if (q.Objetivo || q["Política"] || q._docs?.length) secoes.push(`<section class="pf-sec pf-xp pf-textos"><h3>Objetivo, política e documentos (XP)</h3>
      ${q._docs?.length ? `<div class="pf-docs">${q._docs.map((d) => `<a class="hub-link" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">📄 ${esc(d.rot)}</a>`).join("")}</div>` : ""}
      ${q.Objetivo ? `<h4>Objetivo</h4><p class="pf-longo">${esc(q.Objetivo)}</p>` : ""}${q["Política"] ? `<h4>Política de gestão</h4><p class="pf-longo">${esc(q["Política"])}</p>` : ""}</section>`);
  }
  else if (st.xp) secoes.push(bloco("XP · confidencial", [["Situação", '<span class="fora-xp">não está na XP</span>']], "pf-xp"));
  for (const [nome, filtro] of PF_SECOES.slice(1)) secoes.push(bloco(nome, itens(filtro)));
  guardarComp();                                                            // a seção da composição sai antes de a ficha ser refeita
  $("#pfConteudo").innerHTML = barraPerPF(c, fonte) + kpis + grafs + mensalPF(f, l.Fundo) + `<div id="pfCompSlot"></div><div class="pf-grade">${secoes.join("")}</div>`;
  compNaFicha(c);
  $("#mini").hidden = true;
  for (const id of ["gPfAcum", "gPfDd"]) { st.graficos[id]?.destroy(); delete st.graficos[id]; }   // cada fundo começa sem zoom
  semZoom("gPfAcum", "gPfDd");
  if (!$("#dlgFundo").open) $("#dlgFundo").showModal();
  $("#dlgFundo .pf-corpo").scrollTop = 0;
  desenhar?.();                                                              // depois de abrir: o gráfico mede o tamanho certo
  $$("#pfConteudo .pf-longo").forEach((el) => recolhivel(el));
}
// botão de copiar um texto (o nome ou o CNPJ) para a área de transferência; rotulo: "o nome" / "o CNPJ"
const botaoCopiar = (texto, rotulo) => !texto ? "" :
  `<button type="button" class="copiar" data-copiar="${esc(texto)}" title="Copiar ${rotulo}" aria-label="Copiar ${rotulo}">${ico("copiar")}</button>`;
document.addEventListener("click", async (e) => {
  const b = e.target.closest?.("[data-copiar]"); if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copiar); } catch { return; }
  const titulo = b.dataset.titulo ||= b.title;
  b.classList.add("ok"); b.innerHTML = ico("ok"); b.title = "Copiado";
  clearTimeout(b._t); b._t = setTimeout(() => { b.classList.remove("ok"); b.innerHTML = ico("copiar"); b.title = titulo; }, 1500);
});
// painel do fundo: trocar o período das métricas (só no painel; a análise continua no período dela)
document.addEventListener("click", (e) => { const b = e.target.closest?.("[data-pf-per]"); if (b && st.pf) abrirPainelFundo(st.pf.c, st.pf.onde, b.dataset.pfPer); });
// rentabilidade histórica: mostrar os anos mais antigos (acima de 5)
document.addEventListener("click", (e) => {
  const b = e.target.closest?.(".pf-mais-anos"); if (!b) return;
  const box = b.previousElementSibling, abrir = box.hidden;
  box.hidden = !abrir; b.setAttribute("aria-expanded", String(abrir));
  if (!b.dataset.rot) b.dataset.rot = b.textContent;                   // guarda o texto original ("Mostrar os anos anteriores (…)")
  b.textContent = abrir ? "Ocultar os anos anteriores" : b.dataset.rot;
});
// nome do fundo nas listas (lateral, lista de fundos, selecionados, colar CNPJs…): abre o painel sem marcar/desmarcar a linha.
// Fundo ainda não baixado: busca as cotas dele e mostra os últimos 12 meses.
st.fundosPainel = new Map();
async function abrirPainelLista(c) {
  if (fontePainel(c, "analise")) return abrirPainelFundo(c, "analise");
  const cad = st.porCnpj.get(c) || {}, d = $("#dlgFundo"), nome = cad.NOME || st.nomesCota.get(c) || "";
  $("#pfTit").textContent = nome || cnpjFmt(c); $("#pfCnpj").innerHTML = `CNPJ ${esc(cnpjFmt(c))}${botaoCopiar(cnpjFmt(c), "o CNPJ")}`; $("#pfCopiar").innerHTML = botaoCopiar(nome, "o nome");
  $("#pfHubTopo").innerHTML = ""; $("#pfSelos").innerHTML = "";
  // sem cotas para métricas e gráficos (só na XP, ou fora da base de cotas diárias, como FIDCs): a ficha mostra a composição
  const soComp = (txt) => { $("#pfSub").textContent = txt; guardarComp(); $("#pfConteudo").innerHTML = `<div id="pfCompSlot"></div>`; compNaFicha(c); };
  guardarComp(); $("#pfConteudo").innerHTML = "";
  $("#pfSub").textContent = "Carregando as cotas…";
  if (!d.open) d.showModal();
  if (cad._soXP) return soComp("Fundo só na XP: sem cotas na CVM para mostrar métricas e gráficos.");
  if (!st.porCnpj.has(c)) return soComp("Fora da base de cotas diárias do site (ex.: FIDC ou fundo de outra categoria): sem métricas e gráficos. Abaixo, a composição informada à CVM.");
  try {
    await chartPronto;
    const fs = await D.carregarFundos([c], st.idx.cdiAnterior);
    if (fs.get(c)) st.fundosPainel.set(c, fs.get(c));
  } catch (err) { console.error(err); }
  if (!d.open) return;                                                 // fechou enquanto carregava
  if (fontePainel(c, "analise")) { d.close(); abrirPainelFundo(c, "analise"); }
  else soComp("Não foi possível carregar as cotas deste fundo na CVM.");
}
document.addEventListener("click", (e) => {
  const el = e.target.closest?.("[data-pf]"); if (!el) return;
  e.stopPropagation(); e.preventDefault(); abrirPainelLista(el.dataset.pf);
}, true);                                                              // captura: chega antes do clique que seleciona a linha
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.("[data-pf]")) { e.stopPropagation(); e.preventDefault(); abrirPainelLista(e.target.dataset.pf); }
}, true);
// qualquer tabela: clique no nome do fundo (ou na linha das tabelas de métricas) abre o painel; janelas de seleção ficam de fora
const ondePainel = (el) => (el.closest("#pgRankings") ? "rk" : el.closest("#pgCarteira") ? "cart" : "analise");
const ALVO_PAINEL = ".principal [data-mini], .principal tr[data-fundo]";
document.addEventListener("click", (e) => {
  const dlg = $("#dlgFundo");
  if (e.target === dlg) { dlg.close(); return; }                      // clique fora da janela fecha (a área de fora é a própria janela)
  const alvo = e.target.closest?.(ALVO_PAINEL);
  if (!alvo || (alvo.matches("tr") && e.target.closest("a, button, input, select, label"))) return;
  if (alvo.closest(".cart-lista") && e.target.closest("input")) return;
  abrirPainelFundo(alvo.dataset.mini || alvo.dataset.fundo, ondePainel(alvo));
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || (e.key === " " && e.target.matches?.("[data-mini]"))) && e.target.matches?.(ALVO_PAINEL)) {
    e.preventDefault(); abrirPainelFundo(e.target.dataset.mini || e.target.dataset.fundo, ondePainel(e.target));
  }
});

// ============================== página "Fundos XP" (só com login) ==============================
// visão geral (planilha da XP), seleção/cálculo (o mesmo motor da Análise) e o gráfico ROA × métrica
// tributação resumida: só o tipo ("Longo Prazo", "Renda Variável"…), cortando a explicação depois de " - " ou ":";
// grafias que só diferem por acento ou maiúsculas viram uma só (fica a forma acentuada)
const tribCanon = new Map();
function tribCurta(t) {
  if (!t) return null;
  const base = String(t).split(/\s+-\s+|:/)[0].trim(); if (!base) return null;
  const chave = semAcento(base).toLowerCase(), atual = tribCanon.get(chave);
  if (!atual || (atual === semAcento(atual) && base !== semAcento(base))) tribCanon.set(chave, base);   // prefere a versão com acento
  return chave;
}
const tribNome = (chave) => tribCanon.get(chave) || chave;
const xpGrupos = new Map();
// ROA em faixas de 0,05 p.p. até 1% ("0%", "0 até 0,05%", "0,05 até 0,10%"…), depois "acima de 1%"
const ROA_PASSO = 0.05, ROA_TETO = 1;
const rotROA = (k) => `${k === 1 ? "0" : br((k - 1) * ROA_PASSO, 2)} até ${br(k * ROA_PASSO, 2)}%`;
const ORDEM_ROA = ["0%", ...Array.from({ length: Math.round(ROA_TETO / ROA_PASSO) }, (_, i) => rotROA(i + 1)), "acima de 1%", "Sem ROA"];
function faixaROA(v) {
  if (v == null || !Number.isFinite(v)) return "Sem ROA";
  if (v <= 0) return "0%";
  if (v > ROA_TETO + 1e-9) return "acima de 1%";
  return rotROA(Math.max(1, Math.ceil(v / ROA_PASSO - 1e-9)));
}
// filtros marcados nas barras: título do quadro -> rótulos marcados (mesmo quadro = "ou"; quadros diferentes = "e").
// Ficam guardados neste navegador: ao atualizar a página, os filtros da última vez voltam marcados.
st.xpFiltros = new Map(Object.entries(objSeguro(pref("xpFiltros", {}))).filter(([, r]) => Array.isArray(r))
  .map(([t, r]) => [txtSeguro(t), new Set(r.filter((x) => typeof x === "string"))]).filter(([t, r]) => t && r.size));
const salvarFiltrosXP = () => salvar("xpFiltros", Object.fromEntries([...st.xpFiltros].filter(([, r]) => r.size).map(([t, r]) => [t, [...r]])));
const xpConjuntos = new Map();                         // título -> rótulo -> CNPJs (preenchido a cada desenho)                            // id da barra -> CNPJs (clique seleciona e calcula)
function plXP(c) { const cad = st.porCnpj.get(c); if (cad && !cad._soXP && cad.VL_PATRIM_LIQ != null) return cad.VL_PATRIM_LIQ; return numXP(ofertaXP(c)?.NETEQUITY); }
const mediana = (v) => { const a = v.filter(Number.isFinite).sort((x, y) => x - y); if (!a.length) return null; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
// faixas dos quadros da visão geral da XP (o valor entra na primeira faixa cujo limite ele não passa)
const FAIXAS_PRAZO = [["D+0", 0], ["D+1", 1], ["D+2 a D+5", 5], ["D+6 a D+10", 10], ["D+11 a D+30", 30], ["D+31 a D+60", 60], ["D+61 a D+90", 90],
  ["D+91 a D+180", 180], ["acima de D+180", Infinity]];
const FAIXAS_MINIMO = [["até R$ 100", 100], ["R$ 100 a 500", 500], ["R$ 500 a 1 mil", 1e3], ["R$ 1 mil a 5 mil", 5e3], ["R$ 5 mil a 10 mil", 1e4],
  ["R$ 10 mil a 50 mil", 5e4], ["acima de R$ 50 mil", Infinity]];
function faixaDe(v, limites) { if (v == null || !Number.isFinite(v)) return null; for (const [rot, lim] of limites) if (v <= lim) return rot; return limites[limites.length - 1][0]; }
// bloco: dentro de um quadro maior (sem borda; o arrasto continua limitado a ele) · colunas: lista em N colunas
// todos: mostra todos os itens (sem juntar o resto em "Outras") · tituloOculto: o nome vem da aba
function cartaoBarras(titulo, contagem, total, { ordem = null, cores = {}, max = 12, nota = "", bloco = false, colunas = 0, todos = false, tituloOculto = false, classe = "" } = {}) {
  if (todos) max = Infinity;
  let itens = [...contagem.entries()];
  itens = ordem ? ordem.filter((k) => contagem.has(k)).map((k) => [k, contagem.get(k)]) : itens.sort((a, b) => b[1].length - a[1].length);
  if (!ordem && itens.length > max) { const resto = itens.slice(max - 1); itens = [...itens.slice(0, max - 1), ["Outras", resto.flatMap(([, v]) => v)]]; }
  const maior = Math.max(1, ...itens.map(([, v]) => v.length));
  return `<div class="xp-card${bloco ? " xp-bloco" : ""}${classe ? " " + classe : ""}"><h3${tituloOculto ? ' class="sr-only"' : ""}>${esc(titulo)}</h3><div class="xp-lista${colunas ? ` xp-cols xp-cols-${colunas}` : ""}">${itens.map(([rot, cs]) => {
    const id = `g${xpGrupos.size}`; xpGrupos.set(id, { titulo, rot, cs });
    (xpConjuntos.get(titulo) || xpConjuntos.set(titulo, new Map()).get(titulo)).set(rot, cs);
    const on = !!st.xpFiltros.get(titulo)?.has(rot);
    return `<button type="button" class="xp-barra" data-xpg="${id}" aria-pressed="${on}" title="${esc(`${rot}: ${cs.length} fundo${pl(cs.length)} (${br(cs.length / total * 100, 1)}%) · clique para ${on ? "tirar do" : "incluir no"} filtro`)}">
      <span class="xb-rot">${esc(rot)}</span><span class="xb-trilho"><i style="width:${(cs.length / maior * 100).toFixed(1)}%;${cores[rot] ? `background:${cores[rot]}` : ""}"></i></span>
      <span class="xb-n">${cs.length} <small>(${br(cs.length / total * 100, 0)}%)</small></span></button>`; }).join("")}</div>${nota ? `<p class="nota">${nota}</p>` : ""}</div>`;
}
function renderXPGeral() {
  if (!st.xp) return;
  xpGrupos.clear(); xpConjuntos.clear();
  const cs = [...st.xp.keys()], n = cs.length, q = new Map(cs.map((c) => [c, camposXP(c)]));
  const add = (m, k, c) => { if (k == null) return; (m.get(k) || m.set(k, []).get(k)).push(c); };
  const classif = new Map(), inv = new Map(), risco = new Map(), prazo = new Map(), faixaPL = new Map(), minimo = new Map(), roa = new Map(), adm = new Map(), cvm = new Map();
  const categoria = new Map(), gestora = new Map(), trib = new Map(), volCli = new Map(), tipoF = new Map(), capt = new Map(), movMin = new Map();
  const naBase = cs.filter((c) => st.porCnpj.has(c) && !st.porCnpj.get(c)._soXP);
  for (const c of cs) {
    const x = q.get(c), o = ofertaXP(c);
    add(classif, x["Classificação XP"] || "Sem classificação", c);
    add(inv, { IG: "Geral (IG)", IQ: "Qualificado (IQ)", IP: "Profissional (IP)" }[x.Investidor], c);
    add(risco, x._riscoDesc ? String(x._riscoDesc) : "Sem risco", c);
    // dias inteiros (o ",5" de "dias úteis" só serve para ordenar): D+0 úteis + D+1 úteis = D+1
    const pc = prazoDias(x["Cotização"]), pq = prazoDias(x["Liquidação"]), dias = Math.trunc(pc || 0) + Math.trunc(pq || 0);
    add(prazo, pc == null && pq == null ? "Prazo especial" : faixaDe(dias, FAIXAS_PRAZO), c);
    add(faixaPL, faixaDe(plXP(c), [["até R$ 50 mi", 50e6], ["R$ 50–200 mi", 200e6], ["R$ 200–500 mi", 500e6], ["R$ 500 mi–1 bi", 1e9], ["R$ 1–5 bi", 5e9], ["acima de R$ 5 bi", Infinity]]) || "Sem PL", c);
    add(minimo, faixaDe(x["Aplicação mín."], FAIXAS_MINIMO) || "Sem informação", c);
    add(movMin, faixaDe(x["Movimentação mín."], FAIXAS_MINIMO) || "Sem informação", c);
    add(roa, faixaROA(x.ROA), c);
    add(adm, x["Taxa adm."] == null ? "Sem informação" : faixaDe(x["Taxa adm."], [["até 0,5%", 0.5], ["0,5% a 1%", 1], ["1% a 2%", 2], ["acima de 2%", Infinity]]), c);
    add(cvm, o?.CLASSIFICATIONCVM || "Sem classificação", c);
    add(tipoF, x._prev ? "Previdência" : "Fundos de investimento", c);
    add(capt, x["Captação"] === "Fechado" ? "Fechados para aplicação" : "Abertos para aplicação", c);
    add(categoria, x.Categoria || "Sem categoria", c); add(gestora, x.Gestora || "Sem gestora", c); add(trib, tribCurta(x["Tributação"]) || "sem informação", c);
    add(volCli, !x["Volume clientes"] ? "Sem clientes" : faixaDe(x["Volume clientes"], [["até R$ 100 mil", 1e5], ["R$ 100 mil–1 mi", 1e6], ["R$ 1–5 mi", 5e6], ["R$ 5–20 mi", 2e7], ["acima de R$ 20 mi", Infinity]]), c);
  }
  const conta = (f) => cs.filter((c) => f(q.get(c))).length, pls = cs.map(plXP).filter(Number.isFinite);
  const kpi = (rot, v, sub = "") => `<div class="kpi"><div class="l">${rot}</div><div class="v">${v}</div>${sub ? `<div class="s">${sub}</div>` : ""}</div>`;
  const abertos = conta((x) => x["Captação"] === "Aberto");
  // células "########" = valores colados como apareciam na tela do Excel (coluna estreita)
  let cerquilhas = 0, numerosCortados = 0;
  for (const ofs of st.xp.values()) for (const o of ofs) for (const v of Object.values(o)) {
    if (typeof v === "string" && /^#{3,}$/.test(v.trim())) cerquilhas++;
    else if (typeof v === "string" && /^\d+,\d+E\+\d+$/i.test(v.trim())) numerosCortados++;
  }
  const avisoDados = cerquilhas || numerosCortados ? `<p class="nota xp-aviso-dados">⚠ A planilha da XP tem ${cerquilhas ? `${br(cerquilhas, 0)} célula${pl(cerquilhas)} "########"` : ""}${cerquilhas && numerosCortados ? " e " : ""}${numerosCortados ? `${br(numerosCortados, 0)} número${pl(numerosCortados)} arredondado${pl(numerosCortados)} como "1,92E+09"` : ""}:
    os valores foram colados como apareciam na tela do Excel. Os sim/não foram interpretados corretamente, mas para ter os números exatos importe o arquivo no Google Sheets (Arquivo → Importar → Substituir página atual).</p>` : "";
  $("#xpGeral").innerHTML = avisoDados + `<div class="kpis xp-kpis">
    ${kpi("Fundos na XP", br(n, 0), `${br(n - (st.xpPrev || 0), 0)} de investimento · ${br(st.xpPrev || 0, 0)} de previdência`)}
    ${kpi("Com cotas na CVM", br(naBase.length, 0), `${br(n - naBase.length, 0)} sem dados (FIDC, FII, FIP…)`)}
    ${kpi("Abertos para aplicação", br(abertos, 0), `${br(n - abertos, 0)} fechados`)}
    ${kpi("Dinheiro novo", br(conta((x) => x._dinheiroNovo != null), 0))}
    ${kpi("Isentos de IR (PF)", br(conta((x) => x.Isento), 0))}
    ${kpi("PL somado", `R$ ${br(pls.reduce((a, b) => a + b, 0) / 1e9, 1)} bi`, `mediana R$ ${br((mediana(pls) || 0) / 1e6, 0)} mi`)}
    ${kpi("ROA mediano", `${br(mediana(cs.map((c) => q.get(c).ROA)) ?? 0, 2)}%`)}
    ${kpi("Taxa de adm. mediana", `${br(mediana(cs.map((c) => q.get(c)["Taxa adm."])) ?? 0, 2)}%`)}
    ${(() => { const cli = cs.map((c) => q.get(c).Clientes).filter(Number.isFinite); if (!cli.length) return "";
      const vol = cs.map((c) => q.get(c)["Volume clientes"]).filter(Number.isFinite), com = cs.filter((c) => q.get(c).Clientes > 0).length;
      return kpi("Clientes nos fundos", br(cli.reduce((a, b) => a + b, 0), 0), `em ${br(com, 0)} fundo${pl(com)}`) +
        kpi("Volume dos clientes", `R$ ${br(vol.reduce((a, b) => a + b, 0) / 1e6, 1)} mi`, `mediana R$ ${br((mediana(vol.filter((v) => v > 0)) || 0) / 1e6, 2)} mi por fundo`); })()}
  </div>
  <div id="xpBuscaSlot"></div>
  <section class="xp-card xp-faixa" aria-label="Perfil dos fundos"><div class="xp-faixa-grade">
    ${cartaoBarras("Tipo de fundo", tipoF, n, { bloco: true, ordem: ["Fundos de investimento", "Previdência"], cores: { "Fundos de investimento": "#1f5aa6", "Previdência": "#c9a23a" } })}
    ${cartaoBarras("Captação", capt, n, { bloco: true, ordem: ["Abertos para aplicação", "Fechados para aplicação"], cores: { "Abertos para aplicação": "#087040", "Fechados para aplicação": "#c4222a" } })}
    ${cartaoBarras("Tipo de investidor", inv, n, { bloco: true, ordem: ["Geral (IG)", "Qualificado (IQ)", "Profissional (IP)"], cores: { "Geral (IG)": "#087040", "Qualificado (IQ)": "#f0b400", "Profissional (IP)": "#b35000" } })}
  </div></section>
  <div class="xp-cards">
    ${cartaoBarras("Risco XP", risco, n, { ordem: ["Baixo", "Médio", "Alto", "Sem risco"], cores: { Baixo: "#087040", "Médio": "#f0b400", Alto: "#c4222a" } })}
    ${cartaoBarras("Patrimônio líquido", faixaPL, n, { ordem: ["até R$ 50 mi", "R$ 50–200 mi", "R$ 200–500 mi", "R$ 500 mi–1 bi", "R$ 1–5 bi", "acima de R$ 5 bi", "Sem PL"] })}
    ${cartaoBarras("Aplicação mínima inicial", minimo, n, { ordem: [...FAIXAS_MINIMO.map(([r]) => r), "Sem informação"] })}
    ${cartaoBarras("Movimentação mínima", movMin, n, { ordem: [...FAIXAS_MINIMO.map(([r]) => r), "Sem informação"], nota: "Valor mínimo das aplicações seguintes (depois da inicial)." })}
    ${cartaoBarras("Prazo de resgate (cotização + liquidação)", prazo, n, { ordem: [...FAIXAS_PRAZO.map(([r]) => r), "Prazo especial"] })}
    ${trib.size > 1 || !trib.has("sem informação") ? cartaoBarras("Tributação", new Map([...trib].map(([k, v]) => [k === "sem informação" ? "Sem informação" : tribNome(k), v])), n) : ""}
    ${cartaoBarras("ROA", roa, n, { ordem: ORDEM_ROA, colunas: 3, classe: "xp-largo" })}
    ${cartaoBarras("Taxa de administração", adm, n, { ordem: ["até 0,5%", "0,5% a 1%", "1% a 2%", "acima de 2%", "Sem informação"] })}
    ${volCli.size > 1 || !volCli.has("Sem clientes") ? cartaoBarras("Volume dos clientes por fundo", volCli, n, { ordem: ["Sem clientes", "até R$ 100 mil", "R$ 100 mil–1 mi", "R$ 1–5 mi", "R$ 5–20 mi", "acima de R$ 20 mi"] }) : ""}
  </div>
  ${quadroClassificacoes([["Classificação XP", classif], ["Categoria XP", categoria.size > 1 || !categoria.has("Sem categoria") ? categoria : null],
    ["Classe CVM", cvm], ["Gestora", gestora.size > 1 || !gestora.has("Sem gestora") ? gestora : null]], n)}
  </div>`;
  redesenharFiltrosXP();
  montarBuscaXP();                                              // a caixa "Encontrar um fundo" volta para o lugar e remarca as barras do fundo escolhido
  filtrarAbaClassif();                                          // mantém a busca da aba depois de redesenhar
  atualizarXPSelInfo();
}
// ---------- página XP: encontrar um fundo. Mostra em que barra (categoria) de cada quadro ele está, marca essas barras
// e deixa juntá-lo à seleção. A caixa é criada uma vez e volta para o lugar a cada redesenho da visão geral (não perde o texto).
st.xpFoco = null; st.xpExtrasAberto = false;
// fundos juntados à seleção pelo "Encontrar um fundo" (guardados: continuam marcados depois de atualizar a página)
st.xpAdicionados = new Set((Array.isArray(pref("xpAdicionados", [])) ? pref("xpAdicionados", []) : []).filter((c) => typeof c === "string" && /^\d{14}$/.test(c)));
const salvarAdicionadosXP = () => salvar("xpAdicionados", [...st.xpAdicionados]);
let xpBuscaEl = null, tXPBusca;
const nomeXPde = (c) => camposXP(c)["XP Nome"] || st.porCnpj.get(c)?.NOME || cnpjFmt(c);
function montarBuscaXP() {
  if (!xpBuscaEl) {
    xpBuscaEl = document.createElement("section"); xpBuscaEl.className = "xp-busca"; xpBuscaEl.setAttribute("aria-label", "Encontrar um fundo");
    xpBuscaEl.innerHTML = `<label class="xp-busca-rot" for="xpBuscaIn">Encontrar um fundo</label>
      <div class="xp-busca-campo campo-lupa">${ico("busca")}<input id="xpBuscaIn" type="search" placeholder="Digite o nome do fundo (comercial ou CVM) ou o CNPJ" autocomplete="off" spellcheck="false" aria-controls="xpBuscaRes">
        <div id="xpBuscaRes" class="xp-busca-res" role="listbox" aria-label="Fundos da XP encontrados" hidden></div></div>
      <div id="xpFicha"></div>`;
  }
  $("#xpBuscaSlot")?.append(xpBuscaEl);
  if (st.xpFoco && !st.xp?.has(st.xpFoco)) st.xpFoco = null;
  renderFichaXP();
}
function buscarXP(txt) {
  const q = semAcento(txt).trim(), dig = q.replace(/\D/g, "");
  if (q.length < 3) return [];
  const out = [];
  for (const c of st.xp.keys()) {
    if (semAcento(`${camposXP(c)["XP Nome"] || ""} ${st.porCnpj.get(c)?.NOME || ""}`).includes(q) || (dig.length >= 4 && c.includes(dig))) out.push(c);
    if (out.length >= 10) break;
  }
  return out;
}
function renderBuscaXP() {
  const box = $("#xpBuscaRes"), txt = $("#xpBuscaIn").value, achados = buscarXP(txt);
  box.hidden = semAcento(txt).trim().length < 3;
  box.innerHTML = achados.length ? achados.map((c) => `<button type="button" class="xp-busca-op" role="option" data-xpfoco="${c}"><span>${esc(nomeXPde(c))}</span>` +
    `<small>${cnpjFmt(c)}${st.sel.includes(c) ? " · na seleção" : ""}</small></button>`).join("") : `<p class="nota">Nenhum fundo da XP com esse nome ou CNPJ.</p>`;
}
// ficha do fundo escolhido: a categoria em cada quadro (clique leva até a barra) e o botão de juntar à seleção
function renderFichaXP() {
  const el = $("#xpFicha"); if (!el) return;
  $$(".xp-barra.xp-foco").forEach((b) => b.classList.remove("xp-foco"));
  const c = st.xpFoco; if (!c) { el.innerHTML = ""; return; }
  const cats = [];
  for (const [id, g] of xpGrupos) if (g.cs.includes(c)) { cats.push([g.titulo, g.rot, id]); $(`.xp-barra[data-xpg="${id}"]`)?.classList.add("xp-foco"); }
  const naSel = st.sel.includes(c), { ok } = calculaveisXP([c]), filtrados = fundosFiltradosXP();
  el.innerHTML = `<div class="xp-ficha">
    <div class="xp-ficha-cab"><div class="xp-ficha-nome"><span class="lk-fundo" data-pf="${c}" role="button" tabindex="0" title="Abrir o painel do fundo">${esc(nomeXPde(c))}</span>
      <small class="nota">CNPJ ${cnpjFmt(c)}${filtrados ? (filtrados.includes(c) ? " · entra nos filtros marcados" : " · fica fora dos filtros marcados") : ""}</small></div>
      <div class="xp-ficha-acoes">${naSel ? `<span class="xp-ficha-ok">${ico("ok")}Na seleção</span><button type="button" class="sec mini-btn" data-xpsel-tirar="${c}">Tirar da seleção</button>`
        : ok.length ? `<button type="button" class="prim mini-btn" data-xpsel-add="${c}">${ico("mais")}Adicionar à seleção</button>`
        : `<span class="nota">Sem cotas recentes na CVM: não entra no cálculo</span>`}
        <button type="button" class="sec mini-btn" data-xpfoco-limpar title="Fechar" aria-label="Fechar a ficha do fundo">${ico("fechar")}</button></div></div>
    <div class="xp-ficha-cats" aria-label="Categorias do fundo em cada quadro">${cats.map(([t, r, id]) =>
      `<button type="button" class="xp-cat" data-xpir="${id}" title="Ir até a barra no quadro ${esc(t)}"><small>${esc(t.replace(/ \(.*\)$/, ""))}</small><span>${esc(r)}</span></button>`).join("")}</div>
    <p class="nota xp-ficha-dica">As barras deste fundo ficam marcadas com <span class="xp-foco-amostra">este fundo</span> nos quadros abaixo.</p></div>`;
}
document.addEventListener("input", (e) => { if (e.target.id === "xpBuscaIn") { clearTimeout(tXPBusca); tXPBusca = setTimeout(renderBuscaXP, 120); } });
document.addEventListener("keydown", (e) => {
  if (e.target.id !== "xpBuscaIn") return;
  if (e.key === "Escape") $("#xpBuscaRes").hidden = true;
  else if (e.key === "Enter") { e.preventDefault(); renderBuscaXP(); $("#xpBuscaRes [data-xpfoco]")?.click(); }
  else if (e.key === "ArrowDown") { e.preventDefault(); $("#xpBuscaRes [data-xpfoco]")?.focus(); }
});
document.addEventListener("click", (e) => {
  const t = e.target;
  if (!t.closest?.(".xp-busca-campo") && $("#xpBuscaRes")) $("#xpBuscaRes").hidden = true;
  const f = t.closest?.("[data-xpfoco]");
  if (f) { st.xpFoco = f.dataset.xpfoco; $("#xpBuscaIn").value = nomeXPde(st.xpFoco); $("#xpBuscaRes").hidden = true; renderFichaXP(); return; }
  if (t.closest?.("[data-xpfoco-limpar]")) { st.xpFoco = null; $("#xpBuscaIn").value = ""; renderFichaXP(); $("#xpBuscaIn").focus(); return; }
  const a = t.closest?.("[data-xpsel-add]");
  if (a) { st.xpAdicionados.add(a.dataset.xpselAdd); adicionar([a.dataset.xpselAdd]); atualizarXPSelInfo(); renderFichaXP(); return; }
  const r = t.closest?.("[data-xpsel-tirar]");
  if (r) { st.xpAdicionados.delete(r.dataset.xpselTirar); remover(r.dataset.xpselTirar); atualizarXPSelInfo(); renderFichaXP(); return; }
  const ir = t.closest?.("[data-xpir]");
  if (ir) {                                                              // a barra pode estar numa aba escondida das classificações
    const b = $(`.xp-barra[data-xpg="${ir.dataset.xpir}"]`); if (!b) return;
    const aba = b.closest("[role=tabpanel][hidden]"); if (aba) trocarAbaClassif($(`[aria-controls="${aba.id}"]`).dataset.xpaba);
    b.scrollIntoView({ block: "center", behavior: rolagemSuave() });
    b.classList.remove("xp-pisca"); void b.offsetWidth; b.classList.add("xp-pisca");
  }
});
// descrição dos filtros: faixas seguidas de ROA viram um intervalo ("0,15 até 0,75%")
function descFiltro(titulo, rots) {
  if (titulo !== "ROA") return [...rots].join(", ");
  const idx = [...rots].map((r) => ORDEM_ROA.indexOf(r)).sort((a, b) => a - b), partes = [];
  for (let i = 0; i < idx.length; i++) {
    let j = i; while (j + 1 < idx.length && idx[j + 1] === idx[j] + 1 && /até/.test(ORDEM_ROA[idx[j + 1]])) j++;
    const a = ORDEM_ROA[idx[i]], b = ORDEM_ROA[idx[j]];
    partes.push(i === j || !/até/.test(a) ? a : `${a.split(" até ")[0]} até ${b.split(" até ")[1]}`); i = j;
  }
  return partes.join(", ");
}
function fundosFiltradosXP() {
  let r = null;
  for (const [titulo, rots] of st.xpFiltros) {
    if (!rots.size || !xpConjuntos.has(titulo)) continue;               // quadro que sumiu da planilha não zera o filtro
    const uniao = new Set([...rots].flatMap((rot) => xpConjuntos.get(titulo)?.get(rot) || []));
    r = r ? new Set([...r].filter((c) => uniao.has(c))) : uniao;
  }
  return r ? [...r] : null;
}
// fundos da seleção que ficam fora dos filtros marcados (ex.: juntados pelo "Encontrar um fundo"); sem filtro, os juntados pela busca
function extrasXP(lista) {
  const dentro = lista ? new Set(lista) : null;
  return st.sel.filter((c) => (dentro ? !dentro.has(c) : st.xpAdicionados.has(c)));
}
// botão "+N fora dos filtros" (dentro da barra, sem mudar a altura dela) e a lista que ele abre logo abaixo da barra
function extrasBotao(lista) {
  const n = extrasXP(lista).length; if (!n) return "";
  return ` <button type="button" class="xf-extra" id="xpExtrasBtn" aria-expanded="${st.xpExtrasAberto}" aria-controls="xpExtras"
    title="Fundos que estão na seleção mas não entram nos filtros marcados (ex.: juntados pelo “Encontrar um fundo”). Clique para ver.">${lista ? `+${n} fora dos filtros` : `+${n} adicionado${pl(n)}`}</button>`;
}
function extrasLista(lista) {
  const ex = extrasXP(lista), n = ex.length; if (!n) return "";
  const cab = lista ? `${n === 1 ? "Fundo" : `${n} fundos`} na seleção fora dos filtros marcados` : `${n === 1 ? "Fundo juntado" : `${n} fundos juntados`} pelo “Encontrar um fundo”`;
  return `<div id="xpExtras" class="xf-extras" role="region" aria-label="Fundos fora dos filtros"${st.xpExtrasAberto ? "" : " hidden"}>
    <div class="xf-extras-cab"><b>${cab}</b>${n > 1 ? `<button type="button" class="sec mini-btn" data-xpextra-todos>Tirar todos</button>` : ""}</div>
    ${lista ? `<p class="nota">Ao calcular os filtrados, entram junto se a opção “Juntar” estiver marcada.</p>` : ""}
    <ul>${ex.map((c) => `<li><span class="lk-fundo" data-pf="${c}" role="button" tabindex="0" title="Abrir o painel do fundo">${esc(nomeXPde(c))}</span>
      <small>CNPJ ${cnpjFmt(c)}</small><button type="button" class="sec mini-btn" data-xpextra-tirar="${c}" aria-label="Tirar ${esc(nomeXPde(c))} da seleção">Tirar</button></li>`).join("")}</ul></div>`;
}
// redesenha a barra de filtros (depois de marcar um filtro ou de mudar a seleção) e guarda os filtros e os juntados
function redesenharFiltrosXP() {
  if (!st.xp || !xpConjuntos.size) return;
  for (const c of st.xpAdicionados) if (!st.sel.includes(c)) st.xpAdicionados.delete(c);    // tirado da seleção em outro lugar
  salvarFiltrosXP(); salvarAdicionadosXP();
  $("#xpFiltrosBox").innerHTML = barraFiltrosXP(); alturaFiltrosXP();
}
function barraFiltrosXP() {
  const lista = fundosFiltradosXP();
  // sem filtro, a barra continua no lugar (mesma altura): marcar o primeiro filtro não empurra a página nem os botões
  if (!lista) return `<div class="xp-filtros vazia" role="region" aria-label="Filtros escolhidos"><span class="xf-lista nota">Nenhum filtro marcado. Clique nas barras abaixo para escolher os fundos.</span>
    <span class="xf-n">${extrasBotao(null)}</span>
    <button type="button" class="prim" disabled>${ico("calc")}Calcular fundos filtrados</button>${extrasLista(null)}</div>`;
  const desc = [...st.xpFiltros].filter(([, r]) => r.size).map(([t, r]) => `<b>${esc(t.replace(/ \(.*\)$/, ""))}:</b> ${esc(descFiltro(t, r))}`).join(" · ");
  const { ok } = calculaveisXP(lista);
  const descTxt = [...st.xpFiltros].filter(([, r]) => r.size).map(([t, r]) => `${t.replace(/ \(.*\)$/, "")}: ${descFiltro(t, r)}`).join(" · ");
  return `<div class="xp-filtros" role="region" aria-label="Filtros escolhidos"><span class="xf-lista" title="${esc(descTxt)}">${desc}</span>
    <span class="xf-n">${br(lista.length, 0)} fundo${pl(lista.length)}${ok.length !== lista.length ? ` <small class="nota">(${br(ok.length, 0)} com cotas para calcular)</small>` : ""}${extrasBotao(lista)}</span>
    <button type="button" class="sec" id="xpFiltroLimpar">Limpar filtros</button>
    <button type="button" class="prim" id="xpFiltroCalc" ${ok.length ? "" : "disabled"}>${ico("calc")}Calcular ${br(ok.length, 0)} fundo${pl(ok.length)}</button>${extrasLista(lista)}</div>`;
}
// a barra de período das métricas (página XP) para logo abaixo dos filtros, que ficam no topo enquanto houver filtro
function alturaFiltrosXP() {
  const box = $("#xpFiltrosBox");
  $("#pgXP").style.setProperty("--xpf-h", getComputedStyle(box).position === "sticky" ? `${box.offsetHeight}px` : "0px");
}
new ResizeObserver(alturaFiltrosXP).observe($("#xpFiltrosBox"));
const atualizarXPSelInfo = () => { const el = $("#xpSelInfo"); if (el) el.textContent = st.sel.length ? `${st.sel.length} fundo${pl(st.sel.length)} selecionado${pl(st.sel.length)}` : ""; };
// fundos da XP que dá para calcular: estão na base da CVM e têm cota nos últimos 30 dias
function calculaveisXP(lista) {
  const base = diaDe(new Date(st.meta.ultimo_dado));
  const ok = lista.filter((c) => { const f = st.porCnpj.get(c); return f && !f._soXP && f._dia && f._dia >= base - 30; });
  return { ok, fora: lista.length - ok.length };
}
// confirmação do cálculo da página XP: métricas e/ou um ranking (temporário) com os fundos escolhidos
async function selecionarECalcular(lista, rotulo) {
  const { ok, fora } = calculaveisXP(lista);
  if (!ok.length) { await avisar("Nenhum fundo para calcular", `${esc(rotulo)}: nenhum desses fundos tem cotas recentes na CVM.`); return; }
  // fundos da seleção que não estão no filtro (por exemplo, os juntados pela busca "Encontrar um fundo"): podem entrar no cálculo
  const extras = st.sel.filter((c) => !ok.includes(c)), juntarPadrao = extras.some((c) => st.xpAdicionados.has(c));
  const opModelos = Object.entries(modelos()).map(([k, M]) => `<option value="${esc(k)}"${k === (st.rkXPModelo || "MM") ? " selected" : ""}>${esc(M.nome)}</option>`).join("");
  const r = await confirmar(`Calcular ${ok.length} fundo${pl(ok.length)}?`, `<b>${esc(rotulo)}</b>: ${ok.length} fundo${pl(ok.length)} com cotas recentes na CVM` +
    (fora ? ` (${fora} ficam de fora: sem dados na CVM ou sem cota nos últimos 30 dias)` : "") + "." +
    `<div class="xp-calc-op">
      <label class="tog"><input type="checkbox" id="xpOpMet" checked> <span><b>Calcular as métricas</b> — tabela, gráficos e gráfico de quadrantes${extras.length ? "" : ` (substitui a seleção atual de ${st.sel.length} fundo${pl(st.sel.length)})`}</span></label>
      ${extras.length ? `<label class="tog"><input type="checkbox" id="xpOpJuntar"${juntarPadrao ? " checked" : ""}> <span><b>Juntar ${extras.length === 1 ? "o fundo" : `os ${extras.length} fundos`} da seleção</b> que ${extras.length === 1 ? "está" : "estão"} fora deste filtro
        <small class="nota">(${esc(extras.slice(0, 3).map((c) => curto(nomeXPde(c), 40)).join("; "))}${extras.length > 3 ? "…" : ""}); desmarcado, a seleção é substituída</small></span></label>` : ""}
      <label class="tog"><input type="checkbox" id="xpOpRk"${st.rkXPMarcado ? " checked" : ""}> <span><b>Calcular um ranking</b> com estes fundos (as pontuações entram no gráfico de quadrantes)</span></label>
      <label class="xp-calc-mod" id="xpOpModBox"${st.rkXPMarcado ? "" : " hidden"}>Tipo de cálculo do ranking <select id="xpOpModelo">${opModelos}</select></label>
    </div>` + (ok.length > 150 ? `<p class="nota">Com muitos fundos o cálculo pode levar alguns minutos na primeira vez (depois fica guardado neste computador).</p>` : ""), "Calcular");
  if (!r) return;
  const met = $("#xpOpMet").checked, rk = $("#xpOpRk").checked, modelo = $("#xpOpModelo").value;
  if (!met && !rk) return;
  if ($("#xpOpJuntar")?.checked) ok.push(...extras);                     // juntar: os de fora entram nas métricas e no ranking
  st.rkXPMarcado = rk; if (rk) st.rkXPModelo = modelo;
  if (met) { st.sel = []; adicionar(ok); atualizarSidebar(); atualizarXPSelInfo(); await calcular(); if (carga.interrompida) return;
    if (!$("#secROA").hidden) $("#secROA").scrollIntoView({ block: "start", behavior: rolagemSuave() }); }      // o resultado aparece logo abaixo da visão geral
  if (rk) {
    await calcularRankingXP(ok, modelo);
    if (st.ctx && st.roaEixo === "sharpe") st.roaEixo = "rkTotal";            // para já cruzar o ROA com a pontuação
    renderROA();
  }
}
// ranking temporário "⚡ Seleção Fundos XP": não fica salvo; aparece também na página de Rankings
const NOME_RK_XP = "⚡ Seleção Fundos XP";
const rankingXP = () => st.rk?.lista.find((x) => x._xp) || null;
async function calcularRankingXP(cnpjs, modelo) {
  const R = await calcularRankingTemp(cnpjs, modelo, NOME_RK_XP, "_xp");
  if (R) st.rkXPAviso = `Ranking "${R.nome}" calculado com ${R.ordem.length} fundo${pl(R.ordem.length)} (${R.M.nome}); veja também na página Rankings.`;
}
// ranking temporário (não fica salvo): entra primeiro na lista dos calculados, no lugar do anterior com a mesma marca ("_xp", "_env")
async function calcularRankingTemp(cnpjs, modelo, nome, marca) {
  await chartPronto;
  const P = await preRk([{ modelo, cnpjs }]);
  if (P) {                                                                 // pré-calculado: não baixa as cotas de todos os fundos
    const R = montarRankingPre(nome, { modelo, cnpjs }, P); R[marca] = true;
    st.rk = { lista: [R, ...(st.rk?.lista || []).filter((x) => !x[marca])], fundos: new Map(st.rk?.fundos || []), ativo: 0 }; semZoom("gRkJM");
    renderRankings(); renderCarteira(); atualizarEspaco();
    return R;
  }
  abrirCarga(cnpjs); $("#cargaTit").textContent = `Ranking: carregando ${cnpjs.length} fundo${pl(cnpjs.length)}`;
  try {
    const fundos = await carregarFundosCancelavel(cnpjs, (feitos, total, ev) => atualizarCarga(feitos, total, ev));
    faseCarga(`calculando o ranking (${modeloDe(modelo).nome})…`, 95); await pausa();
    const R = montarRanking(nome, { modelo, cnpjs }, fundos); R[marca] = true;
    const todos = new Map(st.rk?.fundos || []); for (const [c, f] of fundos) todos.set(c, f);
    st.rk = { lista: [R, ...(st.rk?.lista || []).filter((x) => !x[marca])], fundos: todos, ativo: 0 }; semZoom("gRkJM");
    renderRankings(); renderCarteira(); fecharCarga(); atualizarEspaco();
    return R;
  } catch (e) { if (e.message !== INTERROMPIDO) console.error(e); fecharCarga(e.message); return null; }
}
document.addEventListener("change", (e) => { if (e.target.id === "xpOpRk") $("#xpOpModBox").hidden = !e.target.checked; });
document.addEventListener("click", (e) => {
  const a = e.target.closest?.("[data-acao-sel]"); if (a) { $("#" + a.dataset.acaoSel).click(); return; }
  if (e.target.closest?.("#xpCalcTodos")) { selecionarECalcular([...st.xp.keys()], "Todos os fundos da XP"); return; }
  const g = e.target.closest?.(".xp-barra");
  if (g && e.detail !== 0 && xpArrasto.tipo === "mouse") return;          // com o mouse, quem marca é o arrasto (abaixo)
  if (g) { const x = xpGrupos.get(g.dataset.xpg); if (!x) return;
    const sel = st.xpFiltros.get(x.titulo) || st.xpFiltros.set(x.titulo, new Set()).get(x.titulo);
    sel.has(x.rot) ? sel.delete(x.rot) : sel.add(x.rot);
    const idB = g.dataset.xpg; redesenharMantendo($("#xpGeral"), renderXPGeral); $(`.xp-barra[data-xpg="${idB}"]`)?.focus({ preventScroll: true }); return; }
  if (e.target.closest?.("#xpFiltroLimpar")) { st.xpFiltros.clear(); redesenharMantendo($("#xpGeral"), renderXPGeral); return; }
  if (e.target.closest?.("#xpExtrasBtn")) { st.xpExtrasAberto = !st.xpExtrasAberto; $("#xpExtras").hidden = !st.xpExtrasAberto; $("#xpExtrasBtn").setAttribute("aria-expanded", st.xpExtrasAberto); return; }
  const tx = e.target.closest?.("[data-xpextra-tirar]");
  if (tx) { st.xpAdicionados.delete(tx.dataset.xpextraTirar); remover(tx.dataset.xpextraTirar); renderFichaXP(); return; }
  if (e.target.closest?.("[data-xpextra-todos]")) {
    const ex = extrasXP(fundosFiltradosXP());
    confirmar("Tirar da seleção?", `Tirar da seleção os ${ex.length} fundos que estão fora dos filtros?`, "Tirar").then((ok) => {
      if (!ok) return; const fora = new Set(ex); for (const c of ex) st.xpAdicionados.delete(c);
      st.sel = st.sel.filter((c) => !fora.has(c)); st.xpExtrasAberto = false; atualizarSidebar(); renderFichaXP(); });
    return; }
  // clique fora da lista (e fora das janelas que ela abre, como o painel do fundo) fecha a lista
  if (st.xpExtrasAberto && !e.target.closest?.("#xpExtras, dialog")) { st.xpExtrasAberto = false; const x = $("#xpExtras"); if (x) { x.hidden = true; $("#xpExtrasBtn")?.setAttribute("aria-expanded", "false"); } }
  if (e.target.closest?.("#xpFiltroCalc")) {
    const desc = [...st.xpFiltros].filter(([, r]) => r.size).map(([t, r]) => `${t.replace(/ \(.*\)$/, "")}: ${descFiltro(t, r)}`).join(" · ");
    selecionarECalcular(fundosFiltradosXP() || [], desc); return; }
});
// ---------- ROA × métrica (ROA no eixo Y; eixo X escolhido nos botões)
st.roaEixo = "sharpe";
const EIXOS_ROA = {
  sharpe: { titulo: "Sharpe (sobre o CDI)", curto: "Sharpe", melhor: 1, bom: "Sharpe alto", ruim: "Sharpe baixo", fmt: (v) => br(v, 2), valor: (l) => l["Sharpe Anualizado"] },
  prazo: { titulo: "Prazo de resgate (dias: cotização + liquidação)", curto: "prazo de resgate", melhor: -1, bom: "resgate rápido", ruim: "resgate lento", fmt: (v) => br(v, 0), valor: (l, q) => { const a = prazoDias(q["Cotização"]), b = prazoDias(q["Liquidação"]); return a == null && b == null ? null : Math.floor(a || 0) + Math.floor(b || 0); } },
  risco: { titulo: "Risco XP", curto: "risco XP", melhor: -1, bom: "risco baixo", ruim: "risco alto", fmt: (v) => br(v, 0), valor: (l, q) => q.Risco },
  dor: { titulo: "Índice de Dor", curto: "índice de dor", melhor: -1, bom: "dor baixa", ruim: "dor alta", fmt: br3, casasEixo: 3, valor: (l) => l["Índice de Dor"] },
  jm: { titulo: "Mediana da janela móvel (diferença a.a. contra o benchmark)", curto: "mediana da janela móvel", melhor: 1, bom: "janela móvel alta", ruim: "janela móvel baixa", fmt: (v) => brPct(v, 1),
    valor: (l) => st.res?.jm?.porFundo.find((x) => x.c === l._c)?.resumo?.med?.dif ?? null },
};
// todas as métricas com valor que dá para cruzar com o ROA: as escolhidas acima + dados da XP + métricas calculadas
const ROA_MENOR_MELHOR = new Set(["Volatilidade", "No. de estouros", "Duração Total", "Duração da Queda", "Duração da Recuperação", "Dias em Underwater Atual",
  "Maior Período em Dias Underwater", "Períodos 21d-30d", "Períodos 31d-60d", "Períodos 61d-90d", "Períodos 91d-120d", "Períodos acima de 120d", "Beta"]);
const ROA_FORA = new Set(["Cota Inicial", "Cota Final", "Poço", "Máxima anterior", "Sharpe Anualizado", "Índice de Dor"]);    // níveis de cota e as que já têm atalho
const ROA_GRUPOS = { Rentabilidade: "Rentabilidade", VaR: "Risco · VaR", Risco: "Risco", MDD: "Drawdown", Underwater: "Underwater", IBOV: "Contra o IBOV", Outras: "Outras métricas", "Captação": "Captação" };
// pontuações do ranking calculado na página XP (0 a 100 na geral; pontos por grupo)
function eixosRankingXP() {
  const R = rankingXP(); if (!R) return {};
  const por = new Map(R.ordem.map((x) => [x.id, x])), g = `Ranking · ${R.M.nome}`;
  const um = (titulo, curto, f, melhor = 1, fmt = (v) => br(v, 1)) => ({ titulo, curto, melhor, grupo: g, bom: "", ruim: "", fmt, fem: true, valor: (l) => { const x = por.get(l._c); return x ? f(x) : null; } });
  return {
    rkTotal: um("Pontuação geral do ranking (0 a 100)", "pontuação geral", (x) => x.total),
    rkPerf: um("Pontuação de performance", "pontuação de performance", (x) => x.grupos.Performance),
    rkCons: um("Pontuação de consistência", "pontuação de consistência", (x) => x.grupos["Consistência"]),
    rkRisco: um("Pontuação de risco", "pontuação de risco", (x) => x.grupos.Risco),
    rkPos: um("Posição no ranking (1 = melhor)", "posição no ranking", (x) => x.pos, -1, (v) => `${br(v, 0)}º`),
  };
}
function eixosROA() {
  const fmtT = FORMATO_QUAD;
  const xp = (titulo, curto, melhor, chave, fmt, div = 1) => ({ titulo, curto, melhor, grupo: "Dados da XP", bom: `${curto} ${melhor > 0 ? "alto" : "baixo"}`, ruim: `${curto} ${melhor > 0 ? "baixo" : "alto"}`,
    fmt, valor: (l, q) => (q[chave] == null ? null : q[chave] / div) });
  const out = {
    roa: { titulo: "ROA (% a.a.)", curto: "ROA", melhor: 1, grupo: "Principais", zeroMin: true, pct: true, fmt: (v) => brPct(v, 2), valor: (l, q) => (q.ROA == null ? null : q.ROA / 100) },
    sharpe: { ...EIXOS_ROA.sharpe, grupo: "Principais" }, dor: { ...EIXOS_ROA.dor, grupo: "Principais" },     // Índice de Dor é número (0,001), não %
    prazo: { ...EIXOS_ROA.prazo, grupo: "Dados da XP" }, risco: { ...EIXOS_ROA.risco, grupo: "Dados da XP" },
    taxaAdm: xp("Taxa de administração (% a.a.)", "taxa de adm.", -1, "Taxa adm.", (v) => brPct(v, 2), 100),
    taxaPerf: xp("Taxa de performance (%)", "taxa de perf.", -1, "Taxa perf.", (v) => brPct(v, 0), 100),
    minimo: xp("Aplicação mínima (R$)", "aplicação mínima", -1, "Aplicação mín.", (v) => `R$ ${br(v, 0)}`),
    jm: { ...EIXOS_ROA.jm, grupo: "Janela móvel" },
    ...eixosRankingXP(),
    volCli: { titulo: "Volume dos clientes (R$, escala logarítmica)", curto: "volume dos clientes", melhor: 1, grupo: "Clientes", bom: "volume alto", ruim: "volume baixo", log: true, mi: true,
      fmt: (v) => (v >= 1e6 ? `R$ ${br(v / 1e6, v >= 1e7 ? 0 : 1)} mi` : `R$ ${br(v / 1e3, 0)} mil`), valor: (l, q) => (q["Volume clientes"] > 0 ? q["Volume clientes"] : null) },
    qtdCli: { titulo: "Quantidade de clientes (escala logarítmica)", curto: "quantidade de clientes", melhor: 1, grupo: "Clientes", bom: "muitos clientes", ruim: "poucos clientes", log: true,
      fmt: (v) => br(v, 0), valor: (l, q) => (q.Clientes > 0 ? q.Clientes : null) },
  };
  for (const [g, n, t] of COLUNAS) {
    if (!fmtT[t] || ROA_FORA.has(n) || !ROA_GRUPOS[g]) continue;
    const melhor = ROA_MENOR_MELHOR.has(n) ? -1 : 1;
    out[`m:${n}`] = { titulo: t === "pct" ? `${n} (%)` : n, curto: n, melhor, grupo: ROA_GRUPOS[g], bom: `${n}: melhor`, ruim: `${n}: pior`, fmt: fmtT[t], pct: t === "pct", mi: t === "valor", valor: (l) => l[n] };
  }
  return out;
}
// opções da caixa: só métricas com valor para pelo menos 2 fundos com ROA
function opcoesROA() {
  if (!st.ctx || !st.xp) return [];
  const linhas = st.ctx.dados.linhas.map((l) => [l, camposXP(l._c)]);
  return Object.entries(eixosROA()).filter(([, E]) => linhas.filter(([l, q]) => Number.isFinite(E.valor(l, q))).length >= 2)
    .map(([k, E]) => ({ tipo: "m", v: k, rot: E.titulo, grupo: E.grupo }));
}
// gráfico de quadrantes com eixos e tamanho escolhidos (padrão: Y = ROA, X = Sharpe, tamanho = volume dos clientes)
st.eixoY = "roa"; st.roaTam = "volCli";
function renderROA() {
  const sec = $("#secROA");
  if (!st.xp || !st.ctx) { sec.hidden = true; return; }
  sec.hidden = false;
  const cat = eixosROA(), EX = cat[st.roaEixo] || cat.sharpe, EY = cat[st.eixoY] || cat.roa;
  const temClientes = st.ctx.dados.linhas.some((l) => camposXP(l._c).Clientes != null);
  if (!temClientes) { st.roaSoCli = false; if (["volCli", "qtdCli"].includes(st.roaTam)) st.roaTam = ""; }
  const ET = st.roaTam ? cat[st.roaTam] : null;
  definirCombo("cbROA", EX.titulo); definirCombo("cbEixoY", EY.titulo); definirCombo("cbTam", ET ? ET.titulo : "Igual para todos");
  $("#roaSoCliBox").hidden = !temClientes; $("#roaSoCli").checked = !!st.roaSoCli;
  const algum = st.ctx.dados.linhas.some((l) => casa(st.destaque, l.Fundo, l.CNPJ));
  let semX = 0, semY = 0, semCli = 0;
  const pts = [];
  for (const l of st.ctx.dados.linhas) {
    const q = camposXP(l._c);
    if (st.roaSoCli && !(q.Clientes > 0)) { semCli++; continue; }
    const y = EY.valor(l, q); if (y == null || !Number.isFinite(y) || (EY.log && y <= 0)) { semY++; continue; }
    const x = EX.valor(l, q); if (x == null || !Number.isFinite(x) || (EX.log && x <= 0)) { semX++; continue; }
    const marcado = algum && casa(st.destaque, l.Fundo, l.CNPJ);
    // ênfase, não uma cor por fundo (dezenas de cores não se distinguem): todos na mesma cor, o destacado em dourado
    pts.push({ _c: l._c, nome: q["XP Nome"] ? String(q["XP Nome"]).toLocaleUpperCase("pt-BR") : st.res.apelidos[l._c], cor: marcado ? OURO : corBolha(), alfa: marcado ? "" : "b3", x, y, tipo: "fundo",
      forte: marcado, apagado: algum && !marcado, t: ET ? ET.valor(l, q) : null, cli: q.Clientes, vol: q["Volume clientes"] });
  }
  // tabela à direita do gráfico (nome, eixo Y, eixo X e tamanho); o filtro dela vale também para os pontos do gráfico
  const tipoQ = (E) => (E.pct ? "pct" : E.mi ? "valor" : "num");
  // título curto (máx. 2 linhas) com a unidade; o título completo aparece ao passar o mouse
  const titCurto = (E) => {                                  // até 2 linhas equilibradas: "Volume dos" / "clientes (R$)"
    const n = E.curto.charAt(0).toLocaleUpperCase("pt-BR") + E.curto.slice(1), un = E.pct ? "(%)" : E.mi ? "(R$)" : "";
    const pal = `${n}${un ? " " + un : ""}`.split(" "); if (pal.join(" ").length <= 12) return [pal.join(" ")];
    let melhor = 1, dif = Infinity;
    for (let i = 1; i < pal.length; i++) { const d = Math.abs(pal.slice(0, i).join(" ").length - pal.slice(i).join(" ").length); if (d < dif) { dif = d; melhor = i; } }
    return [pal.slice(0, melhor).join(" "), pal.slice(melhor).join(" ")];
  };
  const colQ = (chave, E) => ({ chave, nome: E.titulo, linhas: titCurto(E), dica: E.titulo, tipo: tipoQ(E), escala: E.mi ? 1e-6 : undefined, crescente: E.melhor < 0,
    html: (v) => (Number.isFinite(v) ? esc(E.fmt(v)) : "–") });
  const colsQ = [{ chave: "Fundo", nome: "Fundo", tipo: "txt", titulo: () => "", html: (v, l) => `<span class="lk-fundo" tabindex="0" role="button" data-mini="${esc(l._c)}">${esc(v)}</span>` },
    colQ("y", EY), colQ("x", EX), ...(ET ? [colQ("t", ET)] : [])];
  const linhasQ = pts.map((p) => ({ _c: p._c, Fundo: p.nome, y: p.y, x: p.x, t: Number.isFinite(p.t) ? p.t : null }));
  const vivos = new Set(filtrarLinhas("quad", colsQ, linhasQ).map((l) => l._c)), totalQ = pts.length;
  for (let i = pts.length - 1; i >= 0; i--) if (!vivos.has(pts[i]._c)) pts.splice(i, 1);
  const ordQ = ordenar(linhasQ, "quad", colsQ);
  $("#quadTab").innerHTML = tabelaHTML({ colunas: colsQ, linhas: ordQ, fixas: 1, larguras: [150], ordenavel: "quad", altura: 470,
    destacar: ordQ.map((l) => algum && casa(st.destaque, l.Fundo)) });
  // tamanho: área proporcional ao valor; valor ≤ 0 ou ausente = ponto vazado; métrica toda negativa (ex.: quedas) usa o valor sem sinal
  const R_MIN = 4, R_MAX = 28;
  if (ET) {
    const vals = pts.map((p) => p.t).filter(Number.isFinite), modulo = vals.length > 0 && vals.every((v) => v <= 0);
    const mag = (v) => (Number.isFinite(v) ? (modulo ? Math.abs(v) : Math.max(v, 0)) : 0), maxB = Math.max(0, ...pts.map((p) => mag(p.t)));
    const raio = (m) => (m > 0 && maxB > 0 ? R_MIN + (R_MAX - R_MIN) * Math.sqrt(m / maxB) : R_MIN);
    for (const p of pts) { const m = mag(p.t); p.r = raio(m); p.vazio = !(m > 0); p.alfa = p.vazio ? "" : "B3"; }
    pts.sort((a, b) => b.r - a.r);                                       // grandes desenhadas primeiro (ficam por baixo)
    const refs = maxB > 0 ? [maxB, maxB / 4, maxB / 25] : [];
    $("#roaLegBolhas").innerHTML = `<span class="nota">Área da bolha proporcional a <b>${esc(ET.curto)}</b>${modulo ? " (valor sem o sinal)" : ""}:</span>` +
      refs.map((m) => { const d = 2 * raio(m); return `<span class="rb-item"><i style="width:${d.toFixed(0)}px;height:${d.toFixed(0)}px"></i>${esc(ET.fmt(modulo ? -m : m))}</span>`; }).join("") +
      `<span class="rb-item"><i class="rb-vazio" style="width:${2 * R_MIN}px;height:${2 * R_MIN}px"></i>sem valor${modulo ? "" : " ou ≤ 0"}</span>`;
  }
  $("#roaLegBolhas").hidden = !ET;
  // quadrantes nas medianas; numeração cartesiana (1 = superior direito, sentido anti-horário)
  const medX = mediana(pts.map((p) => p.x)), medY = mediana(pts.map((p) => p.y)), cont = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const p of pts) { const xa = p.x > medX, ya = p.y > medY; cont[xa ? (ya ? 1 : 4) : (ya ? 2 : 3)]++; }
  const lado = (E, alto) => `${E.curto} ${alto ? (E.fem ? "alta" : "alto") : (E.fem ? "baixa" : "baixo")}`, qual = (xa, ya) => (xa === (EX.melhor >= 0)) + (ya === (EY.melhor >= 0));
  const rot = {}, verde = [], vermelho = [];
  for (const [n, xa, ya] of [[1, true, true], [2, false, true], [3, false, false], [4, true, false]]) {
    const qq = qual(xa, ya); rot[n] = `${n} · ${qq === 2 ? "✓ " : qq === 0 ? "✗ " : ""}${lado(EY, ya)} · ${lado(EX, xa)}`;
    if (qq === 2) verde.push(n); if (qq === 0) vermelho.push(n);
  }
  const quad = pts.length >= 2 && medX != null && medY != null ? { x: medX, y: medY, melhorX: EX.melhor, melhorY: EY.melhor, rotulos: rot } : null;
  $("#roaNota").innerHTML = esc(`${pts.length} fundo${pl(pts.length)} no gráfico${pts.length !== totalQ ? ` (filtro da tabela: ${pts.length} de ${totalQ})` : ""} · período ${rotPer(st.perAtivo)} (${fmtData(st.ctx.dIni)} a ${fmtData(st.ctx.dFim)})`) +
    (quad ? ` · medianas: ${esc(EY.curto)} <b>${esc(EY.fmt(medY))}</b> · ${esc(EX.curto)} <b>${esc(EX.fmt(medX))}</b> —
      ${[1, 2, 3, 4].map((n) => `<span class="roa-q${verde.includes(n) ? " bom" : vermelho.includes(n) ? " ruim" : ""}">Q${n}: ${cont[n]}</span>`).join(" · ")}` : "") +
    esc((semCli ? ` · ${semCli} sem clientes (ocultos)` : "") + (semY ? ` · ${semY} sem ${EY.curto}` : "") + (semX ? ` · ${semX} sem ${EX.curto}` : "") +
      ([st.roaEixo, st.eixoY].includes("jm") && !st.res?.jm ? " · calcule a janela móvel na seção abaixo para ver a mediana" : "") + ". Arraste ou use a lupa para dar zoom.") +
    (rankingXP() ? ` <span class="nota">${esc(st.rkXPAviso || "")}</span>` : "");
  // marcas dos eixos: percentuais (e números pequenos, como o Índice de Dor) com casas conforme o espaçamento —
  // não repete rótulos com valores pequenos ou com zoom
  const casasPasso = (ticks, escala, padrao, min, max) => { const passo = ticks?.length > 1 ? Math.abs(ticks[1].value - ticks[0].value) * escala : padrao;
    return Math.min(max, Math.max(min, Math.ceil(-Math.log10(passo || padrao)))); };
  const tick = (E) => (E.pct ? (v, i, ticks) => brPct(v, casasPasso(ticks, 100, 0.01, E.zeroMin ? 2 : 1, 4))
    : E.casasEixo ? (v, i, ticks) => br(v, casasPasso(ticks, 1, 0.001, E.casasEixo, 6)) : E.fmt);
  graficoRR("gROA", pts, { fmtX: tick(EX), tituloX: EX.titulo, refX: null, fmtY: tick(EY), tituloY: EY.titulo, yMin: EY.zeroMin ? 0 : null, quad, xLog: !!EX.log, yLog: !!EY.log,
    rotulo: (it) => { const p = pts.find((x) => x.nome === it.raw.nome) || {};
      return `${it.raw.nome}: ${EY.curto} ${EY.fmt(it.parsed.y)} · ${EX.curto} ${EX.fmt(it.parsed.x)}` + (ET && Number.isFinite(p.t) ? ` · ${ET.curto} ${ET.fmt(p.t)}` : "") +
        (p.cli != null && st.roaTam !== "qtdCli" && st.roaTam !== "volCli" ? ` · ${br(p.cli, 0)} cliente${pl(p.cli)}` : ""); } });
}

document.addEventListener("change", (e) => {
  if (e.target.id === "roaBolha") { st.roaBolha = e.target.value; renderROA(); }
  if (e.target.id === "roaSoCli") { st.roaSoCli = e.target.checked; semZoom("gROA"); renderROA(); }
});
st.roaBolha = "";

st.roaSoCli = false;

// ---------- marcar várias barras arrastando o mouse (como numa planilha): do primeiro ao último item, no mesmo quadro
// começar numa barra já marcada desmarca o intervalo; o resultado vale ao soltar o botão
const xpArrasto = { tipo: "", ativo: false };
document.addEventListener("pointerdown", (e) => {
  xpArrasto.tipo = e.pointerType;
  const b = e.target.closest?.(".xp-barra"); if (!b || e.pointerType !== "mouse" || e.button !== 0) return;
  e.preventDefault();                                                    // não seleciona texto enquanto arrasta
  // só as barras visíveis: as escondidas pela busca da aba de classificações não entram no intervalo
  const card = b.closest(".xp-card"), barras = [...card.querySelectorAll(".xp-barra:not([hidden])")], ini = barras.indexOf(b);
  const { titulo } = xpGrupos.get(b.dataset.xpg) || {}; if (!titulo) return;
  const sel = st.xpFiltros.get(titulo) || st.xpFiltros.set(titulo, new Set()).get(titulo);
  Object.assign(xpArrasto, { ativo: true, card, barras, ini, fim: ini, titulo, base: new Set(sel), marcar: b.getAttribute("aria-pressed") !== "true" });
  aplicarArrastoXP();
});
document.addEventListener("pointermove", (e) => {
  if (!xpArrasto.ativo) return;
  const b = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".xp-barra");
  if (!b || b.closest(".xp-card") !== xpArrasto.card) return;
  const i = xpArrasto.barras.indexOf(b); if (i < 0 || i === xpArrasto.fim) return;
  xpArrasto.fim = i; aplicarArrastoXP();
});
document.addEventListener("pointerup", () => {
  if (!xpArrasto.ativo) return;
  xpArrasto.ativo = false;
  const idB = xpArrasto.barras[xpArrasto.fim]?.dataset.xpg;
  redesenharMantendo($("#xpGeral"), renderXPGeral);                      // atualiza a barra de filtros e as contagens
  if (idB) $(`.xp-barra[data-xpg="${idB}"]`)?.focus({ preventScroll: true });
});
function aplicarArrastoXP() {
  const { ini, fim, barras, base, marcar, titulo } = xpArrasto, sel = new Set(base);
  const [a, b] = ini <= fim ? [ini, fim] : [fim, ini];
  barras.forEach((el, i) => { const rot = xpGrupos.get(el.dataset.xpg)?.rot; if (i >= a && i <= b && rot != null) marcar ? sel.add(rot) : sel.delete(rot); });
  st.xpFiltros.set(titulo, sel);
  barras.forEach((el) => el.setAttribute("aria-pressed", String(sel.has(xpGrupos.get(el.dataset.xpg)?.rot))));   // retorno visual durante o arrasto
}

// ============================== grupos e rankings salvos na conta (Apps Script) ==============================
// st.nuvem = { itens: [{ id, tipo, nome, autor, meu, compartilhado, atualizado, conteudo }] } (só com login)
st.nuvem = null;
async function carregarNuvem() {
  const token = lerSessaoEquipe(); if (!token) return;
  const r = await apiEquipe("salvos", { token });
  if (!r.ok) { if (r.erro && !/Ação desconhecida/.test(r.erro)) avisoSel(`<span class="neg">Grupos e rankings da conta: ${esc(r.erro)}</span>`); fimAguardoRk(); return; }
  st.nuvem = { itens: (Array.isArray(r.itens) ? r.itens : []).map(itemNuvemSeguro).filter(Boolean), admin: r.admin === true };   // admin: pode fixar rankings para a equipe
  const fv = st.nuvem.itens.find((x) => x.tipo === "favoritos" && x.meu);
  if (fv?.conteudo?.chaves) { for (const k of fv.conteudo.chaves) st.favs.add(k); salvar("favoritos", [...st.favs]); }
  atualizarListasSalvos();
  rankingsAoAbrir();
}
// retorno visual das ações na conta (salvar, compartilhar, enviar, copiar, apagar): o botão clicado fica "ocupado" (girando e
// desligado) até o servidor responder, e um aviso no rodapé mostra "Salvando na conta…" e depois "Salvo na conta ✓"
let botaoAcao = null, acoesNaConta = 0, tAvisoConta;
// a janela de confirmação ("Excluir?", "Substituir?") não conta: quem fica ocupado é o botão que a abriu
document.addEventListener("click", (e) => { const b = e.target.closest?.("button, label.tog"); if (b && !b.closest("#dlgPergunta")) { botaoAcao = b; b._clique = Date.now(); } }, true);
function avisoConta(txt, girando) {
  let el = $("#avisoConta");
  if (!el) { el = document.createElement("div"); el.id = "avisoConta"; el.className = "aviso-conta"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite"); }
  (document.querySelector("dialog[open]") || document.body).append(el);       // dentro da janela aberta, para não ficar atrás dela
  el.innerHTML = (girando ? '<span class="gira" aria-hidden="true"></span>' : ico("ok")) + esc(txt); el.hidden = false;
  clearTimeout(tAvisoConta); if (!girando) tAvisoConta = setTimeout(() => { el.hidden = true; }, 1800);
}
function inicioAcaoConta(texto) {
  acoesNaConta++; document.documentElement.classList.add("salvando-conta"); avisoConta(texto, true);
  const b = botaoAcao; if (!b || !b.isConnected || Date.now() - b._clique > 15000 || b.classList.contains("ocupado")) return null;
  const campo = b.tagName === "LABEL" ? b.querySelector("input") : b;
  b.classList.add("ocupado"); b.setAttribute("aria-busy", "true"); if (campo) campo.disabled = true;
  return () => { b.classList.remove("ocupado"); b.removeAttribute("aria-busy"); if (campo) campo.disabled = false; };
}
function fimAcaoConta(soltar, ok, texto) {
  soltar?.();
  if (--acoesNaConta > 0) return;
  acoesNaConta = 0; document.documentElement.classList.remove("salvando-conta");
  if (ok) avisoConta(texto, false); else $("#avisoConta") && ($("#avisoConta").hidden = true);
}
async function salvarNaNuvem(item) {
  const token = lerSessaoEquipe(); if (!token || !st.nuvem) return { ok: false, erro: "Entre na área da equipe para salvar na conta." };
  const soltar = inicioAcaoConta("Salvando na conta…");
  let r; try { r = await apiEquipe("salvar", { token, item }); } finally { fimAcaoConta(soltar, r?.ok, "Salvo na conta"); }
  if (r.ok) { r.item = itemNuvemSeguro(r.item); if (r.item) st.nuvem.itens = [...st.nuvem.itens.filter((x) => x.id !== r.item.id), r.item]; atualizarListasSalvos(); }
  else if (/Ação desconhecida/.test(r.erro || "")) r.erro = "O Apps Script precisa ser atualizado (versão 2026-10-08.9 ou mais nova) para salvar na conta.";
  return r;
}
async function apagarDaNuvem(id) {
  const token = lerSessaoEquipe(); if (!token) return { ok: false, erro: "Entre na área da equipe." };
  const soltar = inicioAcaoConta("Excluindo da conta…");
  let r; try { r = await apiEquipe("apagarSalvo", { token, id }); } finally { fimAcaoConta(soltar, r?.ok, "Excluído da conta"); }
  if (r.ok && st.nuvem) { st.nuvem.itens = st.nuvem.itens.filter((x) => x.id !== id); atualizarListasSalvos(); }
  return r;
}
function atualizarListasSalvos() {
  if ($("#dlgGrupos").open) renderGrupos();
  if ($("#dlgCarteiras")?.open) renderCarteirasSalvas();
  if (painelRkAberto() && !rkEd.aberto) renderRkLista();
  if (painelRkAberto() && !$("#rkModelosBox").hidden) renderModelos();      // tipos de cálculo da conta
  resumoLateralRk();
}
// selo "onde está": só neste computador · na sua conta (compartilhado ou só você) · de um colega
function seloOrigem(x) {
  if (x._origem === "meu") return `<span class="sv sv-meu" title="Guardado na sua conta: aparece em qualquer computador em que você entrar">${ico("nuvem")}Na sua conta · ${x._comp ? "compartilhado" : "só você"}</span>`;
  if (x._origem === "equipe") return `<span class="sv sv-eq" title="Salvo e compartilhado por ${esc(x._autor)}">${ico("pessoas")}${esc(x._autor)}</span>`;
  return `<span class="sv sv-local" title="Guardado só neste navegador, neste computador: some se o navegador apagar os dados">${ico("pc")}Só neste navegador</span>`;
}

// ============================== favoritos (grupos, rankings e carteiras) ==============================
// chave: "id:<id>" para itens da conta (sincroniza entre computadores) ou "local:<tipo>:<nome>" para os deste computador
st.favs = new Set(pref("favoritos", [])); st.soFav = { rk: false };
const chaveFav = (tipo, x) => (x?._id ? `id:${x._id}` : `local:${tipo}:${x?._nome}`);
const ehFav = (tipo, x) => !!x && st.favs.has(chaveFav(tipo, x));
function botaoFav(tipo, x) {
  const on = ehFav(tipo, x);
  return `<button type="button" class="fav" data-fav="${esc(chaveFav(tipo, x))}" aria-pressed="${on}" title="${on ? "Tirar dos favoritos" : "Marcar como favorito"}" aria-label="${on ? "Tirar dos favoritos" : "Marcar como favorito"}: ${esc(x._nome)}">${on ? "★" : "☆"}</button>`;
}
let favTimer = null;
function gravarFavs() {
  salvar("favoritos", [...st.favs]);
  if (!st.nuvem) return;
  clearTimeout(favTimer);                                                // várias estrelas seguidas = um pedido só
  favTimer = setTimeout(() => {
    const ex = st.nuvem?.itens.find((x) => x.tipo === "favoritos" && x.meu);
    salvarNaNuvem({ id: ex?.id, tipo: "favoritos", nome: "Favoritos", compartilhado: false, conteudo: { chaves: [...st.favs].filter((k) => k.startsWith("id:")) } });
  }, 800);
}
function alternarFav(k) { st.favs.has(k) ? st.favs.delete(k) : st.favs.add(k); gravarFavs(); atualizarListasSalvos(); }
// item do computador enviado para a conta: a estrela vai junto
function moverFav(tipo, nome, novoId) { const k = `local:${tipo}:${nome}`; if (st.favs.delete(k)) { st.favs.add(`id:${novoId}`); gravarFavs(); } }
document.addEventListener("click", (e) => { const b = e.target.closest?.("button.fav[data-fav]"); if (b) { e.stopPropagation(); alternarFav(b.dataset.fav); } }, true);
document.addEventListener("change", (e) => {
  if (e.target.id === "grSoFav") renderGrupos();
  if (e.target.id === "rkSoFav") { st.soFav.rk = e.target.checked; renderRkLista(); }
  if (e.target.id === "ctSoFav") renderCarteirasSalvas();
});

// ============================== carteiras salvas ==============================
// cópia completa da carteira montada (ativos e pesos, referência, rebalanceamento, valor inicial e período)
const lerCarteirasLocais = () => mapaSeguro(pref("carteirasSalvas", {}), carteiraSalvaSegura);
function lerCarteiras() {
  return juntarSalvos(lerCarteirasLocais(), "carteira", (it) => ({ cart: it.conteudo?.cart || it.conteudo || {} }));
}
const copiaCart = () => JSON.parse(JSON.stringify({ itens: st.cart.itens, ref: st.cart.ref, rebal: st.cart.rebal, valor: st.cart.valor }));   // sem o período: ao carregar vale o da página
const nomeAtivo = (it) => (it.tipo === "i" ? nomeIndice(it.v) : curto(st.porCnpj.get(it.v)?.NOME || cnpjFmt(it.v), 44));
function abrirCarteirasSalvas() { renderCarteirasSalvas(); $("#dlgCarteiras").showModal(); $("#ctNome").focus(); }
function renderCarteirasSalvas() {
  const g = lerCarteiras(), logado = !!st.nuvem;
  const nomes = nomesOrdenados(g, "carteira", $("#ctSoFav").checked);
  $("#ctN").textContent = st.cart.itens.length;
  $("#ctSalvar").disabled = !st.cart.itens.length; $("#ctSalvar").textContent = logado ? "Salvar carteira na conta" : "Salvar carteira";
  $("#ctCompBox").hidden = !logado;
  $("#ctNomes").innerHTML = Object.values(g).filter((x) => x._origem !== "equipe").map((x) => `<option value="${esc(x._nome)}">`).join("");
  $("#ctLista").innerHTML = (logado ? "" : `<p class="nota">Entre na área da equipe para salvar carteiras na sua conta (aparecem em qualquer computador) e ver as dos colegas.</p>`) +
    (!nomes.length ? `<p class="nota">${$("#ctSoFav").checked ? "Nenhuma carteira favorita. Clique na estrela ☆ ao lado de uma carteira." : "Nenhuma carteira salva ainda. Monte uma carteira e salve acima."}</p>` :
    `<table class="tb gr-tab"><thead><tr><th><span class="sr-only">Comparar</span></th><th class="t">Carteira</th><th class="t">Onde está</th><th>Ativos</th><th>Atualizada em</th><th class="t">Carregar</th><th class="t"><span class="sr-only">Ações</span></th></tr></thead><tbody>${nomes.map((n) => {
      const x = g[n], k = esc(n), itens = x.cart?.itens || [], aberto = renderCarteirasSalvas.aberto === n;
      const acoes = x._origem === "local" ? (logado ? `<button class="sec mini-btn" data-ct-up="${k}" type="button" title="Guarda na sua conta: aparece em qualquer computador">${ico("nuvem")}Enviar para a conta</button> ` : "") +
          `<button class="cart-rm" data-ct-del="${k}" type="button" title="Excluir carteira" aria-label="Excluir a carteira ${esc(x._nome)}">${ico("lixo")}</button>`
        : x._origem === "meu" ? `<button class="sec mini-btn" data-ct-comp="${k}" type="button">${x._comp ? ico("cadeado") + "Deixar só meu" : ico("pessoas") + "Compartilhar"}</button>
          <button class="cart-rm" data-ct-del="${k}" type="button" title="Excluir da sua conta" aria-label="Excluir a carteira ${esc(x._nome)}">${ico("lixo")}</button>`
        : `<button class="sec mini-btn" data-ct-copia="${k}" type="button" title="Cria uma cópia sua, que você pode alterar">⧉ Copiar para mim</button>`;
      return `<tr class="sv-linha-${x._origem}"><td><label class="tog" title="Marcar para comparar"><input type="checkbox" data-ct-sel="${k}" aria-label="Comparar a carteira ${esc(x._nome)}" ${ctSel.has(n) ? "checked" : ""}></label></td><td class="t">${botaoFav("carteira", x)}<button class="link gr-ver" data-ct-ver="${k}" title="Ver os ativos e pesos">${aberto ? "▾" : "▸"} <b>${esc(x._nome)}</b></button></td>
        <td class="t">${seloOrigem(x)}</td><td>${itens.length}</td><td>${x.atualizado ? new Date(x.atualizado).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : ""}</td>
        <td class="t"><button class="prim mini-btn" data-ct-car="${k}" type="button" title="Substitui a carteira montada agora">Carregar</button></td><td class="t gr-acoes">${acoes}</td></tr>` +
        (aberto ? `<tr class="gr-det"><td colspan="7"><div class="chips">${itens.map((it) => `<span class="chip">${esc(nomeAtivo(it))} · <b>${br(Number(it.peso) || 0, 1)}%</b></span>`).join("")}</div>
          <p class="nota">Referência: ${esc(x.cart.ref?.rot || x.cart.ref?.v || "–")} · rebalanceamento: ${esc({ 0: "nunca", 1: "mensal", 3: "trimestral", 6: "semestral", 12: "anual" }[x.cart.rebal] ?? "–")} · valor inicial: R$ ${br(Number(x.cart.valor) || 0, 0)}</p></td></tr>` : "");
    }).join("")}</tbody></table>`);
  for (const n of [...ctSel]) if (!g[n]) ctSel.delete(n);
  const m = ctSel.size;
  $("#ctComparar").disabled = !m;
  $("#ctComparar").innerHTML = !m ? ico("grafico") + "Calcular ou comparar (marque as carteiras)"
    : m === 1 ? ico("calc") + `Calcular ${esc(g[[...ctSel][0]]?._nome || "a carteira")}` : ico("grafico") + `Comparar ${m} carteiras`;
  salvar("carteirasComp", [...ctSel]);
}
async function salvarCarteiraAtual() {
  const nome = $("#ctNome").value.trim(); if (!nome) { $("#ctNome").focus(); return; }
  if (!st.cart.itens.length) return;
  const g = lerCarteiras(), cart = copiaCart();
  if (st.nuvem) {
    const ex = Object.values(g).find((x) => x._origem === "meu" && x._nome.toLowerCase() === nome.toLowerCase());
    if (ex && !(await confirmar("Substituir a carteira?", `Você já tem na conta a carteira <b>${esc(ex._nome)}</b>. Substituir pela carteira montada agora?`, "Substituir"))) return;
    const r = await salvarNaNuvem({ id: ex?._id, tipo: "carteira", nome, compartilhado: $("#ctComp").checked, conteudo: { cart } });
    if (r.ok) { st.cart.nome = nome; salvarCart(); renderCarteira(); $("#ctNome").value = ""; renderCarteirasSalvas(); $("#cartAviso").innerHTML = `<span class="ok">Carteira "${esc(nome)}" salva na sua conta${$("#ctComp").checked ? " e compartilhada com a equipe" : ""}.</span>`; return; }
    if (!(await salvarAquiEmVezDaConta(r.erro))) return;
  }
  const loc = lerCarteirasLocais();
  if (loc[nome] && !(await confirmar("Substituir a carteira?", `Já existe a carteira <b>${esc(nome)}</b> neste computador. Substituir?`, "Substituir"))) return;
  loc[nome] = { cart, atualizado: new Date().toISOString() }; salvar("carteirasSalvas", loc);
  st.cart.nome = nome; salvarCart(); renderCarteira();
  $("#ctNome").value = ""; renderCarteirasSalvas(); $("#cartAviso").innerHTML = `<span class="ok">Carteira "${esc(nome)}" salva neste computador.</span>`;
}
// ---------- comparação de carteiras salvas: mesmo período da página, uma linha por carteira (pelo nome), com legenda
const ctSel = new Set(pref("carteirasComp", []));
st.cartAbertas = new Set();                                                // carteiras comparadas com a quebra por fundo aberta nos gráficos
function fecharComparacao() {
  st.cartComp = null; st.cartCompRes = null; st.cartAbertas = new Set(); $("#cartCompBanner").hidden = true;
  $("#secCart").classList.remove("comparando"); $("#cartGraf").classList.remove("comparando"); dicasComp();
  renderCarteira();
}
async function compararCarteiras(nomes) {
  const g = lerCarteiras(), defs = nomes.map((n) => g[n]).filter((x) => x?.cart?.itens?.length);
  if (defs.length < 2) return;
  await chartPronto;
  $("#dlgCarteiras").close(); mostrarPagina("carteira");
  const faltam = [...new Set(defs.flatMap((x) => x.cart.itens.filter((it) => it.tipo === "f" && !fundoCart(it.v) && st.porCnpj.has(it.v)).map((it) => it.v)))];
  if (faltam.length) {
    abrirCarga(faltam); $("#cargaTit").textContent = `Comparação: carregando ${faltam.length} fundo${pl(faltam.length)}`;
    try { const novos = await carregarFundosCancelavel(faltam, (feitos, total, ev) => atualizarCarga(feitos, total, ev)); st.cartFundos = new Map([...(st.cartFundos || new Map()), ...novos]); fecharCarga(); atualizarEspaco(); }
    catch (e) { if (e.message !== INTERROMPIDO) console.error(e); fecharCarga(e.message); return; }
  }
  st.cartComp = defs.map((x) => ({ nome: x._nome, cart: x.cart })); st.cartAbertas = new Set();
  renderCarteira();
  $("#cartCompBanner").scrollIntoView({ block: "start", behavior: rolagemSuave() });
}
// comparando: cada carteira com os próprios pesos e rebalanceamento, no período e com a referência da página
function calcularComparacao(ini, fim) {
  const lista = st.cartComp.map(({ nome, cart }, i) => ({ nome, cart, cor: corComp(i), R: resultadoCart(cart, ini, fim, st.cart.ref) }));
  st.cartCompRes = { lista, ini, fim };
  $("#secCart").classList.add("comparando"); $("#cartGraf").classList.add("comparando");
  $("#cartNomeTit").hidden = false; $("#cartNomeTit").textContent = `comparando ${lista.length} carteiras`;
  renderCompPesos(); renderCompResumo(); renderCompMetricas(); renderCompGraficos();
}
// aviso do topo: quais carteiras, início de cada uma, "Recolher todas" e "Fechar comparação"
function bannerComp() {
  const { lista, ini, fim } = st.cartCompRes, avisos = [], tarde = [];
  for (const { nome, cart, R } of lista) {
    if (R.erro) { avisos.push(`${esc(nome)}: ${R.erro === "sem dias" ? "sem dias em comum suficientes entre os ativos no período" : "nenhum ativo com cotas no período"}`); continue; }
    const fora = cart.itens.length - R.validos.length; if (fora) avisos.push(`${esc(nome)}: ${fora} ativo${pl(fora)} sem cotas no período ficou de fora`);
    if (R.d0 > ini + 7) tarde.push(`${esc(nome)} desde ${fmtData(R.d0)}`);
  }
  const n = st.cartAbertas.size;
  $("#cartCompBanner").hidden = false;
  $("#cartCompBanner").innerHTML = `<span>Comparando <b>${lista.map((x) => esc(x.nome)).join(", ")}</b> de ${fmtData(ini)} a ${fmtData(fim)}` +
    (tarde.length ? ` (${tarde.join("; ")})` : "") + `. Nos gráficos, clique numa carteira (linha, estrela ou linha da tabela ao lado) para ver os fundos dela; clique de novo para voltar ao consolidado.` +
    (avisos.length ? `<br><span class="neg">${avisos.join(" · ")}</span>` : "") + `</span>` +
    `<span class="cart-comp-acoes"><button id="cartRecolher" class="sec mini-btn" type="button"${n ? "" : " disabled"}>Recolher todas${n ? ` (${n} aberta${pl(n)})` : ""}</button>` +
    `<button id="cartCompFechar2" class="sec mini-btn" type="button">Fechar comparação</button></span>`;
}
// pesos: uma coluna por carteira; o ativo que não está numa carteira fica com 0
function renderCompPesos() {
  const { lista } = st.cartCompRes, ativos = new Map();
  for (const { cart } of lista) for (const it of cart.itens) { const k = `${it.tipo}:${it.v}`; if (!ativos.has(k)) ativos.set(k, it); }
  const peso = (cart, k) => cart.itens.filter((it) => `${it.tipo}:${it.v}` === k).reduce((a, it) => a + (Number(it.peso) || 0), 0);
  const nomeA = (it) => (it.tipo === "f" ? `<span class="lk-fundo" tabindex="0" role="button" data-mini="${esc(it.v)}">${esc(nomeItem(it))}</span>` : esc(nomeItem(it)));
  $("#cartItens").innerHTML = `<h4 class="cart-ativos-tit">Pesos (%)</h4><div class="tb-wrap cart-lista"><table class="tb cart-pesos-comp"><thead><tr><th class="t">Ativo</th>` +
    lista.map(({ nome, cor }) => `<th><span class="sw" style="background:${cor}"></span>${esc(nome)}</th>`).join("") + `</tr></thead><tbody>` +
    [...ativos].map(([k, it]) => `<tr><td class="t"><span class="sw${it.tipo === "i" ? " losango" : ""}" style="background:${corItem(it)}"></span>${nomeA(it)}</td>` +
      lista.map(({ cart }) => { const v = peso(cart, k); return `<td class="${v ? "" : "sem-peso"}">${br(v, 1)}</td>`; }).join("") + `</tr>`).join("") +
    `<tr class="cart-total"><td class="t">Soma</td>${lista.map(({ cart }) => `<td>${br(cart.itens.reduce((a, it) => a + (Number(it.peso) || 0), 0), 1)}</td>`).join("")}</tr></tbody></table></div>`;
}
// resumo do desempenho: uma linha por carteira e uma só para a referência; abaixo, a atribuição por ativo de cada carteira
function renderCompResumo() {
  const { lista, ini, fim } = st.cartCompRes, ref = st.cart.ref;
  const celP = (v) => `<td style="${corSinal(v)}">${brPct(v)}</td>`, num = (v) => `<td style="${corSinal(v)}">${v == null ? "–" : br(v, 2)}</td>`;
  const pp = (v) => (v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + br(Math.abs(v) * 100, 2) + " p.p.");
  const nomeFx = (txt) => `<td class="fx fx-ult t" style="left:0;min-width:240px;max-width:240px">${txt}</td>`;
  const simR = serieItem(ref) ? simularCarteira([{ s: serieItem(ref), nome: ref.rot }], [1], { ini, fim }) : null;
  const simC = simularCarteira([{ s: st.idx.niveis.CDI, nome: "CDI" }], [1], { ini, fim }), cdiA = simC ? estatisticas(simC.dias, simC.valor).anual : null;
  const eR = simR ? estatisticas(simR.dias, simR.valor, cdiA) : null;
  if (eR && ref.tipo === "i" && INDICES[ref.v]?.tipo !== "preco") eR.sharpe = null;           // índice de taxa: Sharpe sem sentido
  const th = (rot, extra = "") => `<th${extra}><span class="th-txt">${rot}</span></th>`;
  let h = `<div class="tb-wrap"><table class="tb cart-tab"><thead><tr>${th("Carteira", ' class="fx fx-ult t" style="left:0;min-width:240px;max-width:240px"')}${th("Retorno")}${th("Ao ano")}${th("Volatilidade")}${th("Sharpe")}${th("Máx. queda")}${th(`Contra ${esc(curto(ref.rot, 22))} (ao ano)`)}</tr></thead><tbody>` +
    lista.map(({ nome, cart, cor, R }) => R.erro ? `<tr>${nomeFx(`<span class="sw" style="background:${cor}"></span>${esc(nome)}`)}<td colspan="6" class="nota">sem cálculo no período</td></tr>`
      : `<tr class="cart-total">${nomeFx(`<span class="sw" style="background:${cor}"></span>${esc(nome)} <small class="nota">· ${rotuloRebal(Number(cart.rebal) || 0)}</small>`)}${celP(R.eT.total)}${celP(R.eT.anual)}<td>${brPct(R.eT.vol)}</td>${num(R.eT.sharpe)}${celP(R.eT.mdd)}` +
        `<td style="${corSinal(R.eRef ? R.eT.anual - R.eRef.anual : null)}">${pp(R.eRef && R.eT.anual != null && R.eRef.anual != null ? R.eT.anual - R.eRef.anual : null)}</td></tr>`).join("") +
    (eR ? `<tr class="cart-ref">${nomeFx(`Referência: ${esc(ref.rot)}`)}${celP(eR.total)}${celP(eR.anual)}<td>${brPct(eR.vol)}</td>${num(eR.sharpe)}${celP(eR.mdd)}<td></td></tr>` : "") +
    `</tbody></table></div>`;
  // cada carteira num bloco com a cor dela: o nome fica colado à própria tabela, não à de cima
  h += lista.map(({ nome, cor, R }, i) => R.erro ? "" : `<section class="cart-comp-bloco" style="--cc:${cor}"><h4 class="cart-comp-tit"><span class="sw" style="background:${cor}"></span>${esc(nome)}<small class="nota">desempenho e atribuição por ativo (${R.validos.length})</small></h4>` +
    tabelaAtivosCart(R, `cartAtivos:${i}`) + `</section>`).join("");
  $("#cartRes").innerHTML = h + `<p class="nota">A linha da referência usa o período da página; "contra a referência" compara cada carteira com ela no período da própria carteira. ${NOTA_CONTRIB}</p>`;
}
// métricas completas: uma linha por carteira (★) e uma por fundo, com as carteiras em que ele aparece
function renderCompMetricas() {
  const { lista, ini, fim } = st.cartCompRes;
  const peso = Number($("#peso").value) / 100, opc = { ini, fim, ...opcPeso() };
  const linhaDe = (nome, f, extra = {}) => { const r = f ? calcularFundo(f, st.idx.ibov, "Personalizado", peso, opc) : null; return r && Object.assign(r, { Fundo: nome }, extra); };
  const cart = lista.filter((x) => !x.R.erro).map(({ nome, cart: c, R }) => linhaDe(`${nome}${Number(c.rebal) ? ` (${rotuloRebal(Number(c.rebal))})` : ""}`, pseudoFundo(R.sim.dias, R.sim.valor), { _cart: true }));
  const ativos = new Map();
  for (const { nome, cart: c } of lista) for (const it of c.itens) { const k = `${it.tipo}:${it.v}`; if (!ativos.has(k)) ativos.set(k, { it, em: [] }); if (!ativos.get(k).em.includes(nome)) ativos.get(k).em.push(nome); }
  const fundos = [...ativos.values()].map(({ it, em }) => {
    let f = it.tipo === "f" ? fundoCart(it.v) : null;
    if (it.tipo === "i" && serieItem(it)) { const s1 = simularCarteira([{ s: serieItem(it), nome: nomeItem(it) }], [1], { ini, fim }); if (s1) f = pseudoFundo(s1.dias, s1.valor); }
    return linhaDe(nomeItem(it), f, { _c: it.tipo === "f" ? it.v : null, _cor: corItem(it), _idx: it.tipo === "i", _carteiras: em.join(", ") });
  });
  const base = colunasMetricasCart(), iF = base.findIndex((c) => c.chave === "Fundo");
  const colunas = [...base.slice(0, iF + 1), { chave: "_carteiras", nome: "Carteiras", tipo: "txt", g: "Fundo", html: (v) => esc(v || "") }, ...base.slice(iF + 1)];
  const vis = [...cart, ...fundos].filter(Boolean).map(linhaTelaCart);
  const ord = [...vis.filter((l) => l._cart), ...ordenar(vis.filter((l) => !l._cart), "cartMetComp", colunas)];
  $("#cartGraf").hidden = false;
  $("#cartMetricas").innerHTML = tabelaMetricasCart(colunas, ord, "cartMetComp");
}
async function carregarCarteiraSalva(n, calcular = false) {
  const x = lerCarteiras()[n]; if (!x?.cart?.itens) return false;
  if (st.cart.itens.length && !(await confirmar("Carregar a carteira?", `A carteira montada agora (${st.cart.itens.length} ativo${pl(st.cart.itens.length)}) será substituída por <b>${esc(x._nome)}</b> (${x.cart.itens.length} ativo${pl(x.cart.itens.length)}).`, "Carregar"))) return false;
  if (st.cartComp) { st.cartComp = null; st.cartCompRes = null; st.cartAbertas = new Set(); $("#cartCompBanner").hidden = true; dicasComp(); $("#secCart").classList.remove("comparando"); $("#cartGraf").classList.remove("comparando"); }
  // ativos, pesos, referência, rebalanceamento e valor vêm da carteira salva; o período é o que está escolhido na página
  // (antes vinham também as datas da hora em que ela foi salva: por isso o período "mudava sozinho" para 23/10/2025 a 23/10/2026)
  const { ini: _i, fim: _f, perMeses: _p, ...resto } = JSON.parse(JSON.stringify(x.cart));
  Object.assign(st.cart, resto, { nome: x._nome });
  if (!st.cart.ini || !st.cart.fim) st.cart.perMeses = 12;
  salvarCart(); $("#dlgCarteiras").close(); mostrarPagina("carteira"); renderCarteira();
  const faltam = st.cart.itens.filter((it) => it.tipo === "f" && !fundoCart(it.v)).length;
  $("#cartAviso").innerHTML = `<span class="ok">Carteira "${esc(x._nome)}" carregada${x._origem === "equipe" ? ` (de ${esc(x._autor)})` : ""}.</span>` +
    (faltam && !calcular ? ` Clique em Calcular carteira para baixar as cotas de ${faltam} fundo${pl(faltam)}.` : "");
  return true;
}
document.addEventListener("click", async (e) => {
  const t = e.target;
  if (t.id === "cartSalvas") return abrirCarteirasSalvas();
  if (t.id === "ctSalvar") return salvarCarteiraAtual();
  if (t.id === "ctComparar") {
    if (ctSel.size === 1) { const n = [...ctSel][0]; if (st.cartComp) fecharComparacao(); if (await carregarCarteiraSalva(n, true)) calcularCarteiraBotao(); return; }
    return compararCarteiras([...ctSel]);
  }
  if (t.id === "cartCompFechar2") return fecharComparacao();
  if (t.id === "cartRecolher") { st.cartAbertas.clear(); return renderCompGraficos(); }
  const fc = t.closest?.("[data-cart-fechar]");
  if (fc) { st.cartAbertas.delete(Number(fc.dataset.cartFechar)); return renderCompGraficos(); }
  const alt = t.closest?.("[data-cart-alt]");
  if (alt && !t.closest(".lk-fundo, a, input, select")) return alternarCartAberta(Number(alt.dataset.cartAlt));
  if (t.dataset?.ctSel !== undefined) { const n = t.dataset.ctSel; t.checked ? ctSel.add(n) : ctSel.delete(n); return renderCarteirasSalvas(); }
  const d = t.closest?.("[data-ct-ver],[data-ct-car],[data-ct-del],[data-ct-up],[data-ct-comp],[data-ct-copia]"); if (!d) return;
  const ds = d.dataset, g = lerCarteiras();
  if (ds.ctVer) { renderCarteirasSalvas.aberto = renderCarteirasSalvas.aberto === ds.ctVer ? null : ds.ctVer; return renderCarteirasSalvas(); }
  if (ds.ctCar) return carregarCarteiraSalva(ds.ctCar);
  if (ds.ctDel) return excluirSalvo("carteira", ds.ctDel);
  if (ds.ctUp) return salvoParaConta("carteira", ds.ctUp);
  if (ds.ctComp) return alternarCompartilhado("carteira", ds.ctComp);
  if (ds.ctCopia) return copiarSalvo("carteira", ds.ctCopia);
});
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.id === "ctNome") { e.preventDefault(); salvarCarteiraAtual(); } });

// ---------- painel do fundo: rentabilidade histórica mês a mês contra o CDI (todo o histórico de cotas)
// mês = cota do último dia do mês ÷ cota do último dia do mês anterior − 1; o CDI é medido nas mesmas datas
const MESES_ABREV = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
function mensalPF(f, nome) {
  if (!f?.d || f.d.length < 2) return "";
  const d = f.d, q = f.q, cdi = st.idx.niveis.CDI;
  const nivCDI = (dia) => { if (!cdi?.d.length) return null; const i = upperBound(cdi.d, dia) - 1; return i >= 0 ? cdi.L[i] : null; };
  const ret = (i0, i1) => { const rf = q[i1] / q[i0] - 1, c0 = nivCDI(d[i0]), c1 = nivCDI(d[i1]), rc = c0 && c1 ? c1 / c0 - 1 : null;
    return { rf, rc, pc: rc && Math.abs(rc) > 1e-9 ? (rf / rc) * 100 : null }; };
  const meses = new Map();                                                   // ano*12+mês -> 1º e último índice do mês
  for (let i = 0; i < d.length; i++) { const [a, m] = partes(d[i]), k = a * 12 + m - 1, x = meses.get(k); if (!x) meses.set(k, { ini: i, fim: i }); else x.fim = i; }
  const anos = new Map();
  for (const [k, { ini, fim }] of meses) {
    const a = Math.floor(k / 12), base = ini > 0 ? ini - 1 : ini;            // 1º mês do fundo: a partir da 1ª cota
    if (fim === base) continue;
    const A = anos.get(a) || anos.set(a, { m: Array(12).fill(null), ini: base, fim }).get(a);
    A.m[k % 12] = { ...ret(base, fim), parcial: ini === 0 }; A.fim = fim;
  }
  if (!anos.size) return "";
  const pct = (v, cor = true) => (v == null || !Number.isFinite(v) ? "–" : `<span style="${cor ? corSinal(v) : ""}">${br(v * 100, 2)}</span>`);
  const pcdi = (v) => (v == null || !Number.isFinite(v) ? "–" : br(v, 2));
  const lista = [...anos.keys()].sort((a, b) => b - a);
  // até 5 anos à vista (o atual aberto); os mais antigos ficam atrás do botão
  const anoHTML = (a, i) => {
      const A = anos.get(a), tot = ret(A.ini, A.fim), ini = ret(0, A.fim), cel = (x, f2) => A.m.map((v) => `<td>${v ? f2(v) : "–"}</td>`).join("");
      const parcial = A.m.some((v) => v?.parcial);
      return `<details class="pf-ano"${i === 0 ? " open" : ""}><summary>Retorno mensal ${a}</summary><div class="pf-mes-rola"><table class="tb pf-mes-tab">
        <thead><tr><th class="t"><span class="sr-only">Linha</span></th>${MESES_ABREV.map((m) => `<th>${m}</th>`).join("")}<th>Acumulado<br>no ano</th>
          <th class="pf-ini" title="Da 1ª cota do fundo (${fmtData(d[0])}) até o fim de ${a}">Desde o<br>início</th></tr></thead><tbody>
        <tr><th class="t" scope="row">Rentabilidade</th>${cel(0, (v) => pct(v.rf) + (v.parcial ? `<sup title="Mês de início do fundo: a partir da 1ª cota">*</sup>` : ""))}<td><b>${pct(tot.rf)}</b></td><td class="pf-ini"><b>${pct(ini.rf)}</b></td></tr>
        <tr><th class="t" scope="row">CDI</th>${cel(0, (v) => pct(v.rc, false))}<td><b>${pct(tot.rc, false)}</b></td><td class="pf-ini"><b>${pct(ini.rc, false)}</b></td></tr>
        <tr><th class="t" scope="row">% sobre CDI</th>${cel(0, (v) => pcdi(v.pc))}<td><b>${pcdi(tot.pc)}</b></td><td class="pf-ini"><b>${pcdi(ini.pc)}</b></td></tr>
        </tbody></table></div>${parcial ? `<p class="nota">* Mês de início do fundo: rentabilidade a partir da 1ª cota.</p>` : ""}</details>`;
  };
  const MAX_ANOS = 5, antigos = lista.slice(MAX_ANOS);
  return `<section class="pf-mensal"><h3>Rentabilidade histórica <small class="nota">(% ao mês · cota líquida de taxas, contra o CDI · "desde o início" = da 1ª cota, ${fmtData(d[0])}, até o fim do ano)</small></h3>` +
    lista.slice(0, MAX_ANOS).map(anoHTML).join("") +
    (antigos.length ? `<div class="pf-antigos" hidden>${antigos.map((a, i) => anoHTML(a, i + MAX_ANOS)).join("")}</div>
      <button type="button" class="link pf-mais-anos" aria-expanded="false">Mostrar os anos anteriores (${antigos[antigos.length - 1]} a ${antigos[0]})</button>` : "") + `</section>`;
}

// ============================== filtros por coluna: redesenho, janelinha numérica e tratadores ==============================
// tabela -> função que a redesenha (a mesma usada pela ordenação)
function funcaoTab(tab) {
  const LEGENDAS = { acum: renderAcum, dd: renderDd, jm: renderJM, cartAcum: renderCartAcum, cartDd: renderCartDd, cartJM: renderCartJM, rkJM: renderRkJM };
  if (tab.startsWith("cartAtivos:")) return renderCompResumo;
  if (tab === "comp") return renderCompTabela;
  return tab.startsWith("leg:") ? LEGENDAS[tab.slice(4)] : ({ met: renderMetricas, risco: renderTabRisco, jm: renderTabJM, cartMet: renderCartMetricas,
    cartRisco: renderTabCartRisco, cartJM: renderTabCartJM, cartAtivos: renderCartResumo, cartMetComp: renderCompMetricas, rk: renderRkTabela, rkPts: renderRkPontos, rkJMt: renderRkJMTab, quad: renderROA })[tab];
}
// redesenha mantendo a página e a rolagem lateral da tabela; devolve o foco ao filtro usado
function redesenharFiltro(tab, col = null, tipo = null) {
  const fn = funcaoTab(tab); if (!fn) return;
  const y = scrollY, ant = $(`[data-ftab="${CSS.escape(tab)}"]`)?.closest(".tb-wrap"), sx = ant?.scrollLeft || 0, sy = ant?.scrollTop || 0;
  fn();
  const novo = $(`[data-ftab="${CSS.escape(tab)}"]`)?.closest(".tb-wrap"); if (novo) { novo.scrollLeft = sx; novo.scrollTop = sy; }
  scrollTo(0, y);
  if (col) { const el = $(`[data-ftab="${CSS.escape(tab)}"][data-fcol="${CSS.escape(col)}"]${tipo ? "." + tipo : ""}`); if (el) { el.focus({ preventScroll: true }); if (el.tagName === "INPUT") el.setSelectionRange?.(el.value.length, el.value.length); } }
}
function definirFiltro(tab, col, f) {
  const fs = (st.filtrosTab[tab] ||= {});
  if (f) fs[col] = f; else delete fs[col];
  if (!Object.keys(fs).length) delete st.filtrosTab[tab];
}
// janelinha do filtro numérico (uma só para todas as tabelas)
function popFiltro() {
  let p = $("#popFiltro"); if (p) return p;
  document.body.insertAdjacentHTML("beforeend", `<div id="popFiltro" class="pop-filtro" role="dialog" aria-label="Filtro numérico" hidden>
    <b id="pfTitulo"></b>
    <select id="pfOp" aria-label="Comparação">${Object.entries(OPS_FILTRO).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
    <div class="pf-vals"><input id="pfA" type="number" step="any" aria-label="Valor"><span id="pfE" hidden>e</span><input id="pfB" type="number" step="any" aria-label="Segundo valor" hidden></div>
    <p id="pfUn" class="nota"></p>
    <div class="pf-bts"><button type="button" class="sec mini-btn" id="pfLimpar">Limpar</button><button type="button" class="prim mini-btn" id="pfAplicar">Aplicar</button></div></div>`);
  return $("#popFiltro");
}
// janela aberta (ex.: ficha do fundo) fica por cima da página: a janelinha vai para dentro dela, presa à tela
function posicionarPop(p, btn) {
  const dlg = btn.closest("dialog"); if (p.parentElement !== (dlg || document.body)) (dlg || document.body).append(p);
  const r = btn.getBoundingClientRect(); p.hidden = false; p.style.position = dlg ? "fixed" : "";
  const x = Math.max(8, Math.min(innerWidth - p.offsetWidth - 8, r.left)), y = Math.min(r.bottom + 4, innerHeight - p.offsetHeight - 8);
  p.style.left = `${dlg ? x : x + scrollX}px`; p.style.top = `${dlg ? y : r.bottom + scrollY + 4}px`;
}
function abrirPopFiltro(btn) {
  const p = popFiltro(), tab = btn.dataset.ftab, col = btn.dataset.fcol, f = st.filtrosTab[tab]?.[col];
  const th = btn.closest("table").querySelectorAll("thead tr.h2 th, thead tr:not(.filtros):not(:first-child) th, thead tr:only-child th");
  const nome = btn.getAttribute("aria-label").replace(/^Filtrar /, "");
  p.dataset.tab = tab; p.dataset.col = col;
  $("#pfTitulo").textContent = nome;
  $("#pfOp").value = f?.op || ">="; $("#pfA").value = f ? f.a : ""; $("#pfB").value = f?.b ?? "";
  $("#pfUn").textContent = btn.dataset.un === "pct" ? "Valores em % (ex.: 5 = 5%)." : btn.dataset.un === "mi" ? "Valores em R$ milhões (ex.: 50 = R$ 50 mi)." : "";
  mostrarEntre();
  posicionarPop(p, btn);
  $("#pfA").focus();
}
function popFiltroData() {
  let p = $("#popFiltroData"); if (p) return p;
  document.body.insertAdjacentHTML("beforeend", `<div id="popFiltroData" class="pop-filtro" role="dialog" aria-label="Filtro de datas" hidden>
    <b id="pfdTitulo"></b>
    <label class="pfd-campo">A partir de <input id="pfdA" type="date"></label>
    <label class="pfd-campo">Até <input id="pfdB" type="date"></label>
    <p class="nota">Deixe um dos campos vazio para filtrar só a partir de uma data ou só até uma data.</p>
    <div class="pf-bts"><button type="button" class="sec mini-btn" id="pfdLimpar">Limpar</button><button type="button" class="prim mini-btn" id="pfdAplicar">Aplicar</button></div></div>`);
  return $("#popFiltroData");
}
function abrirPopFiltroData(btn) {
  const p = popFiltroData(), tab = btn.dataset.ftab, col = btn.dataset.fcol, f = st.filtrosTab[tab]?.[col];
  p.dataset.tab = tab; p.dataset.col = col;
  $("#pfdTitulo").textContent = btn.getAttribute("aria-label").replace(/^Filtrar /, "");
  $("#pfdA").value = f?.a != null ? isoDe(f.a) : ""; $("#pfdB").value = f?.b != null ? isoDe(f.b) : "";
  posicionarPop(p, btn);
  $("#pfdA").focus();
}
function aplicarPopFiltroData(limpar = false) {
  const p = $("#popFiltroData"), tab = p.dataset.tab, col = p.dataset.col;
  const dia = (iso) => (iso ? Math.floor(Date.parse(iso + "T00:00:00Z") / 86400000) : null);
  let a = dia($("#pfdA").value), b = dia($("#pfdB").value);
  if (a != null && b != null && a > b) [a, b] = [b, a];
  definirFiltro(tab, col, limpar || (a == null && b == null) ? null : { t: "d", a, b });
  p.hidden = true; redesenharFiltro(tab, col, "fdata");
}
const mostrarEntre = () => { const e = $("#pfOp").value === "entre"; $("#pfB").hidden = !e; $("#pfE").hidden = !e; };
function aplicarPopFiltro(limpar = false) {
  const p = $("#popFiltro"), tab = p.dataset.tab, col = p.dataset.col, op = $("#pfOp").value;
  const a = parseFloat(String($("#pfA").value).replace(",", ".")), b = parseFloat(String($("#pfB").value).replace(",", "."));
  if (limpar || !Number.isFinite(a) || (op === "entre" && !Number.isFinite(b))) definirFiltro(tab, col, null);
  else definirFiltro(tab, col, { t: "n", op, a, ...(op === "entre" ? { b } : {}) });
  p.hidden = true; redesenharFiltro(tab, col, "fnum");
}
let tFiltroTxt = null;
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.matches?.("select.fsel")) { definirFiltro(t.dataset.ftab, t.dataset.fcol, t.value ? { t: "s", v: t.value } : null); redesenharFiltro(t.dataset.ftab, t.dataset.fcol, "fsel"); }
  if (t.id === "pfOp") mostrarEntre();
});
document.addEventListener("input", (e) => {
  const t = e.target; if (!t.matches?.("input.fctxt")) return;
  clearTimeout(tFiltroTxt);
  tFiltroTxt = setTimeout(() => { definirFiltro(t.dataset.ftab, t.dataset.fcol, t.value.trim() ? { t: "c", v: t.value.trim() } : null); redesenharFiltro(t.dataset.ftab, t.dataset.fcol, "fctxt"); }, 300);
});
document.addEventListener("click", (e) => {
  const t = e.target;
  const bd = t.closest?.("button.fdata"); if (bd) { e.stopPropagation(); $("#popFiltro") && ($("#popFiltro").hidden = true); abrirPopFiltroData(bd); return; }
  const bn = t.closest?.("button.fnum"); if (bn) { e.stopPropagation(); $("#popFiltroData") && ($("#popFiltroData").hidden = true); abrirPopFiltro(bn); return; }
  if (t.id === "pfdAplicar") return aplicarPopFiltroData();
  if (t.id === "pfdLimpar") return aplicarPopFiltroData(true);
  const pd = $("#popFiltroData"); if (pd && !pd.hidden && !t.closest("#popFiltroData")) pd.hidden = true;
  if (t.id === "pfAplicar") return aplicarPopFiltro();
  if (t.id === "pfLimpar") return aplicarPopFiltro(true);
  const lim = t.closest?.("[data-flimpar]"); if (lim) { delete st.filtrosTab[lim.dataset.flimpar]; redesenharFiltro(lim.dataset.flimpar); return; }
  const p = $("#popFiltro"); if (p && !p.hidden && !t.closest("#popFiltro")) p.hidden = true;     // clique fora fecha
});
document.addEventListener("keydown", (e) => {
  const pd = $("#popFiltroData");
  if (pd && !pd.hidden && e.target.closest?.("#popFiltroData")) {
    if (e.key === "Enter") { e.preventDefault(); aplicarPopFiltroData(); }
    if (e.key === "Escape") { e.preventDefault(); pd.hidden = true; $(`button.fdata[data-ftab="${CSS.escape(pd.dataset.tab)}"][data-fcol="${CSS.escape(pd.dataset.col)}"]`)?.focus(); }
    return;
  }
  const p = $("#popFiltro"); if (!p || p.hidden || !e.target.closest?.("#popFiltro")) return;
  if (e.key === "Enter") { e.preventDefault(); aplicarPopFiltro(); }
  if (e.key === "Escape") { e.preventDefault(); p.hidden = true; $(`button.fnum[data-ftab="${CSS.escape(p.dataset.tab)}"][data-fcol="${CSS.escape(p.dataset.col)}"]`)?.focus(); }
});

// ============================== previdência XP: colunas da aba "Previdencia XP" -> nomes da aba "Fundos XP" ==============================
// assim selos, cadeado, classificação, prazos, taxas, risco, ROA e documentos funcionam igual; o resto vira campos PREV_*
const MAPA_PREV = {
  ID: "ID", NAME: "NAME", MINIMALINITIALINVESTMENT: "MINIMALINITIALINVESTMENT", APPLICATIONANDREDEMPTION_MINIMALINVESTMENT: "MINIMALINVESTMENT",
  APPLICATIONANDREDEMPTION_TARGETAUDIENCE: "TARGETAUDIENCE", APPLICATIONANDREDEMPTION_TAXATION: "TAXATION",
  APPLICATIONANDREDEMPTION_INVESTMENTQUOTATION: "INVESTMENTQUOTATION", APPLICATIONANDREDEMPTION_REDEMPTIONQUOTATION: "REDEMPTIONQUOTATION",
  APPLICATIONANDREDEMPTION_REDEMPTIONSETTLEMENT: "REDEMPTIONSETTLEMENT", INFORMATION_AUDITOR: "AUDITOR", INFORMATION_ADMINISTRATOR: "ADMINISTRATOR",
  INFORMATION_FUNDMANAGER: "MANAGER", INFORMATION_CUSTODIAN: "CUSTODIAN", DOWNLOAD_PROMOTIONALMATERIALURLPDF: "DOC_CARACTERISTICA",
  DOWNLOAD_REGULATIONFUNDURLPDF: "DOC_REGULAMENTO", CHARACTERISTICS_CVMCLASSIFICATION: "CLASSIFICATIONCVM", CHARACTERISTICS_ANBIMACLASSIFICATION: "ANBIMADESCRIPTION",
  CHARACTERISTICS_STARTON: "STARTDATE", CHARACTERISTICS_NETEQUITY: "NETEQUITY", CHARACTERISTICS_AVERAGENETEQUITY12M: "AVERAGENETEQUITY12M",
  ADMINISTRATIONRATE: "ADMINISTRATIONRATE", CHARACTERISTICS_MAXADMINISTRATIONRATE: "MAXADMINISTRATIONRATE", CHARACTERISTICS_PERFORMANCERATE: "PERFORMANCERATE",
  CHARACTERISTICS_MAXPERFORMANCERATE: "MAXPERFORMANCERATE", XPCLASSIFICATION_DESCRIPTION: "CLASSIFICATIONXP", CATEGORY: "CATEGORY",
  ADMINISTRATIONCOMISSIONRATE: "RETURNONASSETS",                                       // a comissão de administração é o ROA da previdência
  ISQUALIFIEDINVESTOR: "ONLYQUALIFIED", ISBLOCKED: "FUNDINGBLOCKED", RISK_RISKGENIUS: "RISKGENIUS", RISK_RISKGENIUSCOLOR: "RISKGENIUSCOLOR",
  RISK_RISKGENIUSDESCRIPTION: "RISKGENIUSDESCRIPTION", PROFITABILITY_SHAREVALUE: "QUOTAVALUE", PROFITABILITY_PROFITABILITYYEAR: "PROFITABILITYYEAR",
  PROFITABILITY_PROFITABILITYMONTH: "PROFITABILITYMONTH", PROFITABILITY_PROFITABILITY12: "PROFITABILITY12",
  // só da previdência
  INFORMATION_INSURER: "PREV_SEGURADORA", PLAN_PROCESSSUSEPPGBL: "PREV_SUSEP_PGBL", PLAN_PROCESSSUSEPVGBL: "PREV_SUSEP_VGBL",
  PLAN_INVESTMENTPOLICY: "PREV_POLITICA", PLAN_MINIMUMINVESTMENTVARIABLEINCOME: "PREV_RV_MIN", PLAN_MAXIMUMINVESTMENTVARIABLEINCOME: "PREV_RV_MAX",
  APPLICATIONANDREDEMPTION_LOADINGRATE: "PREV_CARREGAMENTO", APPLICATIONANDREDEMPTION_REDEMPTIONTERMFORCREDITINGTHEACCOUNT: "PREV_CREDITO",
};
function traduzirPrev(o) {
  const x = { _prev: true };
  for (const [de, para] of Object.entries(MAPA_PREV)) if (o[de] != null && o[de] !== "") x[para] = o[de];
  // risco marcado como inválido pela XP não entra
  if (o.RISK_RISKGENIUSISVALID != null && !verdadeiro(o.RISK_RISKGENIUSISVALID)) { delete x.RISKGENIUS; delete x.RISKGENIUSDESCRIPTION; }
  // profissional: só pelo texto do público-alvo (a previdência não tem a marcação)
  x.ONLYPROFESSIONAL = /profission/i.test(String(o.APPLICATIONANDREDEMPTION_TARGETAUDIENCE || ""));
  return x;
}

// ---------- opção: Var. Diária Ponderada pela posição da data no período inteiro (fundos mais novos recebem menos peso)
st.pesoPeriodo = pref("pesoPeriodo", false);
queueMicrotask(() => { const el = $("#pesoPeriodo"); if (el) el.checked = !!st.pesoPeriodo; });
const opcPeso = () => (st.pesoPeriodo ? { posicaoPeriodo: { du: diasUteis, fim: fimBase() } } : {});
document.addEventListener("change", (e) => {
  if (e.target.id !== "pesoPeriodo") return;
  st.pesoPeriodo = e.target.checked; salvar("pesoPeriodo", st.pesoPeriodo);
  $("#pesoPeriodoAviso").hidden = !(st.res || st.rk || st.cartRes);
});

// ---------- botão "Colunas": marcar/desmarcar as colunas de cada tabela
function popCols() {
  let p = $("#popCols"); if (p) return p;
  document.body.insertAdjacentHTML("beforeend", `<div id="popCols" class="pop-filtro pop-cols" role="dialog" aria-label="Colunas da tabela" hidden>
    <b>Colunas mostradas</b><div id="pcLista" class="pop-lista"></div>
    <div class="pf-bts"><button type="button" class="sec mini-btn" id="pcTodas">Mostrar todas</button><button type="button" class="prim mini-btn" id="pcFechar">Fechar</button></div></div>`);
  return $("#popCols");
}
function listaPopCols(tab) {
  const oc = new Set(st.colsOcultas[tab] || []), cols = tabColunas.get(tab) || [];
  $("#pcLista").innerHTML = cols.map((c) => {
    const nome = (c.nome || c.nomeOculto || c.dica || c.chave).replace(/\s+/g, " "), fixa = COLS_SEMPRE.has(c.chave);
    return `<label class="tog"><input type="checkbox" data-pccol="${esc(c.chave)}"${oc.has(c.chave) ? "" : " checked"}${fixa ? " disabled" : ""}> <span>${esc(nome)}${c.g && c.g !== nome ? ` <small class="nota">· ${esc(c.g)}</small>` : ""}${fixa ? ' <small class="nota">(sempre)</small>' : ""}</span></label>`;
  }).join("");
}
function abrirPopCols(btn) {
  const p = popCols(), tab = btn.dataset.ctab; p.dataset.tab = tab; listaPopCols(tab);
  const r = btn.getBoundingClientRect(); p.hidden = false;
  p.style.left = `${Math.max(8, Math.min(innerWidth - p.offsetWidth - 8, r.left + scrollX))}px`; p.style.top = `${r.bottom + scrollY + 4}px`;
  $("#pcLista input:not(:disabled)")?.focus();
}
function salvarColsOcultas(tab, lista) {
  if (lista.length) st.colsOcultas[tab] = lista; else delete st.colsOcultas[tab];
  salvar("colsOcultas", st.colsOcultas); redesenharFiltro(tab);
  const b = $(`.cols-btn[data-ctab="${CSS.escape(tab)}"]`); if (b && !$("#popCols").hidden) { const r = b.getBoundingClientRect(); $("#popCols").style.top = `${r.bottom + scrollY + 4}px`; }
}
document.addEventListener("click", (e) => {
  const t = e.target, b = t.closest?.(".cols-btn");
  if (b) { e.stopPropagation(); abrirPopCols(b); return; }
  if (t.id === "pcFechar") { $("#popCols").hidden = true; return; }
  if (t.id === "pcTodas") { const tab = $("#popCols").dataset.tab; salvarColsOcultas(tab, []); listaPopCols(tab); return; }
  const p = $("#popCols"); if (p && !p.hidden && !t.closest("#popCols")) p.hidden = true;
});
document.addEventListener("change", (e) => {
  const c = e.target.dataset?.pccol; if (!c) return;
  const tab = $("#popCols").dataset.tab, oc = new Set(st.colsOcultas[tab] || []);
  e.target.checked ? oc.delete(c) : oc.add(c);
  salvarColsOcultas(tab, [...oc]);
  $(`#pcLista input[data-pccol="${CSS.escape(c)}"]`)?.focus();
});
document.addEventListener("keydown", (e) => { const p = $("#popCols"); if (e.key === "Escape" && p && !p.hidden) { p.hidden = true; $(`.cols-btn[data-ctab="${CSS.escape(p.dataset.tab)}"]`)?.focus(); } });

// gráfico de quadrantes: volta os eixos e o tamanho das bolhas para o padrão (os filtros da tabela ao lado continuam)
document.addEventListener("click", (e) => {
  if (e.target.id !== "roaPadrao") return;
  Object.assign(st, { eixoY: "roa", roaEixo: "sharpe", roaTam: "volCli", roaSoCli: false });
  semZoom("gROA"); renderROA();
});
// ============================== rankings ==============================
// Um ranking = nome + tipo de cálculo (pesos) + lista de fundos. Ficam guardados neste navegador, como os grupos.
// rankings de três origens, como os grupos: deste computador, meus na conta e compartilhados pelos colegas.
// os da conta levam junto o tipo de cálculo personalizado (modeloDef), para calcular igual em qualquer computador
const lerRankingsLocais = () => mapaSeguro(pref("rankings", {}), rankingSeguro);
st.modelosNuvemMeus = {}; st.modelosEquipe = {};
// a "assinatura" de um tipo de cálculo (nome e tudo o que muda o cálculo): dois tipos com a mesma assinatura são o mesmo tipo
const assinaturaTipo = (M) => JSON.stringify([M._nome || M.nome, M.periodo, M.jmMeses, M.bench, M.pesos, M.grupos || {}, M.dirs || {}, !!M.jmProporcional]);
function lerRankings() {
  st.modelosNuvemMeus = {}; st.modelosEquipe = {};
  // tipos da conta por assinatura (os meus têm preferência): o ranking que guardou uma cópia igual usa o tipo da conta, sem duplicar
  const conta = modelosConta(), porAssinatura = new Map();
  for (const [id, M] of Object.entries(conta).sort(([, a], [, b]) => (a._origem === "meu") - (b._origem === "meu"))) porAssinatura.set(assinaturaTipo(M), id);
  return juntarSalvos(lerRankingsLocais(), "ranking", (it) => {
    const c = it.conteudo || {};
    let modelo = c.modelo || "MM";
    // tipo personalizado que não existe aqui: usa a cópia que veio no ranking. Se é um tipo da conta acessível (meu ou compartilhado),
    // usa o próprio tipo, que fica sempre atualizado
    if (c.modeloDef && !(it.meu && modelosSalvos()[c.modelo]) && !conta[c.modelo]) {
      const igual = porAssinatura.get(assinaturaTipo(c.modeloDef));
      if (igual) modelo = igual;
      else {
        modelo = `nv:${it.id}`;
        (it.meu ? st.modelosNuvemMeus : st.modelosEquipe)[modelo] = { ...c.modeloDef, _orig: c.modelo, nome: c.modeloDef.nome + (it.meu ? "" : ` (de ${it.autor})`),
          _doRanking: it.nome, _autor: it.autor };
      }
    }
    return { modelo, _modeloSalvo: c.modelo, cnpjs: c.cnpjs || [], fixo: it.fixoEquipe };
  });
}
// meus rankings da conta que ainda apontam para a cópia antiga de um tipo que está na conta: passam a apontar para o tipo da conta
// (o conteúdo do ranking não muda; assim ele segue as edições do tipo e não reaparece como cópia)
async function apontarRankingsParaTipo(idTipo) {
  for (const x of Object.values(lerRankings()))
    if (x._origem === "meu" && x.modelo === idTipo && x._modeloSalvo !== idTipo)
      await salvarNaNuvem({ id: x._id, tipo: "ranking", nome: x._nome, compartilhado: x._comp, conteudo: conteudoRanking(idTipo, x.cnpjs, { fixo: x.fixo }) });
}
const gravarRankings = (r) => salvar("rankings", Object.fromEntries(Object.entries(r).filter(([, x]) => !x._origem || x._origem === "local").map(([n, x]) => [n, semInternos(x)])));
// conteúdo de um ranking para a conta: chave do tipo de cálculo + a definição dele, quando é personalizado
// fixar para a equipe (só administrador: coluna "Admin" da aba Equipe; o servidor confere): o ranking abre já calculado para todos
// ao abrir a página de rankings (fixar também compartilha; soltar mantém compartilhado)
async function alternarFixoRk(n) {
  const x = lerRankings()[n]; if (!x || x._origem !== "meu" || !st.nuvem?.admin) return;
  const fixo = !x.fixo;
  const r = await salvarNaNuvem({ id: x._id, tipo: "ranking", nome: x._nome, compartilhado: fixo ? true : x._comp, conteudo: conteudoRanking(x.modelo, x.cnpjs, { fixo }) });
  if (!r.ok) avisoSel(`<span class="neg">${esc(r.erro)}</span>`);
  renderRkLista();
}
function conteudoRanking(modelo, cnpjs, { fixo = false } = {}) {
  const nv = st.modelosNuvemMeus[modelo] || st.modelosEquipe[modelo], conta = modelosConta()[modelo];
  const def = nv ? semInternos(nv) : conta ? { ...semInternos(conta), nome: conta._nome } : modelosSalvos()[modelo];
  return { modelo: nv ? nv._orig || modelo : modelo, cnpjs: [...cnpjs], ...(def ? { modeloDef: def } : {}), ...(fixo ? { fixo: true } : {}) };
}
const rkSel = new Set(pref("rankingsSel", []));
const salvarRkSel = () => salvar("rankingsSel", [...rkSel]);
const rkEd = { aberto: false, nomeOrig: null, modelo: "MM", cnpjs: [] };
const TOP_RANK = 10;
// tipos de cálculo: os 4 padrão (ranking.js) + os editados/criados aqui (o editado de um padrão usa o mesmo id e o substitui)
const modelosSalvos = () => Object.fromEntries(Object.entries(objSeguro(pref("modelosRank", {}))).map(([id, M]) => [idSeguro(id), modeloSeguro(M)]).filter(([id, M]) => id && M));
// nome do tipo nas listas de escolha: com a origem quando há outro tipo com o mesmo nome ("Renda Variável · padrão" e "Renda Variável · na sua conta")
// sempre: mostra a origem mesmo sem nome repetido (lista de rankings: quem criou cada tipo da conta)
function rotuloTipo(id, M, sempre = false) {
  const repetido = Object.values(modelos()).filter((X) => X.nome === M.nome).length > 1;
  if (!M.nome) return "";
  if (sempre && id.startsWith("cn:")) return M._origem === "meu" ? `${M.nome} · na sua conta` : `${M._nome} · de ${M._autor}`;
  if (!repetido) return M.nome;
  return `${M.nome} · ${MODELOS_RANK[id] ? "padrão" : id.startsWith("cn:") ? (M._origem === "meu" ? "na sua conta" : `de ${M._autor}`) : id.startsWith("nv:") ? "cópia de um ranking" : "neste navegador"}`;
}
const modelos = () => ({ ...MODELOS_RANK, ...modelosSalvos(), ...modelosConta(), ...st.modelosNuvemMeus });       // os da conta aparecem em qualquer computador
// Tipos de cálculo na conta da equipe (o Apps Script aceita o tipo de item "modelo" desde 2026-11-09).
// Com false, os tipos ficam só neste navegador; com true, os novos vão para a conta (compartilhar, autor, copiar).
const TIPOS_NA_CONTA = true;
// tipos de cálculo salvos na conta (id "cn:<id do item>"): os meus, que posso alterar, e os compartilhados pelos colegas (só usar ou copiar)
function modelosConta() {
  const out = {};
  for (const it of st.nuvem?.itens || []) if (it.tipo === "modelo" && it.conteudo?.modelo)
    out[`cn:${it.id}`] = { ...it.conteudo.modelo, nome: it.meu ? it.nome : `${it.nome} (de ${it.autor})`,
      _origem: it.meu ? "meu" : "equipe", _id: it.id, _autor: it.autor, _comp: it.compartilhado, _nome: it.nome };
  return out;
}
const modeloDe = (id) => modelos()[id] || st.modelosEquipe[id] || MODELOS_RANK.MM;

function resumoLateralRk() {
  const n = Object.keys(lerRankings()).length, m = [...rkSel].filter((x) => lerRankings()[x]).length;
  $("#rkResumoLat").textContent = n ? `${n} ranking${pl(n)} salvo${pl(n)} · ${m} marcado${pl(m)} para calcular` : "Nenhum ranking montado ainda.";
}
// montar rankings: painel dentro da página Rankings (antes era uma janela por cima)
// painel "Montar rankings": sempre na página; minimizado mostra só a linha do título com o botão azul no meio
const painelRkAberto = () => !$("#dlgRank").classList.contains("rk-min");
function estadoPainelRk(aberto) {
  const p = $("#dlgRank"), b = $("#rkPainelFechar");
  p.classList.toggle("rk-min", !aberto); $("#rkCorpo").inert = !aberto;          // fechado: nada lá dentro recebe foco
  b.textContent = aberto ? "−" : "+"; b.title = aberto ? "Minimizar o painel de montar rankings" : "Abrir o painel de montar rankings";
  b.setAttribute("aria-label", b.title); b.setAttribute("aria-expanded", String(aberto));
}
function abrirRank() {
  rkEd.aberto = false; renderRkLista(); mostrarTelaRk("lista");
  estadoPainelRk(true); $("#rkVazio").hidden = true;
  if (st.pagina !== "rankings") mostrarPagina("rankings");
}
function fecharRank() { estadoPainelRk(false); renderRankings(); }
estadoPainelRk(false);                                                     // começa minimizado
function renderRkLista() {
  const g = lerRankings(), logado = !!st.nuvem;
  const nomes = nomesOrdenados(g, "ranking", st.soFav?.rk);
  if (st.nuvem || !st.equipe) for (const n of [...rkSel]) if (!g[n]) rkSel.delete(n);    // sem apagar marcações enquanto a conta ainda carrega
  $("#rkLista").innerHTML = `<p class="nota"><label class="tog"><input id="rkSoFav" type="checkbox"${st.soFav?.rk ? " checked" : ""}> Só favoritos ★</label></p>` + (logado ? "" : `<p class="nota">Entre na área da equipe para salvar rankings na sua conta (aparecem em qualquer computador) e ver os dos colegas.</p>`) + (!nomes.length ? `<p class="nota">Nenhum ranking ainda. Clique em "Novo ranking", dê um nome, escolha o tipo de cálculo e os fundos.</p>` :
    `<table class="tb gr-tab"><thead><tr><th><span class="sr-only">Calcular</span></th><th class="t">Ranking</th><th class="t">Onde está</th><th class="t">Tipo de cálculo</th><th>Fundos</th><th>Atualizado em</th><th><span class="sr-only">Ações</span></th></tr></thead><tbody>${nomes.map((n) => {
      const x = g[n], M = modeloDe(x.modelo) || {}, k = esc(n);
      const acoes = x._origem === "equipe" ? `<button class="sec mini-btn" data-rk-copia="${k}" type="button" title="Cria uma cópia sua, que você pode alterar">⧉ Copiar para mim</button>`
        : `<button class="sec mini-btn" data-rk-ed="${k}" type="button">Editar</button>` +
          (x._origem === "local" && logado ? ` <button class="sec mini-btn" data-rk-up="${k}" type="button" title="Guarda na sua conta: aparece em qualquer computador e não some se o navegador apagar os dados">${ico("nuvem")}Enviar para a conta</button>` : "") +
          (x._origem === "meu" ? ` <button class="sec mini-btn" data-rk-comp="${k}" type="button">${x._comp ? ico("cadeado") + "Deixar só meu" : ico("pessoas") + "Compartilhar"}</button>` : "") +
          (x._origem === "meu" && st.nuvem?.admin ? ` <button class="sec mini-btn rk-fixo-btn" data-rk-fixo="${k}" type="button" aria-pressed="${!!x.fixo}" title="${x.fixo ? "Deixa de abrir sozinho para a equipe" : "Fixa para a equipe: aparece já calculado para todos ao abrir a página de rankings (e fica compartilhado)"}">${ico("pino")}${x.fixo ? "Soltar" : "Fixar para a equipe"}</button>` : "") +
          ` <button class="cart-rm" data-rk-del="${k}" type="button" title="Excluir ranking" aria-label="Excluir o ranking ${esc(x._nome)}">${ico("lixo")}</button>`;
      return `<tr class="linha-f${rkSel.has(n) ? " marcado" : ""}" data-rk="${esc(n)}" title="Clique para marcar ou desmarcar"><td><label class="tog"><input type="checkbox" data-rk-sel="${esc(n)}" aria-label="Calcular o ranking ${esc(n)}" ${rkSel.has(n) ? "checked" : ""}></label></td>
        <td class="t">${botaoFav("ranking", x)}<b>${esc(x._nome)}</b>${x.fixo ? ` <span class="rk-fixo" title="Fixado para a equipe: aparece já calculado ao abrir a página de rankings">${ico("pino")}Fixado na equipe</span>` : ""}</td><td class="t">${seloOrigem(x)}</td><td class="t">${esc(rotuloTipo(x.modelo, M, true) || x.modelo)} <small class="nota">· ${esc(M.periodo || "")} · janela ${M.jmMeses || "?"}m vs ${esc(M.bench || "")}
</small></td>
        <td>${x.cnpjs.length}</td><td>${x.atualizado ? new Date(x.atualizado).toLocaleDateString("pt-BR") : ""}</td>
        <td class="gr-acoes">${acoes}</td></tr>`; }).join("")}</tbody></table>`);
  const m = [...rkSel].length;
  $("#rkCalcular").disabled = !m;
  $("#rkCalcular").innerHTML = ico("trofeu") + `Calcular ${m || ""} ranking${m === 1 ? "" : "s"}`.replace("  ", " ");
  const fundos = new Set([...rkSel].flatMap((n) => g[n]?.cnpjs || []));
  $("#rkResumo").textContent = m ? `${m} ranking${pl(m)} marcado${pl(m)} · ${fundos.size} fundo${pl(fundos.size)} diferente${pl(fundos.size)} para carregar` : "Marque pelo menos um ranking.";
  salvarRkSel(); resumoLateralRk();
}

// ---------- editor de um ranking (nome, tipo de cálculo e fundos)
function abrirEditorRk(nome = null) {
  const x = nome ? lerRankings()[nome] : null;
  Object.assign(rkEd, { aberto: true, nomeOrig: nome, modelo: x?.modelo && modelos()[x.modelo] ? x.modelo : "MM", cnpjs: [...(x?.cnpjs || [])] });
  $("#rkNome").value = x?._nome || nome || "";
  $("#rkEdCompBox").hidden = !st.nuvem || x?._origem === "local"; $("#rkEdComp").checked = x?._origem === "meu" ? !!x._comp : true;
  $("#rkModelo").innerHTML = Object.entries(modelos()).map(([k, M]) => `<option value="${k}"${k === rkEd.modelo ? " selected" : ""}>${esc(rotuloTipo(k, M))}</option>`).join("");
  const grupos = Object.keys(lerGrupos()).sort((a, b) => a.localeCompare(b, "pt-BR"));
  $("#rkEdGrupo").innerHTML = `<option value="">★ Carregar de um grupo…</option>` + grupos.map((n) => `<option value="${esc(n)}">${esc(n)} (${lerGrupos()[n].cnpjs.length})</option>`).join("");
  $("#rkEdGrupo").hidden = !grupos.length;
  mostrarTelaRk("editor");
  renderEditorRk(); $("#rkNome").focus();
}
function renderEditorRk() {
  const M = modeloDe(rkEd.modelo), fmtP = (k) => `${metricaRank(k)?.nome || k} ${Math.abs(M.pesos[k])}%${M.pesos[k] < 0 ? " (menor é melhor)" : ""}`;
  $("#rkModeloInfo").innerHTML = `<b>${esc(M.nome)}</b>: métricas dos últimos ${esc(M.periodo.toLowerCase())}; janela móvel de ${M.jmMeses} meses contra o ${esc(nomeIndice(M.bench))}, ` +
    `aplicações dos últimos ${JM_ANOS} anos. Pesos: ${Object.keys(M.pesos).map(fmtP).join(" · ")}.`;
  $("#rkEdSel").innerHTML = `${ico("mais")}Fundos selecionados na lateral (${st.sel.length})`; $("#rkEdSel").disabled = !st.sel.length;
  const lista = ordenarFundos(rkEd.cnpjs.map((c) => st.porCnpj.get(c)).filter(Boolean), "rkEd");
  const fora = rkEd.cnpjs.filter((c) => !st.porCnpj.has(c));
  const parados = lista.filter((f) => situacaoCadastro(f));
  $("#rkEdInfo").innerHTML = `<b>${rkEd.cnpjs.length}</b> fundo${pl(rkEd.cnpjs.length)} no ranking` +
    (parados.length ? ` · <span class="neg"><span class="parado">⊘</span> ${parados.length} cancelado${pl(parados.length)} ou sem cota recente: ficam fora do cálculo` +
      ` (${parados.map((f) => `${esc(curto(f.NOME, 30))}: ${esc(situacaoCadastro(f).rot.toLowerCase())}`).join("; ")})</span>` : "") +
    (fora.length ? ` · <span class="neg">${fora.length} fora da base atual: ${fora.map(cnpjFmt).join(", ")}</span>` : "") +
    (parados.length || fora.length ? ` · entram no ranking cerca de <b>${rkEd.cnpjs.length - parados.length - fora.length}</b>` : "");
  recolhivel($("#rkEdInfo"));
  $("#rkEdFundos").innerHTML = lista.length ? `<table class="tb tab-fundos rm-ini">${cabFundos("rkEd", false, "x", "")}<tbody>${lista.map((f) =>
    `<tr><td><button class="cart-rm" data-rk-edrm="${f.CNPJ}" type="button" title="Tirar do ranking" aria-label="Tirar ${esc(f.NOME)} do ranking">×</button></td>${colsFundo().map((c) => celFundo(f, c)).join("")}</tr>`).join("")}</tbody></table>`
    : `<p class="nota" style="padding:10px">Nenhum fundo ainda. Use os botões acima para escolher na lista, colar CNPJs, carregar um grupo ou usar os selecionados.</p>`;
}
async function juntarNoEditor(cnpjs, substituir) {
  if (substituir === undefined && rkEd.cnpjs.length) {
    substituir = await perguntar("Juntar ou substituir?", `O ranking já tem ${rkEd.cnpjs.length} fundo${pl(rkEd.cnpjs.length)}. Os ${cnpjs.length} novos entram junto ou no lugar deles?`,
      [{ rot: "Cancelar", v: null }, { rot: "Adicionar aos atuais", v: false }, { rot: "Substituir", v: true, classe: "prim" }]);
    if (substituir == null) return;
  }
  rkEd.cnpjs = substituir ? [...new Set(cnpjs)] : [...new Set([...rkEd.cnpjs, ...cnpjs])];
  renderEditorRk();
}
async function salvarEditorRk() {
  const nome = $("#rkNome").value.trim(), g = lerRankings();
  if (!nome) { $("#rkNome").focus(); return; }
  if (rkEd.cnpjs.length < 2) { await avisar("Poucos fundos", "Um ranking precisa de pelo menos 2 fundos."); return; }
  // com login (ranking novo ou já da conta): salva na conta; um ranking deste computador continua no computador
  const orig = rkEd.nomeOrig ? g[rkEd.nomeOrig] : null;
  if (st.nuvem && (!orig || orig._origem === "meu")) {
    const outro = Object.entries(g).find(([k, x]) => x._origem === "meu" && x._nome.toLowerCase() === nome.toLowerCase() && k !== rkEd.nomeOrig);
    if (outro && !(await confirmar("Substituir o ranking?", `Você já tem na conta o ranking <b>${esc(nome)}</b>. Substituir?`, "Substituir"))) return;
    const r = await salvarNaNuvem({ id: orig?._id || outro?.[1]._id, tipo: "ranking", nome, compartilhado: $("#rkEdComp").checked, conteudo: conteudoRanking(rkEd.modelo, rkEd.cnpjs, { fixo: orig?._origem === "meu" && orig.fixo }) });
    if (!r.ok) { await avisar("Não foi possível salvar na conta", esc(r.erro)); return; }
    if (rkEd.nomeOrig) rkSel.delete(rkEd.nomeOrig);
    rkSel.add(nome); rkEd.aberto = false; $("#rkEditor").hidden = true; $("#rkListaBox").hidden = false; renderRkLista(); return;
  }
  if (g[nome] && nome !== rkEd.nomeOrig && !(await confirmar("Substituir o ranking?", `Já existe o ranking <b>${esc(nome)}</b> com ${g[nome].cnpjs.length} fundo${pl(g[nome].cnpjs.length)}. Substituir?`, "Substituir"))) return;
  if (rkEd.nomeOrig && rkEd.nomeOrig !== nome) { delete g[rkEd.nomeOrig]; if (rkSel.delete(rkEd.nomeOrig)) rkSel.add(nome); }
  g[nome] = { modelo: rkEd.modelo, cnpjs: [...rkEd.cnpjs], atualizado: new Date().toISOString() };
  gravarRankings(g); rkSel.add(nome);
  rkEd.aberto = false; $("#rkEditor").hidden = true; $("#rkListaBox").hidden = false; renderRkLista();
}

// ---------- cálculo
// Para cada fundo: as métricas do período do tipo de cálculo (o mesmo cálculo da tabela de métricas), a realização do objetivo
// de retorno e a consistência na janela móvel; depois a pontuação relativa. A posição do mês anterior vem do mesmo cálculo
// feito com a data final 1 mês antes (para a coluna "Var. mês").
function rodarRanking(M, itens, fim, detalhe) {
  const peso = Number($("#peso").value) / 100, iniJM = somarMeses(fim, -12 * JM_ANOS), meses = parseInt(M.periodo, 10);
  const inicioPer = somarMeses(fim, -meses), linhas = [], fora = [];
  for (const { c, f, cad } of itens) {
    if (!f || !f.d.length) { fora.push({ c, motivo: "sem cotas na base" }); continue; }
    if (f.d[0] > fim) { fora.push({ c, motivo: "ainda não existia nessa data" }); continue; }
    const ult = f.d[upperBound(f.d, fim) - 1];
    if (fim - ult > 10) { fora.push({ c, motivo: `sem cota desde ${fmtData(ult)}` }); continue; }
    const r = calcularFundo(f, st.idx.ibov, M.periodo, peso, { fimComum: fim, ...opcPeso() });
    if (!r) { fora.push({ c, motivo: "sem dados no período" }); continue; }
    const jm = janelaMovel(f, st.idx, { bench: M.bench, meses: M.jmMeses, ini: iniJM, fim });
    linhas.push(linhaRanking(M, c, cad, r, jm.length ? resumoJanela(jm) : null, detalhe ? jm : null, inicioPer));
  }
  return { ordem: ordemRanking(M, linhas), fora };
}
// um fundo no ranking: objetivo de retorno, valores das métricas e marca de histórico curto (igual no cálculo ao vivo e no pré-calculado)
function linhaRanking(M, c, cad, r, rs, jm, inicioPer) {
  const kObj = indiceObjetivo(cad.INDICADOR_DESEMPENHO);
  let obj = null;
  if (kObj && typeof r["% Anualizado"] === "number") { const rv = retornoVol(st.idx, kObj, r["Data Inicial"], r["Data Final"]); if (rv) obj = r["% Anualizado"] - rv.ret; }
  const v = {};
  for (const k of Object.keys(M.pesos)) v[k] = k === "_objetivo" ? obj : k === "_jmPos" ? rs?.pPositivas ?? null : k === "_jmBench" ? rs?.pAcima ?? null
    : typeof r[k] === "number" && Number.isFinite(r[k]) ? r[k] : null;
  v._jmN = rs?.total || 0;                                                // quantidade de janelas (opção "consistência × janelas")
  return { c, cad, r, obj, kObj, v, rs, jm, curto: r["Data Inicial"] - inicioPer > 31 };
}
function ordemRanking(M, linhas) {
  const porId = new Map(linhas.map((l) => [l.c, l]));
  return ordenarRanking(pontuar(linhas.map((l) => ({ id: l.c, v: l.v })), M.pesos, M), (id) => porId.get(id).r["% Acumulado"])
    .map((p, i) => ({ ...p, pos: i + 1, l: porId.get(p.id) }));
}
function montarRanking(nome, def, fundos) {
  const M = modeloDe(def.modelo), comp = COMPARACOES[st.rkComp] ? st.rkComp : "1m";      // a mesma data de comparação para todos os rankings
  const itens = [...new Set(def.cnpjs)].filter((c) => st.porCnpj.has(c)).map((c) => ({ c, f: fundos.get(c), cad: st.porCnpj.get(c) }));   // CNPJ repetido conta uma vez
  let fim = -Infinity;
  for (const { f } of itens) if (f?.d.length) fim = Math.max(fim, f.d[f.d.length - 1]);
  if (!Number.isFinite(fim)) return { nome, M, modelo: def.modelo, fim: null, ordem: [], fora: itens.map(({ c }) => ({ c, motivo: "sem cotas na base" })), apel: {} };
  const fimAnt = dataComparacao(fim, comp);
  const atual = rodarRanking(M, itens, fim, true), antes = rodarRanking(M, itens, fimAnt, false);
  const posAnt = new Map(antes.ordem.map((x) => [x.id, x.pos]));
  for (const x of atual.ordem) x.var = posAnt.has(x.id) ? posAnt.get(x.id) - x.pos : null;
  return { nome, def, M, modelo: def.modelo, fim, fimAnt, comp, rotVar: ROTULO_VAR[comp], iniJM: somarMeses(fim, -12 * JM_ANOS), ...atual, nDef: def.cnpjs.length,
    apel: apelidos(atual.ordem.map((x) => x.id)), foraDaBase: def.cnpjs.filter((c) => !st.porCnpj.has(c)) };
}
// ---------- rankings pré-calculados: as métricas de todos os fundos ativos já vêm prontas da atualização da base
// (mesmo código de cálculo, rodado no servidor). Vale quando o tipo de cálculo usa um período e uma janela pré-calculados,
// a comparação é com 1 mês antes, o peso é 100% e a data final do ranking é a da base. Senão, calcula ao vivo como antes.
const RK_PRE = { meta: undefined, arqs: new Map() };
async function metaRkPre() {
  if (RK_PRE.meta === undefined) RK_PRE.meta = await D.metaRankingPre();
  return RK_PRE.meta;
}
function tabelaRkPre(arq) {                                // [Map CNPJ -> métricas na data final, Map na data de comparação]
  const jm = arq.startsWith("jm");
  if (!RK_PRE.arqs.has(arq)) RK_PRE.arqs.set(arq, D.lerRankingPre(arq + ".parquet", RK_PRE.meta.gerado_em).then((linhas) => {
    const out = [new Map(), new Map()];
    for (const l of linhas) {
      const o = {};
      for (const [k, v] of Object.entries(l)) {
        if (k === "CNPJ" || k === "REF") continue;
        if (k.endsWith("~txt")) { if (v != null) o[k.slice(0, -4)] = v; continue; }      // texto no lugar do número (ex.: Beta sem dados)
        const [a, b] = jm ? k.split(".") : [k];
        if (b) (o[a] ||= {})[b] = v; else if (!(a in o)) o[a] = v;
      }
      out[l.REF].set(l.CNPJ, o);
    }
    return out;
  }).catch((e) => { RK_PRE.arqs.delete(arq); throw e; }));
  return RK_PRE.arqs.get(arq);
}
const mesesRk = (M) => parseInt(M.periodo, 10);
const fimDoRanking = (def) => Math.max(-Infinity, ...def.cnpjs.map((c) => st.porCnpj.get(c)?._dia).filter((d) => d != null));
// arquivos pré-calculados de um ranking: período e janela do tipo de cálculo, na data final dele (a cota mais recente entre os fundos)
function planoRkPre(def, meta) {
  const M = modeloDe(def.modelo), d = meta.datas.find((x) => x.fimDia === fimDoRanking(def));
  if (!d || !meta.periodos.includes(mesesRk(M)) || !meta.janelas.includes(`${M.jmMeses}_${M.bench}`)) return null;
  return { d, m: `m${mesesRk(M)}_${d.fimDia}`, jm: `jm${M.jmMeses}_${M.bench}_${d.fimDia}` };
}
// os arquivos de que estes rankings precisam (ou null: algum deles tem de ser calculado ao vivo)
// motivo de não usar o pré-calculado (ou "" quando dá); com 1m: ignora a data de comparação escolhida (rankings fixados ao abrir)
function motivoSemPreRk(defs, { com1m = false } = {}) {
  if (st.rkAoVivo) return "recalculado com as cotas da XP";
  if (!com1m && st.rkComp !== "1m") return `comparação com ${COMPARACOES[st.rkComp].toLowerCase()} (o pré-cálculo compara com 1 mês antes)`;
  const pondera = Number($("#peso").value) !== 100 || st.pesoPeriodo;   // só muda a "Var Diária Ponderada"
  if (pondera && defs.some((d) => Object.hasOwn(modeloDe(d.modelo).pesos, "Var Diária Ponderada"))) return "peso diferente de 100% numa métrica ponderada";
  return "";
}
async function preRk(defs, { com1m = false } = {}) {
  if (motivoSemPreRk(defs, { com1m })) return null;
  const meta = await metaRkPre(); if (!meta?.datas?.length || !defs.length) return null;
  const planos = defs.map((d) => planoRkPre(d, meta)); if (planos.some((x) => !x)) return null;
  const arqs = [...new Set(planos.flatMap((x) => [x.m, x.jm]))];
  try { const tabs = await Promise.all(arqs.map(tabelaRkPre)); return { meta, tab: new Map(arqs.map((a, i) => [a, tabs[i]])) }; }
  catch (e) { console.warn("rankings pré-calculados indisponíveis:", e); return null; }
}
function montarRankingPre(nome, def, P) {
  const M = modeloDe(def.modelo), meses = mesesRk(M), pl0 = planoRkPre(def, P.meta), mt = P.tab.get(pl0.m), jt = P.tab.get(pl0.jm);
  const itens = [...new Set(def.cnpjs)].filter((c) => st.porCnpj.has(c)).map((c) => ({ c, cad: st.porCnpj.get(c) }));
  const fim = pl0.d.fimDia, fimAnt = pl0.d.fimAntDia;
  const rodar = (ref, dia) => {
    const inicioPer = somarMeses(dia, -meses), linhas = [], fora = [];
    for (const { c, cad } of itens) {
      const r = mt[ref].get(c);
      if (!r) {                                                         // o mesmo motivo que o cálculo ao vivo daria
        const ini = cad.DATA_PRIMEIRA_COTA ? diaDe(cad.DATA_PRIMEIRA_COTA) : null;
        fora.push({ c, motivo: cad._dia == null ? "sem cotas na base" : ini != null && ini > dia ? "ainda não existia nessa data"
          : dia - cad._dia > 10 ? `sem cota desde ${fmtData(cad._dia)}` : "sem dados no período" });
        continue;
      }
      linhas.push(linhaRanking(M, c, cad, r, jt[ref].get(c) || null, null, inicioPer));
    }
    return { ordem: ordemRanking(M, linhas), fora };
  };
  const atual = rodar(0, fim), antes = rodar(1, fimAnt);
  const posAnt = new Map(antes.ordem.map((x) => [x.id, x.pos]));
  for (const x of atual.ordem) x.var = posAnt.has(x.id) ? posAnt.get(x.id) - x.pos : null;
  return { nome, def, M, modelo: def.modelo, fim, fimAnt, comp: "1m", rotVar: ROTULO_VAR["1m"], iniJM: somarMeses(fim, -12 * JM_ANOS), ...atual, nDef: def.cnpjs.length,
    apel: apelidos(atual.ordem.map((x) => x.id)), foraDaBase: def.cnpjs.filter((c) => !st.porCnpj.has(c)), _pre: true };
}
// cotas dos fundos que os gráficos (janela móvel e correlação), o painel e o relatório usam: só desses, em segundo plano
const rkCotasPend = new Set();
async function garantirCotasRk(cnpjs, R = null) {
  if (!st.rk) return;
  const faltam = [...new Set(cnpjs)].filter((c) => !st.rk.fundos.has(c) && !rkCotasPend.has(c) && st.porCnpj.has(c));
  if (faltam.length) {
    faltam.forEach((c) => rkCotasPend.add(c));
    try { const fs = await D.carregarFundos(faltam, st.idx.cdiAnterior); for (const [c, f] of fs) st.rk?.fundos.set(c, f); }
    catch (e) { console.error(e); }
    finally { faltam.forEach((c) => rkCotasPend.delete(c)); }
  }
  for (const X of R ? [R] : st.rk?.lista || []) {                          // janela móvel completa (para o gráfico) dos que já têm cotas
    if (!X._pre) continue;
    for (const x of X.ordem) { const f = st.rk.fundos.get(x.id); if (f && !x.l.jm) x.l.jm = janelaMovel(f, st.idx, { bench: X.M.bench, meses: X.M.jmMeses, ini: X.iniJM, fim: X.fim }); }
    X.corr = null; X.corrVis = null;
  }
}
async function cotasVisiveisRk() {
  const R = rkAtivo(); if (!R?._pre) return;
  const lista = fundosVisiveis(R).map((x) => x.id); if (lista.every((c) => st.rk.fundos.has(c))) return;
  await garantirCotasRk(lista, R);
  if (rkAtivo() === R) { renderRkJM(); renderRkCorr(); }
}
// recalcula ao vivo (todas as cotas): outra data de comparação ou as cotas mais recentes da XP
async function rankingsAoVivo() {
  if (!st.rk?.lista.length) return;
  const id = ++rkCalcId;                                                   // outro cálculo pedido depois deste vence
  const cnpjs = [...new Set(st.rk.lista.flatMap((R) => R.def.cnpjs))].filter((c) => st.porCnpj.has(c) && !st.rk.fundos.has(c));
  if (cnpjs.length) {
    abrirCarga(cnpjs); $("#cargaTit").textContent = `Rankings: carregando ${cnpjs.length} fundo${pl(cnpjs.length)}`;
    try { const fs = await carregarFundosCancelavel(cnpjs, (feitos, total, ev) => atualizarCarga(feitos, total, ev)); for (const [c, f] of fs) st.rk.fundos.set(c, f); fecharCarga(); }
    catch (e) { if (e.message !== INTERROMPIDO) console.error(e); fecharCarga(e.message); return; }
  }
  if (id !== rkCalcId) return;
  st.rk.lista = st.rk.lista.map((R) => ({ ...montarRanking(R.nome, R.def, st.rk.fundos), _xp: R._xp, _env: R._env })); renderRankings(); renderCarteira();
}
document.addEventListener("click", (e) => { if (e.target.closest?.("[data-rk-ao-vivo]")) { st.rkAoVivo = true; rankingsAoVivo(); } });

let rkCalcId = 0;
// esqueleto da tabela enquanto os arquivos pré-calculados chegam (alguns segundos na 1ª vez do dia)
function esqueletoRk(on, texto = "Carregando os rankings…") {
  const el = $("#rkEsqueleto"); if (!el) return;
  if (on) { $(".rk-esq-txt", el).textContent = texto; $("#rkVazio").hidden = true; $("#secRank").hidden = true; }
  el.hidden = !on;
  if (!on) renderRankings();                                              // volta o aviso de vazio ou a tabela
}
// ao abrir a página (ou quando os rankings da conta chegam): os rankings fixados para a equipe, se vierem pré-calculados
document.addEventListener("click", (e) => { if (!e.target.closest?.("[data-rk-calc-fixos]")) return;
  const todos = lerRankings(); calcularRankings({ nomes: Object.keys(todos).filter((n) => todos[n].fixo) }); });
function rankingsAoAbrir() {
  if (st.pagina !== "rankings" || st.rk?.lista.length || !st.idx) return;
  // com login, os fixados só são conhecidos quando a lista da conta chega: até lá, aviso + esqueleto com os nomes da última visita
  if (lerSessaoEquipe() && !st.nuvem) {
    const ult = pref("rkFixosNomes", null);                                   // null: 1ª visita (ainda não sabe se há fixados)
    if (!Array.isArray(ult) || ult.length) { st.rkAguardando = true;
      esqueletoRk(true, Array.isArray(ult) ? `Aguarde: carregando os rankings fixados (${ult.join(", ")})…` : "Aguarde: carregando os rankings da equipe…"); }
    return;
  }
  const todos = lerRankings(), fixos = Object.keys(todos).filter((n) => todos[n].fixo);
  if (st.nuvem) salvar("rkFixosNomes", fixos.map((n) => todos[n]._nome || n));      // para o aviso da próxima visita
  if (fixos.length) { st.rkAguardando = false; calcularRankings({ automatico: true, nomes: fixos }); }   // só os fixados abrem sozinhos
  else fimAguardoRk();
}
// nada para abrir (ou a conta não carregou): tira o esqueleto e volta o aviso de página vazia
function fimAguardoRk() { if (!st.rkAguardando) return; st.rkAguardando = false; $("#rkEsqueleto").hidden = true; renderRankings(); }
async function calcularRankings({ automatico = false, nomes: soEstes = null } = {}) {
  const id = ++rkCalcId;
  await chartPronto;
  const todos = lerRankings(), nomes = [...(soEstes || rkSel)].filter((n) => todos[n]).sort((a, b) => (todos[b].fixo - todos[a].fixo) || a.localeCompare(b, "pt-BR"));
  if (!nomes.length) return;
  const mostra = st.pagina === "rankings" && !st.rk?.lista.length;          // página vazia: esqueleto da tabela enquanto lê os arquivos
  if (mostra) esqueletoRk(true, `Aguarde: ${automatico && soEstes ? "carregando os rankings fixados" : "carregando os rankings"} (${nomes.map((n) => todos[n]._nome || n).join(", ")})…`);
  let P;
  try { P = await preRk(nomes.map((n) => todos[n]), { com1m: automatico }); }
  finally { if (mostra && id === rkCalcId) { $("#rkEsqueleto").hidden = true; $("#rkVazio").hidden = painelRkAberto(); } }
  if (id !== rkCalcId) return;                                             // outro cálculo começou enquanto lia os arquivos
  if (P && automatico && st.rkComp !== "1m") { st.rkCompAuto = st.rkComp; st.rkComp = "1m"; renderCompRk(); }   // volta ao padrão da pessoa ao trocar
  if (P) {                                                                 // pré-calculado: pronto na hora, as cotas dos gráficos vêm depois
    st.rk = { lista: nomes.map((n) => montarRankingPre(n, todos[n], P)), fundos: new Map(st.rk?.fundos || []), ativo: 0 }; semZoom("gRkJM");
    if (!automatico) { estadoPainelRk(false); mostrarPagina("rankings"); }
    renderRankings(); renderCarteira(); atualizarEspaco();
    return;
  }
  if (automatico) {                                                        // ao abrir a página só mostra o que já está pronto
    if (soEstes) $("#rkVazio").innerHTML = `<p>Os rankings fixados para a equipe (${esc(nomes.join(", "))}) não abriram sozinhos: ` +
      `${esc(motivoSemPreRk(nomes.map((n) => todos[n]), { com1m: true }) || "não estão pré-calculados para o tipo de cálculo ou a data deles")}.</p>` +
      `<button class="prim" type="button" data-rk-calc-fixos>${ico("trofeu")}Calcular os rankings fixados</button>`;
    return;
  }
  const cnpjs = [...new Set(nomes.flatMap((n) => todos[n].cnpjs))].filter((c) => st.porCnpj.has(c));
  estadoPainelRk(false);
  abrirCarga(cnpjs); $("#cargaTit").textContent = `Rankings: carregando ${cnpjs.length} fundo${pl(cnpjs.length)}`;
  try {
    const fundos = await carregarFundosCancelavel(cnpjs, (feitos, total, ev) => atualizarCarga(feitos, total, ev));
    const lista = [];
    for (let i = 0; i < nomes.length; i++) {
      faseCarga(`calculando o ranking ${nomes[i]} (${i + 1} de ${nomes.length})…`, 90 + 8 * i / nomes.length); await pausa();
      lista.push(montarRanking(nomes[i], todos[nomes[i]], fundos));
    }
    if (id !== rkCalcId) return;
    st.rk = { lista, fundos, ativo: 0 }; semZoom("gRkJM");
    faseCarga("montando as tabelas…", 99); await pausa();
    mostrarPagina("rankings");
    renderRankings(); renderCarteira(); fecharCarga(); atualizarEspaco();
  } catch (e) { if (e.message !== INTERROMPIDO) console.error(e); fecharCarga(e.message); }
}

// ---------- exibição
// Top 3 com cores de medalha (ouro, prata e bronze) em todas as tabelas e gráficos; os demais ficam mais discretos.
const MEDALHAS = [{ cor: "#e6b400", fundo: "#fff4c2", nome: "ouro" }, { cor: "#8e99a6", fundo: "#eceff3", nome: "prata" }, { cor: "#9c5a2c", fundo: "#f3dfcf", nome: "bronze" }];
const medalha = (pos) => MEDALHAS[pos - 1] || null;
const rkAtivo = () => st.rk?.lista[st.rk.ativo];
const nomeRk = (R, c) => R.apel[c] || curto(st.porCnpj.get(c)?.NOME || c);
const coresRk = (R) => Object.fromEntries(R.ordem.map((x, i) => [x.id, medalha(x.pos)?.cor || PALETA[(i + 3) % PALETA.length]]));
const usaIbov = (R) => R.M.bench === "IBOV";
const classeMedalha = (pos) => (pos <= 3 ? `rk-m${pos}` : "");
const fundosVisiveis = (R) => (st.rkTodos ? R.ordem : R.ordem.slice(0, TOP_RANK));     // o botão "ranking completo" vale para tudo
function renderRankings() {
  $("#rkVazio").hidden = !!st.rk?.lista.length || painelRkAberto();     // com o painel de montar aberto, o aviso de vazio sai
  if (!st.rk?.lista.length) { $("#secRank").hidden = true; return; }
  $("#secRank").hidden = false;
  if (st.rk.ativo >= st.rk.lista.length) st.rk.ativo = 0;
  const fixos = lerRankings();
  $("#rkPills").innerHTML = st.rk.lista.map((R, i) => `<button data-rk-pill="${i}" aria-pressed="${i === st.rk.ativo}"${fixos[R.nome]?.fixo ? ' title="Fixado para a equipe"' : ""}>${fixos[R.nome]?.fixo ? ico("pino") : ""}${esc(R.nome)}</button>`).join("");
  aplicarMinimizados();
  renderRkTudo();
  avisoDestaqueRk();
}
// período do cálculo do ranking ativo, em destaque ao lado da escolha do ranking (só mostra; muda no tipo de ranking)
function renderRkPer() { const R = rkAtivo(); $("#rkPer").innerHTML = R?.M?.periodo ? `<span class="rk-per-val">${esc(rotPer(R.M.periodo))}</span>` : ""; }
function renderRkTudo() { renderRkPer(); renderRkBotao(); renderRkTabela(); renderRkPontos(); renderRkJM(); renderRkCorr(); renderRkPesos(); avisoDestaqueRk(); cotasVisiveisRk(); }
function renderRkBotao() {                       // botão da barra fixa (acompanha a rolagem) e o de baixo da tabela
  const R = rkAtivo(), n = R?.ordem.length || 0, todos = !!st.rkTodos;
  for (const b of $$(".rk-alterna")) {
    b.hidden = n <= TOP_RANK; b.setAttribute("aria-pressed", String(todos)); b.setAttribute("aria-expanded", String(todos));
    // os dois rótulos ficam no botão (um invisível): na barra fixa ele mantém a largura do maior, e a barra não muda de layout ao alternar
    const rot = (ativo, html) => `<span class="rk-rot"${ativo ? "" : " data-off"}>${html}</span>`;
    // rot-l / rot-c: texto longo (computador) e curto (celular)
    b.innerHTML = rot(todos, `▴ <span class="rot-l">Mostrar só o top ${TOP_RANK}</span><span class="rot-c">Top ${TOP_RANK}</span>`) +
      rot(!todos, `▾ <span class="rot-l">Mostrar o ranking completo</span><span class="rot-c">Todos</span> <span class="nota">(${n}<span class="rot-l"> fundos</span>)</span>`);
  }
}
function linhaRk(R, x) {
  const r = x.l.r, cad = x.l.cad;
  return { _c: x.id, pos: x.pos, var: x.var, Fundo: cad.NOME, CNPJ: cnpjFmt(x.id), cvm: cad.CLASSIFICACAO_CVM || "", anbima: cad.CLASSIFICACAO_ANBIMA || "",
    pl: cad.VL_PATRIM_LIQ ?? null, rentAA: r["% Anualizado"], capt: r["Captação Líquida no Período"], pctCDI: r["%CDI"], cdiMais: r["CDI +"],
    obj: x.l.obj, objIdx: x.l.kObj, dias: usaIbov(R) ? r["% de dias acima do IBOV"] : r["% de dias acima do CDI"], beta: r.Beta, vol: r.Volatilidade,
    sharpe: r["Sharpe Anualizado"], mdd: r.Queda, recup: r["Duração da Recuperação"], total: x.total, perf: x.grupos.Performance, cons: x.grupos["Consistência"],
    risco: x.grupos.Risco, curto: x.l.curto, ini: r["Data Inicial"], ...(st.xp ? (() => { const q = camposXP(x.id);
      return { ...q, _classif: q["Classificação XP"] || cad.CLASSIFICACAO_ANBIMA || cad.CLASSIFICACAO_CVM || "" }; })() : {}) };
}
const varHTML = (v) => (v == null ? `<span class="rk-novo" title="Não estava no ranking do mês anterior">novo</span>` : v > 0 ? `<span class="rk-sobe">▲ ${v}</span>`
  : v < 0 ? `<span class="rk-desce">▼ ${-v}</span>` : `<span class="rk-igual">▬ 0</span>`);
const posHTML = (v) => (v <= 3 ? `<span class="rk-pos rk-pos${v}" title="${medalha(v).nome}">${v}</span>` : `<span class="rk-pos">${v}</span>`);
function colunasRk(R, tela = false) {
  const mi = (v) => (typeof v === "number" ? br(v / 1e6, 1) : "");
  return [
    { chave: "pos", nome: "Pos.", tipo: "int", g: "Ranking", html: posHTML }, { chave: "var", nome: `Var. ${R.rotVar || "mês"}`, tipo: "int", g: "Ranking", html: (v) => varHTML(v) },
    ...(tela && st.xp ? [{ ...colunaCadeado(), g: "Ranking" }] : []),
    { chave: "Fundo", nome: "Fundo", tipo: "txt", g: "Ranking", html: (v, l) => `${l.curto ? `<span class="rk-curto" title="Histórico menor que o período do ranking (desde ${fmtData(l.ini)})">⚑</span>` : ""}<span class="lk-fundo" tabindex="0" role="button" data-mini="${esc(l._c)}">${esc(v)}</span>` },
    { chave: "total", nome: "Pontuação", tipo: "num2", g: "Ranking", dica: "Pontuação total (0 a 100); passe o mouse no valor para ver a divisão",
      html: (v, l) => `<b class="rk-tot" title="${esc(`Performance: ${br(l.perf, 1)}\nConsistência: ${br(l.cons, 1)}\nRisco: ${br(l.risco, 1)}`)}">${br(v, 1)}</b>` },
    ...(tela ? [] : [{ chave: "perf", nome: "Performance", tipo: "num2", g: "Pontos por grupo", html: (v) => br(v, 1) }, { chave: "cons", nome: "Consistência", tipo: "num2", g: "Pontos por grupo", html: (v) => br(v, 1) },
      { chave: "risco", nome: "Risco", tipo: "num2", g: "Pontos por grupo", html: (v) => br(v, 1) }]),
    ...(tela && st.xp ? [colunaClassif("Cadastro")] : [{ chave: "cvm", nome: "Classificação CVM", tipo: "txt", g: "Cadastro" }, { chave: "anbima", nome: "Classificação ANBIMA", tipo: "txt", g: "Cadastro" }]),
    { chave: "pl", nome: "PL (R$ mi)", tipo: "valor", g: "Patrimônio", html: mi },
    { chave: "capt", nome: "Captação líquida (R$ mi)", tipo: "valor", g: "Patrimônio", html: (v) => `<span style="${corSinal(v)}">${mi(v)}</span>` },
    { chave: "rentAA", nome: "Rent. anualizada", tipo: "pct", cor: true, g: "Performance" },
    { chave: "pctCDI", nome: "Rent. %CDI", tipo: "pct", g: "Performance" }, { chave: "cdiMais", nome: "CDI +", tipo: "pct", cor: true, g: "Performance" },
    ...(R.M.pesos._objetivo ? [{ chave: "obj", nome: "Objetivo de retorno (+)", tipo: "pct", cor: true, g: "Performance",
      html: (v, l) => (v == null ? `<span class="nota" title="Sem objetivo de retorno reconhecível no cadastro da CVM">N/D</span>` : `<span style="${corSinal(v)}" title="Acima do ${esc(nomeIndice(l.objIdx))} ao ano">${brPct(v)}</span>`) }] : []),
    { chave: "dias", nome: `Dias acima do ${usaIbov(R) ? "IBOV" : "CDI"}`, tipo: "pct", g: "Consistência" },
    ...(usaIbov(R) ? [{ chave: "beta", nome: "Beta", tipo: "num2", g: "Risco" }] : []),
    { chave: "vol", nome: "Volatilidade", tipo: "pct", g: "Risco" }, { chave: "sharpe", nome: "Sharpe", tipo: "num2", cor: true, g: "Risco" },
    { chave: "mdd", nome: "MDD", tipo: "pct", cor: true, g: "Risco" }, { chave: "recup", nome: "Dias para recuperação do MDD", tipo: "int", g: "Risco" },
    ...(st.xp ? colunasXP().filter((c) => !(tela && (c.chave === "Classificação XP" || c.chave === "Captação"))) : []),
  ];
}
// tabela do ranking na tela: as mesmas colunas resumidas da tabela de métricas (no período do ranking) + posição, variação e pontuação
// (os relatórios continuam com colunasRk/linhaRk, que trazem todas as colunas)
function colunasRkTela(R) {
  const rk = Object.fromEntries(colunasRk(R, true).map((c) => [c.chave, c]));
  const [v1, ...v2] = rk.var.nome.split(" ");
  const todos = colunasResumoMetricas(), naFrente = ["_hubId", "Captação", "Investidor", "Risco", "Fundo"];
  const resumo = todos.filter((c) => !naFrente.includes(c.chave));
  const inv = todos.find((c) => c.chave === "Investidor"), risco = todos.find((c) => c.chave === "Risco");
  return [{ ...rk.pos }, { ...rk.var, linhas: [v1, v2.join(" ")] }, ...(st.xp ? [{ ...colunaHub(), g: "Ranking" }, { ...colunaCadeado(), g: "Ranking" }, { ...inv, g: "Ranking" }, { ...risco, g: "Ranking" }] : []),
    { ...rk.Fundo }, { ...rk.total, linhas: ["Pontuação"] }, ...resumo];
}
function linhaRkTela(R, x) {
  const l = linhaRk(R, x), r = x.l.r;
  const out = { ...l, "% Acumulado": r["% Acumulado"], "%CDI": r["%CDI"], Volatilidade: r.Volatilidade, "Sharpe Anualizado": r["Sharpe Anualizado"],
    "Índice de Dor": r["Índice de Dor"], "% de dias acima do CDI": r["% de dias acima do CDI"], Queda: r.Queda,
    "Maior Período em Dias Underwater": r["Maior Período em Dias Underwater"], _pl: l.pl, _capt: l.capt,
    "Classificação ANBIMA": l.anbima, "Classificação CVM": l.cvm, _classif: l._classif || l.anbima || l.cvm || "" };
  if (out["XP Nome"]) { out._nomeCVM = l.Fundo; out.Fundo = String(out["XP Nome"]).toLocaleUpperCase("pt-BR"); }   // nome da XP; os dois no minigráfico
  return out;
}
function renderRkTabela() {
  const R = rkAtivo(); if (!R) return;
  const todos = !!st.rkTodos, colunas = colunasRkTela(R);
  const linhas = ordenar(fundosVisiveis(R).map((x) => linhaRkTela(R, x)), "rk", colunas);
  $("#rkInfo").innerHTML = !R.fim ? "Nenhum fundo com cotas." : `<b>${esc(R.M.nome)}</b> · métricas dos últimos ${esc(R.M.periodo.toLowerCase())} até ${fmtData(R.fim)} · janela móvel de ${R.M.jmMeses} meses ` +
    `contra o ${esc(nomeIndice(R.M.bench))} (aplicações desde ${fmtData(R.iniJM)}) · <b>${R.ordem.length}</b> fundo${pl(R.ordem.length)} analisado${pl(R.ordem.length)}` +
    (R.nDef > R.ordem.length ? ` (de ${R.nDef} no ranking; os demais estão listados abaixo da tabela)` : "") +
    (R.ordem.length > TOP_RANK && !todos ? ` · mostrando o top ${TOP_RANK}` : "") + ` · "Var. ${esc(R.rotVar || "mês")}" compara com o ranking de ${fmtData(R.fimAnt)}` +
    (R._pre && st.rkCompAuto && st.rkComp === "1m" ? ` · <span class="nota">aberto comparando com 1 mês antes (o seu padrão é ${esc(COMPARACOES[st.rkCompAuto].toLowerCase())}; troque em "Comparar com")</span>` : "") +
    (R._pre ? ` · <span class="rk-pre" title="As métricas de todos os fundos são calculadas toda noite, na atualização da base, com o mesmo cálculo do site">⚡ calculado na atualização da base (cotas da CVM até ${fmtData(R.fim)})</span>` +
      (st.xp ? ` <button type="button" class="link" data-rk-ao-vivo title="Baixa as cotas de todos os fundos e recalcula com as cotas mais recentes da planilha da XP">recalcular com as cotas da XP</button>` : "") : "");
  $("#rkTabela").innerHTML = tabelaHTML({ colunas, linhas, fixas: st.xp ? 7 : 3, larguras: st.xp ? [64, 66, 80, 72, 48, 56, 250] : [64, 66, 270],          /* Pos. = 64 px (a medalha não cabe em 48) */ grupos: colunas.map((c) => c.g), ordenavel: "rk", altura: 560,
    destacar: linhas.map((l) => casa(st.destaque, l.Fundo, l.CNPJ, l._nomeCVM)), classes: linhas.map((l) => classeMedalha(l.pos)),
    ...medianaRk(R, (x) => linhaRkTela(R, x)) });
  const fora = [...R.fora.map((x) => `${esc(curto(st.porCnpj.get(x.c)?.NOME || cnpjFmt(x.c), 50))} (${esc(x.motivo)})`), ...(R.foraDaBase || []).map((c) => `${cnpjFmt(c)} (fora da base)`)];
  $("#rkFora").innerHTML = (R.ordem.some((x) => x.l.curto) ? `<span class="rk-curto">⚑</span> histórico menor que o período do ranking (entra assim mesmo, com as métricas do tempo que tem). ` : "") +
    (fora.length ? `<b>Fora do ranking (${fora.length}):</b> ${fora.join("; ")}.` : "");
  recolhivel($("#rkFora"));
}
function renderRkPontos() {
  const R = rkAtivo(); if (!R) return;
  const somaR = somaPesos(R.M.pesos);
  const avisoP = Math.abs(somaR - 100) > 0.01 ? `<p class="nota neg">Os pesos do tipo "${esc(R.M.nome)}" somam ${br(somaR, 1).replace(",0", "")}%: os pontos foram calculados proporcionalmente, como se fossem 100%.</p>` : "";
  const ks = GRUPOS_RANK.flatMap((g) => Object.keys(R.M.pesos).filter((k) => grupoMetrica(R.M, k) === g));
  const fmtValor = (m) => (v) => (v == null ? `<span class="nota">sem valor</span>` : m.tipo === "valor" ? br(v / 1e6, 1) + " mi" : esc(FMT[m.tipo]?.(v) ?? v));
  const colunas = [{ chave: "pos", nome: "Pos.", tipo: "int", g: "Ranking", html: posHTML }, { chave: "Fundo", nome: "Fundo", tipo: "txt", g: "Ranking", html: (v, l) => `<span class="lk-fundo" tabindex="0" role="button" data-mini="${esc(l._c)}">${esc(v)}</span>` },
    { chave: "total", nome: "Pontuação", tipo: "num2", g: "Ranking", html: (v) => `<b>${br(v, 2)}</b>` },
    ...GRUPOS_RANK.map((g) => ({ chave: `g:${g}`, nome: g, tipo: "num2", g: "Pontos por grupo", html: (v) => br(v, 2) })),
    ...ks.flatMap((k) => { const m = metricaRank(k), p = R.M.pesos[k], prop = R.M.jmProporcional && METRICAS_JM.includes(k), esc1 = escalaPesos(R.M.pesos);
      const pe = Math.abs(p) * esc1, ajust = Math.abs(esc1 - 1) > 1e-9;
      const gnome = `${m.nome} · peso ${Math.abs(p)}${ajust ? ` (≈ ${br(pe, 1)} proporcional)` : ""} · ${prop ? "consistência × janelas" : p > 0 ? "maior é melhor" : (R.M.dirs?.[k] || 1) < 0 || p < 0 ? "menor é melhor" : "maior é melhor"}`;
      return [{ chave: `v:${k}`, nome: "Valor", tipo: m.tipo, g: gnome,
          html: prop ? (v, l) => `${fmtValor(m)(v)}${l[`j:${k}`] != null ? ` <small class="nota" title="Janelas deste fundo em relação ao fundo com mais janelas">× ${br(l[`j:${k}`] * 100, 0)}% das janelas</small>` : ""}` : fmtValor(m) },
        { chave: `n:${k}`, nome: prop ? "Nota (consist. × janelas)" : "Nota (0 a 1)", tipo: "num2", g: gnome, html: (v) => br(v, 2) },
        { chave: `p:${k}`, nome: `Pontos (de ${br(pe, ajust ? 1 : 0)})`, tipo: "num2", g: gnome, html: (v) => `<b>${br(v, 2)}</b>` }]; })];
  const linhaPts = (x) => ({ _c: x.id, pos: x.pos, Fundo: nomeRk(R, x.id), CNPJ: cnpjFmt(x.id), total: x.total,
    ...Object.fromEntries(GRUPOS_RANK.map((g) => [`g:${g}`, x.grupos[g]])),
    ...Object.fromEntries(ks.flatMap((k) => [[`v:${k}`, x.notas[k].valor], [`n:${k}`, x.notas[k].nota], [`p:${k}`, x.notas[k].pontos], [`j:${k}`, x.notas[k].pJan ?? null]])) });
  const linhas = ordenar(fundosVisiveis(R).map(linhaPts), "rkPts", colunas);
  $("#rkPontos").innerHTML = avisoP + tabelaHTML({ colunas, linhas, fixas: 2, larguras: [52, 240], grupos: colunas.map((c) => c.g), ordenavel: "rkPts", altura: 520, centralizar: true,
    destacar: linhas.map((l) => casa(st.destaque, l.Fundo, l.CNPJ)), classes: linhas.map((l) => classeMedalha(l.pos)), ...medianaRk(R, linhaPts) });
}
function topRk(R) { return R.ordem.slice(0, TOP_RANK); }
// linha das medianas dos rankings: os 30 melhores (mais perto dos fundos que olhamos do que o ranking inteiro)
const TOP_MEDIANA = 30;
const medianaRk = (R, linhaDe, filtro = () => true) => { const L = R.ordem.slice(0, TOP_MEDIANA).filter(filtro);
  return { mediana: L.map(linhaDe), rotMediana: R.ordem.length > TOP_MEDIANA ? `top ${TOP_MEDIANA}` : null }; };
// séries da janela móvel: top 3 em linha grossa com a cor da medalha; os demais finos e mais claros
function seriesJMRk(R, lista) {
  const cores = coresRk(R);
  return lista.filter((x) => x.l.jm?.length).map((x) => { const v = x.l.jm.filter((j) => j.dif != null);
    const q = st.xp ? camposXP(x.id) : {};
    return { nome: `${x.pos}. ${nomeRk(R, x.id)}`, c: x.id, pos: x.pos, cor: cores[x.id], x: v.map((j) => j.ini), y: v.map((j) => j.dif), forte: x.pos <= 3, fraca: x.pos > 3,
      busca: [cnpjFmt(x.id), st.porCnpj.get(x.id)?.NOME || "", q["XP Nome"] || ""] }; });
}
function renderRkJM() {
  const R = rkAtivo(); if (!R) return;
  const lista = fundosVisiveis(R);
  $("#rkTitJM").textContent = `Janela móvel ${st.rkTodos ? "de todos os fundos" : `do top ${TOP_RANK}`} · ${R.M.jmMeses} meses contra o ${nomeIndice(R.M.bench)}`;
  const series = seriesJMRk(R, lista).sort((a, b) => b.pos - a.pos);       // top 3 desenhado por cima
  // fundo destacado: só ele fica forte (o top 3 também clareia), como na Análise
  if (st.destaque && series.some((s) => casa(st.destaque, s.nome, ...s.busca))) for (const s of series) { s.forte = casa(st.destaque, s.nome, ...s.busca); s.fraca = !s.forte; }
  const xs = series.flatMap((s) => [s.x[0], s.x[s.x.length - 1]]).filter((v) => v != null);
  grafico("gRkJM", series, { ref: 0, xMin: xs.length ? Math.min(...xs) : undefined, xMax: xs.length ? Math.max(...xs) : undefined, tituloX: (d) => `Aplicação em ${fmtData(d)}` });
  const porId = new Map(R.ordem.map((x) => [x.id, x]));
  $("#legRkJM").innerHTML = tabelaLegenda("rkJM", series.map((s) => ({ Fundo: s.nome, _c: s.c, cor: s.cor, _classe: classeMedalha(s.pos),
    Final: s.y.length ? s.y[s.y.length - 1] : null, Mediana: porId.get(s.c)?.l.rs?.med.dif ?? null })), ["Final", "Mediana"], { rk: true, n: R.ordem.length });
  renderRkJMTab();
}
function renderRkJMTab() {
  const R = rkAtivo(); if (!R) return;
  const lista = fundosVisiveis(R).filter((x) => x.l.rs);
  $("#tabRkJM").innerHTML = lista.length ? htmlResumoJM(lista.map((x) => ({ _c: x.id, _pos: x.pos, Fundo: `${x.pos}. ${x.l.cad.NOME}`, CNPJ: cnpjFmt(x.id), resumo: x.l.rs })),
    nomeIndice(R.M.bench), "rkJMt", (l) => classeMedalha(l._pos), ...(({ mediana, rotMediana }) => [mediana, rotMediana])(medianaRk(R, (x) => ({ resumo: x.l.rs }), (x) => x.l.rs))) : `<p class="nota">Nenhum fundo tem histórico para uma janela de ${R.M.jmMeses} meses.</p>`;
}
function dadosCorrRk(R, lista = topRk(R)) {
  if (lista.length < 2) return null;
  const ini = Math.min(...lista.map((x) => x.l.r["Data Inicial"])), fim = Math.max(...lista.map((x) => x.l.r["Data Final"])), cores = coresRk(R);
  const itens = lista.map((x) => ({ nome: nomeRk(R, x.id), c: x.id, cnpj: cnpjFmt(x.id), cor: cores[x.id], ret: retornosFundo(st.rk.fundos.get(x.id), ini, fim) }));
  itens.push({ nome: "IBOV", cor: corIndice("IBOV"), bench: true, ret: retornosDiarios(st.idx, "IBOV", ini, fim) });
  return { itens, m: matrizCorrelacao(itens.map((i) => i.ret)), ini, fim };
}
function renderRkCorr() {
  const R = rkAtivo(); if (!R) return;
  const chave = st.rkTodos ? "todos" : "top";
  $("#rkTitCorr").textContent = st.rkTodos ? "Correlação de todos os fundos" : `Correlação do top ${TOP_RANK}`;
  if (R._pre && fundosVisiveis(R).some((x) => !st.rk.fundos.has(x.id))) { $("#tabRkCorr").innerHTML = `<p class="nota">Carregando as cotas dos fundos para a correlação…</p>`; return; }
  if (!R.corrVis || R.corrVis.chave !== chave) R.corrVis = { chave, d: dadosCorrRk(R, fundosVisiveis(R)) };
  $("#rkTitCorr").textContent = st.rkTodos ? "Correlação de todos os fundos" : `Correlação do top ${TOP_RANK}`;
  if (!R.corrVis.d) { $("#tabRkCorr").innerHTML = `<p class="nota">Precisa de pelo menos 2 fundos.</p>`; return; }
  renderMatrizCorr("tabRkCorr", "rk", R.corrVis.d.itens, R.corrVis.d.m);
}
// pesos como no relatório de referência: cada grupo com as métricas que o compõem e a soma, e uma pizza com a divisão
const CORES_GRUPO = { Performance: "#1f5aa6", "Consistência": "#0c8a4e", Risco: "#d0262c" };
function gruposPesosRk(M) {
  return GRUPOS_RANK.map((g) => { const ks = Object.keys(M.pesos).filter((k) => grupoMetrica(M, k) === g);
    return { g, total: ks.reduce((s, k) => s + Math.abs(M.pesos[k]), 0) / 100, metricas: ks.map((k) => ({ nome: metricaRank(k).nome, peso: Math.abs(M.pesos[k]) / 100, menor: M.pesos[k] < 0 })) }; });
}
function tabelaPesosRk(M) {                       // usada também no relatório
  const out = [];
  for (const G of gruposPesosRk(M)) G.metricas.forEach((m, i) => out.push({ g: G.g, primeira: i === 0, n: G.metricas.length, total: G.total, nome: m.nome, peso: m.peso, dir: m.menor ? "menor é melhor" : "maior é melhor" }));
  return out;
}
function renderRkPesos() {
  const R = rkAtivo(); if (!R) return;
  const ls = tabelaPesosRk(R.M);
  $("#rkPesos").innerHTML = `<div class="rk-pesos-grade"><div>
    <p class="nota">${esc(R.M.nome)}: métricas dos últimos ${esc(R.M.periodo.toLowerCase())}; janela móvel de ${R.M.jmMeses} meses contra o ${esc(nomeIndice(R.M.bench))}.
      "Realização do objetivo" = rentabilidade ao ano menos a do índice que o fundo declara como objetivo na CVM.</p>
    <table class="tb rk-pesos-tab"><thead><tr><th class="t">Categoria</th><th class="t">Métrica</th><th>Peso</th><th>Soma</th></tr></thead><tbody>${ls.map((l) => `<tr class="rk-g-${l.g === "Performance" ? "perf" : l.g === "Risco" ? "risco" : "cons"}">` +
      (l.primeira ? `<td class="t rk-cat" rowspan="${l.n}" style="border-left:4px solid ${CORES_GRUPO[l.g]}"><b>${esc(l.g)}</b></td>` : "") +
      `<td class="t">${esc(l.nome)} <small class="nota">${l.dir === "menor é melhor" ? "(menor é melhor)" : ""}</small></td><td>${brPct(l.peso, 0)}</td>` +
      (l.primeira ? `<td class="rk-soma" rowspan="${l.n}"><b>${brPct(l.total, 0)}</b></td>` : "") + `</tr>`).join("")}
      <tr class="cart-total"><td class="t" colspan="2">Total</td><td>100%</td><td>100%</td></tr></tbody></table></div>
    <div class="rk-pizza"><canvas id="gRkPesos"></canvas></div></div>`;
  graficoPesosRk(R.M);
}
function graficoPesosRk(M) {
  const G = gruposPesosRk(M);
  st.graficos.gRkPesos?.destroy();
  if (!Chart) return;
  st.graficos.gRkPesos = new Chart($("#gRkPesos"), {
    type: "doughnut",
    data: { labels: G.map((x) => x.g), datasets: [{ data: G.map((x) => x.total * 100), backgroundColor: G.map((x) => CORES_GRUPO[x.g]), borderColor: escuro() ? "#151b41" : "#fff", borderWidth: 2 }] },
    options: { animation: false, responsive: true, maintainAspectRatio: false, cutout: "45%",
      plugins: { legend: { position: "bottom", labels: { color: corTexto(), font: { weight: "600" } } },
        tooltip: { callbacks: { label: (it) => ` ${it.label}: ${br(it.parsed, 0)}% · ${G[it.dataIndex].metricas.map((m) => `${m.nome} ${brPct(m.peso, 0)}`).join(", ")}` } } } },
    plugins: [{ id: "rotPizza", afterDatasetsDraw(ch) {
      const ctx = ch.ctx, meta = ch.getDatasetMeta(0); ctx.save(); ctx.font = "800 15px Manrope, sans-serif"; ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      meta.data.forEach((arco, i) => { const p = arco.tooltipPosition(); ctx.fillText(`${br(G[i].total * 100, 0)}%`, p.x, p.y); }); ctx.restore(); } }],
  });
}

// ---------- partes do relatório (PDF, PNG e Excel)
// rankings: as tabelas saem com as colunas da tabela do ranking na tela (tabelaDaTela), na mesma ordem
function blocosRanking(k) {
  const L = st.rk.lista, B = [];
  const cab = (R) => `${R.nome} · ${R.M.nome} · ${R.ordem.length} fundos analisados · métricas de ${R.M.periodo.toLowerCase()} até ${fmtData(R.fim)}`;
  if (k === "rkTop") {
    const LARG = { pos: 9, var: 9, "Captação": 14, Investidor: 10, Risco: 9, Fundo: 46, total: 13, CNPJ: 22, _classif: 22, _tipo: 15, _pl: 15, Isento: 9, Resgate: 17 };
    for (const R of L) { const { chaves, ...t } = tabelaDaTela(cab(R), "rk", colunasRkTela(R), topRk(R).map((x) => linhaRkTela(R, x)));
      const larguras = Object.fromEntries(chaves.map((k, i) => [i, LARG[k]]).filter(([, w]) => w));
      B.push({ tipo: "tabela", nome: cab(R), aba: `${R.nome} - top ${TOP_RANK}`, pdfCompacto: larguras,
        corLinha: topRk(R).map((x) => medalha(x.pos)?.fundo || null), ...t }); }
    return { titulo: `Top ${TOP_RANK} por ranking`, nota: `Pontuação de 0 a 100. (*) = histórico menor que o período do ranking. A variação compara com o ranking calculado na data escolhida (${L.map((R) => `${R.nome}: ${fmtData(R.fimAnt)}`).join("; ")}).`, blocos: B };
  }
  if (k === "rkCompleto") {
    for (const R of L) {
      const ks = GRUPOS_RANK.flatMap((g) => Object.keys(R.M.pesos).filter((x) => grupoMetrica(R.M, x) === g));
      const { chaves: _k, ...t } = tabelaDaTela(`${R.nome} - completo`, "rk", colunasRkTela(R), R.ordem.map((x) => linhaRkTela(R, x)));
      B.push({ tipo: "tabela", soExcel: true, nome: `${R.nome} - completo`, xpQ: t.xpQ, nomeCol: t.nomeCol, colunas: [...t.colunas, { nome: "Performance (pontos)", tipo: "num2" }, { nome: "Consistência (pontos)", tipo: "num2" },
          { nome: "Risco (pontos)", tipo: "num2" }, ...ks.flatMap((x) => [{ nome: `${metricaRank(x).nome}: valor`, tipo: metricaRank(x).tipo },
            { nome: `${metricaRank(x).nome}: nota (0 a 1)`, tipo: "num" }, { nome: `${metricaRank(x).nome}: pontos (peso ${Math.abs(R.M.pesos[x])})`, tipo: "num2" }]),
          ...(st.xp ? [{ nome: "Link Hub", tipo: "txt", soExcel: true }] : [])],
        linhas: R.ordem.map((x, i) => [...t.linhas[i], x.grupos.Performance, x.grupos["Consistência"], x.grupos.Risco, ...ks.flatMap((q) => [x.notas[q].valor, x.notas[q].nota, x.notas[q].pontos]),
          ...(st.xp ? [(() => { const h = camposXP(x.id)._hubId; return h ? URL_HUB(h) : ""; })()] : [])]) });
    }
    return { titulo: "Rankings completos com a pontuação de cada métrica", blocos: B };
  }
  if (k === "rkJM") {
    const antes = st.rk.ativo;
    for (let i = 0; i < L.length; i++) {
      const R = L[i]; st.rk.ativo = i; semZoom("gRkJM");
      const todosAntes = st.rkTodos; st.rkTodos = false; renderRkJM(); st.rkTodos = todosAntes;      // o relatório usa sempre o top 10
      const im = imagemGrafico("gRkJM"); if (im) B.push({ tipo: "img", titulo: `${R.nome} · janela de ${R.M.jmMeses} meses contra o ${nomeIndice(R.M.bench)}`, mostrarTitulo: true, ...im });
      const top = topRk(R).filter((x) => x.l.rs);
      const bn = nomeIndice(R.M.bench);
      // a mesma tabela da janela móvel da tela (top 10), com as cores de medalha
      if (top.length) B.push({ tipo: "tabela", aba: `${R.nome} - janela`, corLinha: top.map((x) => medalha(x.pos)?.fundo || null),
        ...tabelaResumoJM(`${R.nome} · janela de ${R.M.jmMeses} meses contra o ${bn}`, top.map((x) => ({ nome: `${x.pos}. ${x.l.cad.NOME}`, cnpj: cnpjFmt(x.id), resumo: x.l.rs })), bn) });
    }
    st.rk.ativo = antes; renderRankings();
    return { titulo: `Janela móvel do top ${TOP_RANK}`, nota: `Diferença ao ano para o benchmark em cada data de aplicação (últimos ${JM_ANOS} anos).`, blocos: B };
  }
  if (k === "rkCorr") {
    for (const R of L) { R.corr ||= dadosCorrRk(R); if (R.corr) B.push({ tipo: "img", titulo: `${R.nome} · ${fmtData(R.corr.ini)} a ${fmtData(R.corr.fim)}`, mostrarTitulo: true, meia: true, ...imagemMatriz(R.corr.itens, R.corr.m) },
      { tipo: "tabela", ...tabelaMatriz(`${R.nome} - correlação`, R.corr.itens, R.corr.m), soExcel: true }); }
    return { titulo: `Matrizes de correlação do top ${TOP_RANK}`, blocos: B };
  }
  if (k === "rkPesos") {
    const vistos = new Set(), antes = st.rk.ativo;
    for (let i = 0; i < L.length; i++) {
      const R = L[i]; if (vistos.has(R.modelo)) continue; vistos.add(R.modelo);
      const usados = L.filter((x) => x.modelo === R.modelo).map((x) => x.nome).join(", ");
      st.rk.ativo = i; renderRkPesos();
      const im = imagemGrafico("gRkPesos");
      B.push({ tipo: "tabela", aba: `Pesos ${R.M.nome}`, pdfCompacto: { 0: 30, 1: 95, 2: 18, 3: 18 }, imagemAoLado: im,
        nome: `${R.M.nome} (usado em: ${usados}) · métricas de ${R.M.periodo.toLowerCase()} · janela de ${R.M.jmMeses} meses contra o ${nomeIndice(R.M.bench)}`,
        colunas: [{ nome: "Categoria", tipo: "txt" }, { nome: "Métrica", tipo: "txt" }, { nome: "Peso", tipo: "pct0" }, { nome: "Soma", tipo: "pct0" }],
        linhas: [...tabelaPesosRk(R.M).map((l) => [l.primeira ? l.g : "", l.nome + (l.dir === "menor é melhor" ? " (menor é melhor)" : ""), l.peso, l.primeira ? l.total : null]), ["Total", "", 1, 1]] });
    }
    st.rk.ativo = antes; renderRankings();
    return { titulo: "Critérios e pesos", nota: "Em cada métrica, o pior fundo do ranking recebe 0 e o melhor recebe o peso inteiro; os demais ficam em proporção.", blocos: B };
  }
  return null;
}

// ---------- tipos de cálculo: criar e editar (métricas, grupos, pesos, período e janela móvel)
const rkMod = { id: null, nome: "", periodo: "36 Meses", jm: 36, bench: "CDI", lin: {} };
function mostrarTelaRk(qual) { for (const [id, k] of [["#rkListaBox", "lista"], ["#rkEditor", "editor"], ["#rkModelosBox", "modelos"], ["#rkModEd", "modEd"]]) $(id).hidden = k !== qual; }
function usosModelo() { const u = {}; for (const [n, x] of Object.entries(lerRankings())) (u[x.modelo] ||= []).push(n); return u; }
function renderModelos() {
  const salvos = modelosSalvos(), usos = usosModelo();
  $("#rkModLista").innerHTML = `<p id="rkmPropAviso" class="nota rk-dest-aviso" hidden></p><div class="rkm-rola"><table class="tb gr-tab rkm-lista"><thead><tr><th class="t">Tipo de cálculo</th><th class="t">Métricas e janela</th><th class="t">Performance · Consistência · Risco</th>
    <th class="t">Origem</th><th title="Ponderar a consistência da janela móvel pela quantidade de janelas de cada fundo (fundos mais novos ganham menos pontos)">Ponderar<br>consistência</th><th><span class="sr-only">Ações</span></th></tr></thead><tbody>${Object.entries(modelos()).map(([id, M]) => {
      const usaJM = Object.keys(M.pesos).some((k) => METRICAS_JM.includes(k)), uso = (usos[id] || []).join(", ");
      const g = gruposPesosRk(M), padrao = !!MODELOS_RANK[id], editado = padrao && !!salvos[id], conta = id.startsWith("cn:"), equipe = M._origem === "equipe";
      // onde está: padrão · só neste navegador · na sua conta (compartilhado ou só você) · de um colega (como nas listas de rankings)
      const origem = padrao ? (editado ? "padrão (editado)" : "padrão") : conta ? seloOrigem(M)
        : id.startsWith("nv:") ? `<span class="nota" title="Cópia guardada no ranking; para editar e compartilhar, use Duplicar">cópia guardada no ranking “${esc(M._doRanking || "")}”${M._autor ? ` · ${esc(M._autor)}` : ""}</span>`
        : seloOrigem({ _origem: "local" });
      const k = esc(id);
      const acoes = equipe ? `<button class="sec mini-btn" data-rkm-copia="${k}" type="button" title="Cria uma cópia sua, que você pode alterar">⧉ Copiar para mim</button>`
        : `<button class="sec mini-btn" data-rkm-ed="${k}" type="button">Editar</button>
          <button class="sec mini-btn" data-rkm-dup="${k}" type="button">Duplicar</button>
          ${editado ? `<button class="sec mini-btn" data-rkm-orig="${k}" type="button" title="Desfaz as edições deste tipo padrão">Voltar ao original</button>` : ""}
          ${TIPOS_NA_CONTA && !padrao && !conta && !id.startsWith("nv:") && st.nuvem ? `<button class="sec mini-btn" data-rkm-up="${k}" type="button" title="Guarda na sua conta: aparece em qualquer computador e os colegas podem usar">${ico("nuvem")}Enviar para a conta</button>` : ""}
          ${conta ? `<button class="sec mini-btn" data-rkm-comp="${k}" type="button">${M._comp ? ico("cadeado") + "Deixar só meu" : ico("pessoas") + "Compartilhar"}</button>` : ""}
          ${padrao ? "" : `<button class="cart-rm" data-rkm-del="${k}" type="button" title="Excluir tipo de cálculo" aria-label="Excluir o tipo de cálculo ${esc(M.nome)}">${ico("lixo")}</button>`}`;
      return `<tr><td class="t" title="${esc(uso ? `Usado em: ${uso}` : "Nenhum ranking usa este tipo")}"><b>${esc(M.nome)}</b></td><td class="t quebra">${esc(M.periodo)} · janela ${M.jmMeses}m vs ${esc(nomeIndice(M.bench))} · ${Object.keys(M.pesos).length} métricas${Math.abs(somaPesos(M.pesos) - 100) > 0.01
          ? `<br><span class="neg rkm-soma-aviso" title="O ranking considera os pesos proporcionalmente, como se somassem 100%">pesos somam ${br(somaPesos(M.pesos), 1).replace(",0", "")}% → proporcional a 100%</span>` : ""}</td>
        <td class="t">${g.map((x) => `<span class="rkm-chip" style="border-color:${CORES_GRUPO[x.g]}">${brPct(x.total, 0)}</span>`).join(" ")}</td>
        <td class="t">${origem}</td><td class="rkm-prop-cel">${usaJM ? `<label class="tog" title="${equipe ? "Só quem criou pode alterar" : M.jmProporcional ? "Ligado" : "Desligado"}: consistência da janela móvel × proporção de janelas do fundo"><input type="checkbox" data-rkm-prop="${esc(id)}"${M.jmProporcional ? " checked" : ""}${equipe ? " disabled" : ""} aria-label="Ponderar a consistência da janela móvel pela quantidade de janelas no tipo ${esc(M.nome)}"></label>`
          : `<span class="nota" title="Este tipo não usa métricas de consistência da janela móvel">–</span>`}</td>
        <td class="gr-acoes">${acoes}</td></tr>`; }).join("")}</tbody></table></div>`;
}
function abrirEditorModelo(id = null, duplicar = false) {
  const M = id ? modeloDe(id) : null;
  Object.assign(rkMod, { id: duplicar ? null : id, nome: M ? (duplicar ? `${M.nome} (cópia)` : M.nome) : "", periodo: M?.periodo || "36 Meses", jm: M?.jmMeses || 36, bench: M?.bench || "CDI", lin: {} });
  $("#rkmJmProp").checked = !!M?.jmProporcional;
  // com login, um tipo novo (ou já da conta) é salvo na conta: escolher se compartilha com a equipe
  $("#rkmCompBox").hidden = !TIPOS_NA_CONTA || !st.nuvem || (rkMod.id && !rkMod.id.startsWith("cn:"));
  $("#rkmComp").checked = rkMod.id?.startsWith("cn:") ? !!M?._comp : true;
  for (const m of METRICAS_RANK) { const p = M?.pesos[m.k]; rkMod.lin[m.k] = { usar: p != null, peso: p != null ? Math.abs(p) : 0, dir: p ? Math.sign(p) : M?.dirs?.[m.k] || m.dir, g: grupoMetrica(M, m.k) }; }
  $("#rkmNome").value = rkMod.nome; $("#rkmPeriodo").value = parseInt(rkMod.periodo, 10) || 36; equivalenteMeses(); $("#rkmJm").value = rkMod.jm;
  $("#rkmBench").innerHTML = st.idx.disponiveis.map((k) => `<option value="${k}"${k === rkMod.bench ? " selected" : ""}>${esc(nomeIndice(k))}</option>`).join("");
  mostrarTelaRk("modEd"); renderEditorModelo(); $("#rkmNome").focus();
}
function renderEditorModelo() {
  const ordemG = (g) => GRUPOS_RANK.indexOf(g);
  const lista = [...METRICAS_RANK].sort((a, b) => (rkMod.lin[b.k].usar - rkMod.lin[a.k].usar) || ordemG(rkMod.lin[a.k].g) - ordemG(rkMod.lin[b.k].g) || a.nome.localeCompare(b.nome, "pt-BR"));
  $("#rkmMetricas").innerHTML = `<table class="tb rkm-tab"><thead><tr><th>Usar</th><th class="t">Métrica</th><th class="t">Grupo</th><th>Peso</th><th class="t">Melhor quando</th></tr></thead><tbody>${lista.map((m) => {
    const l = rkMod.lin[m.k];
    return `<tr data-rkm-k="${esc(m.k)}" class="${l.usar ? "rkm-usada" : "rkm-fora"}"><td><label class="tog"><input type="checkbox" data-rkm="usar" aria-label="Usar ${esc(m.nome)}" ${l.usar ? "checked" : ""}></label></td>
      <td class="t">${esc(m.nome)}${m.k.startsWith("_") ? ` <small class="nota">(calculada para o ranking)</small>` : ""}</td>
      <td class="t"><select data-rkm="g" aria-label="Grupo de ${esc(m.nome)}">${GRUPOS_RANK.map((g) => `<option${g === l.g ? " selected" : ""}>${g}</option>`).join("")}</select></td>
      <td><input data-rkm="peso" type="number" min="0" max="100" step="1" inputmode="numeric" aria-label="Peso de ${esc(m.nome)}" value="${l.peso}"></td>
      <td class="t"><select data-rkm="dir" aria-label="Direção de ${esc(m.nome)}"><option value="1"${l.dir > 0 ? " selected" : ""}>maior é melhor</option><option value="-1"${l.dir < 0 ? " selected" : ""}>menor é melhor</option></select></td></tr>`; }).join("")}</tbody></table>`;
  somaModelo();
}
function somaModelo() {
  const g = Object.fromEntries(GRUPOS_RANK.map((x) => [x, 0]));
  let total = 0, n = 0;
  for (const l of Object.values(rkMod.lin)) if (l.usar) { g[l.g] += Number(l.peso) || 0; total += Number(l.peso) || 0; n++; }
  const ok = Math.abs(total - 100) < 0.01;
  $("#rkmSoma").innerHTML = GRUPOS_RANK.map((x) => `<span class="rkm-chip" style="border-color:${CORES_GRUPO[x]}">${x}: <b>${br(g[x], 0)}%</b></span>`).join("") +
    `<span class="rkm-total ${ok ? "ok" : "neg"}">Total: <b>${br(total, 1).replace(",0", "")}%</b> ${ok ? "✓" : total > 0
      ? `— não é 100%: o ranking vai considerar os pesos proporcionalmente, como se ${br(total, 1).replace(",0", "")}% fossem 100% (cada peso × ${br(100 / total, 3)}). Os valores digitados não mudam.`
      : "— coloque peso em pelo menos uma métrica"} · ${n} métrica${pl(n)}</span>`;
  return { ok, total, n };
}
async function salvarModelo() {
  const nome = $("#rkmNome").value.trim(), { ok, n } = somaModelo();
  const aviso = (t) => avisar("Não foi possível salvar o tipo de cálculo", t);
  if (!nome) { $("#rkmNome").focus(); return; }
  if (!n) return aviso("Ligue pelo menos uma métrica.");
  if (!(somaModelo().total > 0)) return aviso("Coloque peso maior que zero em pelo menos uma métrica.");
  const jm = Math.max(1, Math.min(120, Math.round(Number($("#rkmJm").value) || 12)));
  const pesos = {}, grupos = {};
  const dirs = {};
  for (const [k, l] of Object.entries(rkMod.lin)) if (l.usar) { pesos[k] = (Number(l.peso) || 0) * (l.dir < 0 ? -1 : 1); grupos[k] = l.g; if (!(Number(l.peso) > 0)) dirs[k] = l.dir < 0 ? -1 : 1; }
  const mesesP = Number($("#rkmPeriodo").value);
  if (!Number.isInteger(mesesP) || mesesP < 1 || mesesP > 360) return aviso("O período das métricas precisa ser um número inteiro de meses, de 1 a 360.");
  const def = { nome, periodo: `${mesesP} Meses`, jmMeses: jm, bench: $("#rkmBench").value, pesos, grupos, ...(Object.keys(dirs).length ? { dirs } : {}), ...($("#rkmJmProp").checked ? { jmProporcional: true } : {}) };
  // com login, um tipo novo ou um que já está na conta vai para a conta; os padrão editados e os deste navegador continuam aqui
  const daConta = rkMod.id?.startsWith("cn:");
  if (daConta) await apontarRankingsParaTipo(rkMod.id);                 // antes de mudar o tipo: os rankings que guardaram a cópia igual passam a apontar para ele
  if (st.nuvem && (daConta || (TIPOS_NA_CONTA && !rkMod.id))) {
    const r = await salvarNaNuvem({ id: daConta ? rkMod.id.slice(3) : undefined, tipo: "modelo", nome, compartilhado: $("#rkmComp").checked, conteudo: { modelo: def } });
    if (r.ok) { mostrarTelaRk("modelos"); return renderModelos(); }
    if (!(await salvarAquiEmVezDaConta(r.erro))) return;
  }
  const id = rkMod.id && !daConta ? rkMod.id : `c${Date.now().toString(36)}`, salvos = modelosSalvos();
  salvos[id] = def;
  salvar("modelosRank", salvos);
  mostrarTelaRk("modelos"); renderModelos();
}
document.addEventListener("click", async (e) => {
  const t = e.target;
  if (t.id === "rkTipos") { mostrarTelaRk("modelos"); return renderModelos(); }
  if (t.id === "rkModVoltar") { mostrarTelaRk("lista"); return renderRkLista(); }
  if (t.id === "rkModNovo") return abrirEditorModelo();
  if (t.dataset?.rkmEd) return abrirEditorModelo(t.dataset.rkmEd);
  if (t.dataset?.rkmDup) return abrirEditorModelo(t.dataset.rkmDup, true);
  if (t.id === "rkmCancelar") { mostrarTelaRk("modelos"); return renderModelos(); }
  if (t.id === "rkmSalvar") return salvarModelo();
  if (t.dataset?.rkmOrig) {
    if (!(await confirmar("Voltar ao original?", `Desfazer as edições do tipo <b>${esc(modeloDe(t.dataset.rkmOrig).nome)}</b> e voltar aos pesos padrão?`, "Voltar ao original"))) return;
    const s2 = modelosSalvos(); delete s2[t.dataset.rkmOrig]; salvar("modelosRank", s2); return renderModelos();
  }
  if (t.dataset?.rkmDel) {
    const id = t.dataset.rkmDel, usos = usosModelo()[id] || [], M = modeloDe(id), conta = id.startsWith("cn:");
    if (usos.length) return avisar("Tipo em uso", `Este tipo é usado nos rankings <b>${usos.map(esc).join(", ")}</b>. Troque o tipo de cálculo deles antes de excluir.`);
    if (!(await confirmar("Excluir o tipo de cálculo?", `Excluir <b>${esc(M.nome)}</b>${conta ? " da sua conta (some de todos os computadores" + (M._comp ? " e da equipe; os rankings dos colegas que usam este tipo continuam com uma cópia" : "") + ")" : ""}?`, "Excluir", { perigo: true }))) return;
    if (conta) { const r = await apagarDaNuvem(M._id); if (!r.ok) await avisar("Não foi possível excluir", esc(r.erro)); return renderModelos(); }
    const s2 = modelosSalvos(); delete s2[id]; salvar("modelosRank", s2); return renderModelos();
  }
  // tipo deste navegador -> conta: os rankings deste computador que usam o tipo passam a usar o da conta
  if (t.dataset?.rkmUp) {
    const id = t.dataset.rkmUp, M = modelosSalvos()[id]; if (!M) return;
    const r = await salvarNaNuvem({ tipo: "modelo", nome: M.nome, compartilhado: true, conteudo: { modelo: M } });
    if (!r.ok || !r.item) return avisar("Não foi possível enviar para a conta", esc(r.erro || "Resposta inválida do servidor."));
    const novo = `cn:${r.item.id}`, loc = objSeguro(pref("rankings", {}));
    for (const x of Object.values(loc)) if (x?.modelo === id) x.modelo = novo;
    salvar("rankings", loc);
    const s2 = modelosSalvos(); delete s2[id]; salvar("modelosRank", s2);
    await apontarRankingsParaTipo(novo);                                   // os rankings da conta com a cópia igual passam a usar o tipo da conta
    return renderModelos();
  }
  if (t.dataset?.rkmComp) {
    const M = modeloDe(t.dataset.rkmComp); if (M._origem !== "meu") return;
    const r = await salvarNaNuvem({ id: M._id, tipo: "modelo", nome: M._nome, compartilhado: !M._comp, conteudo: { modelo: { ...semInternos(M), nome: M._nome } } });
    if (!r.ok) await avisar("Não foi possível alterar", esc(r.erro));
    return renderModelos();
  }
  // tipo de um colega: cópia minha (na conta, só minha; sem login, neste navegador)
  if (t.dataset?.rkmCopia) {
    const M = modeloDe(t.dataset.rkmCopia); if (M._origem !== "equipe") return;
    const nome = nomeDaCopia(M, modelosConta()), def = { ...semInternos(M), nome };
    if (st.nuvem) { const r = await salvarNaNuvem({ tipo: "modelo", nome, compartilhado: false, conteudo: { modelo: def } }); if (!r.ok) await avisar("Não foi possível copiar", esc(r.erro)); }
    else { const s2 = modelosSalvos(); s2[`c${Date.now().toString(36)}`] = def; salvar("modelosRank", s2); }
    return renderModelos();
  }
});
const lerLinhaModelo = (el) => { const tr = el.closest("tr[data-rkm-k]"); return tr ? [tr, rkMod.lin[tr.dataset.rkmK]] : [null, null]; };
document.addEventListener("input", (e) => {
  const t = e.target; if (!t.dataset?.rkm) return;
  const [tr, l] = lerLinhaModelo(t); if (!l) return;
  if (t.dataset.rkm === "peso") { l.peso = Math.max(0, Number(t.value) || 0); if (l.peso > 0 && !l.usar) { l.usar = true; $("[data-rkm=usar]", tr).checked = true; tr.className = "rkm-usada"; } }
  somaModelo();
});
document.addEventListener("change", (e) => {
  const t = e.target; if (!t.dataset?.rkm) return;
  const [tr, l] = lerLinhaModelo(t); if (!l) return;
  if (t.dataset.rkm === "usar") { l.usar = t.checked; tr.className = l.usar ? "rkm-usada" : "rkm-fora"; }
  else if (t.dataset.rkm === "g") l.g = t.value;
  else if (t.dataset.rkm === "dir") l.dir = Number(t.value);
  somaModelo();
});

// ---------- exportar e importar rankings (arquivo)
function exportarRankings() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ tipo: "rankings-de-fundos", versao: 2, rankings: lerRankings(), modelos: modelosSalvos() }, null, 1)], { type: "application/json" }));
  a.download = `rankings_de_fundos_${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function importarRankings(arquivo) {
  let dados; try { dados = JSON.parse(await arquivo.text()); } catch { await avisar("Arquivo inválido", "Não foi possível ler o arquivo. Use um .json gerado por Exportar rankings."); return; }
  // tipos de cálculo do arquivo: entram com o mesmo id; se já existir um diferente com esse id, entram com id novo
  const salvos = modelosSalvos(), troca = {};
  for (const [id, M0] of Object.entries(objSeguro(dados?.modelos))) {
    const M = modeloSeguro(M0); if (!M || !idSeguro(id)) continue;
    if (!salvos[id] || JSON.stringify(salvos[id]) === JSON.stringify(M)) salvos[id] = M;
    else { const novo = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`; salvos[novo] = M; troca[id] = novo; }
  }
  salvar("modelosRank", salvos);
  for (const x of Object.values(dados?.rankings || {})) if (x && troca[x.modelo]) x.modelo = troca[x.modelo];
  const novos = Object.entries(dados?.rankings || {}).filter(([n, x]) => n && Array.isArray(x?.cnpjs) && modelos()[x.modelo]), g = lerRankings();
  const rep = novos.filter(([n]) => g[n]).map(([n]) => n);
  let sob = true;
  if (rep.length) { const r = await perguntar("Rankings com o mesmo nome", `Já existem: <b>${rep.map(esc).join(", ")}</b>.`,
    [{ rot: "Cancelar", v: null }, { rot: "Manter os meus", v: false }, { rot: "Substituir pelos do arquivo", v: true, classe: "prim" }]); if (r == null) return; sob = r; }
  for (const [n, x] of novos) if (!g[n] || sob) g[n] = { ...rankingSeguro(x), comparar: idSeguro(x.comparar) || "1m", atualizado: instanteSeguro(x.atualizado) || new Date().toISOString() };
  gravarRankings(g); renderRkLista();
}

// ---------- eventos
document.addEventListener("click", async (e) => {
  const t = e.target;
  if (t.id === "abrirRank" || t.closest?.("[data-abrir-rank]")) return abrirRank();
  if (t.id === "rkPainelFechar") return painelRkAberto() ? fecharRank() : abrirRank();
  if (t.id === "rkNovo") return abrirEditorRk();
  if (t.dataset?.rkEd) return abrirEditorRk(t.dataset.rkEd);
  if (t.dataset?.rkDel) return excluirSalvo("ranking", t.dataset.rkDel);
  if (t.dataset?.rkUp) return salvoParaConta("ranking", t.dataset.rkUp);     // ranking deste computador -> conta (e sai do computador)
  if (t.dataset?.rkComp) return alternarCompartilhado("ranking", t.dataset.rkComp);
  if (t.dataset?.rkFixo) return alternarFixoRk(t.dataset.rkFixo);
  if (t.dataset?.rkCopia) return copiarSalvo("ranking", t.dataset.rkCopia); // ranking de um colega -> cópia minha (com o tipo de cálculo dele)
  const lr = t.closest?.("#rkLista tr[data-rk]");
  if (lr && !t.closest("button, input, label")) { const n = lr.dataset.rk; rkSel.has(n) ? rkSel.delete(n) : rkSel.add(n); return renderRkLista(); }
  if (t.id === "rkMarcarTodos" || t.id === "rkDesmarcar") { for (const n of Object.keys(lerRankings())) t.id === "rkMarcarTodos" ? rkSel.add(n) : rkSel.delete(n); return renderRkLista(); }
  if (t.id === "rkCalcular") return calcularRankings();
  if (t.id === "rkExportar") return exportarRankings();
  // editor
  if (t.id === "rkEdLista") return abrirSeletor(rkEd.cnpjs, (lista) => { rkEd.cnpjs = lista; renderEditorRk(); }, "Fundos do ranking");
  if (t.id === "rkEdColar") return abrirColar(rkEd.cnpjs, (lista, substituir) => juntarNoEditor(lista, substituir));
  if (t.id === "rkEdSel") return juntarNoEditor([...st.sel]);
  if (t.id === "rkEdLimpar") { rkEd.cnpjs = []; return renderEditorRk(); }
  if (t.dataset?.rkEdrm) { rkEd.cnpjs = rkEd.cnpjs.filter((c) => c !== t.dataset.rkEdrm); return renderEditorRk(); }
  if (t.id === "rkEdCancelar") { rkEd.aberto = false; $("#rkEditor").hidden = true; $("#rkListaBox").hidden = false; return renderRkLista(); }
  if (t.id === "rkEdSalvar") return salvarEditorRk();
  // resultados
  if (t.closest?.(".rk-alterna")) { st.rkTodos = !st.rkTodos; semZoom("gRkJM"); return renderRkTudo(); }
  const pill = t.closest?.("[data-rk-pill]");
  if (pill) { st.rk.ativo = Number(pill.dataset.rkPill); semZoom("gRkJM"); return renderRankings(); }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset?.rkSel) { t.checked ? rkSel.add(t.dataset.rkSel) : rkSel.delete(t.dataset.rkSel); return renderRkLista(); }
  if (t.id === "rkModelo") { rkEd.modelo = t.value; return renderEditorRk(); }
  if (t.matches?.(".rk-comp-sel")) { st.rkComp = t.value; st.rkCompAuto = null; renderCompRk(); return recalcularRankings(); }
  if (t.id === "rkEdGrupo" && t.value) { const x = lerGrupos()[t.value]; t.value = ""; if (x) juntarNoEditor(x.cnpjs); return; }
  if (t.id === "rkImportar" && t.files[0]) { importarRankings(t.files[0]); t.value = ""; return; }
  if (t.matches?.("[data-rk-todos]")) { st.rkTodos = t.checked; semZoom("gRkJM"); return renderRkTudo(); }
});
resumoLateralRk();

// ---------- data de comparação (vale para todos os rankings; pode virar padrão)
st.rkComp = COMPARACOES[pref("rkCompPadrao", "1m")] ? pref("rkCompPadrao", "1m") : "1m";
function renderCompRk() {
  const padrao = pref("rkCompPadrao", "1m");
  for (const sel of $$(".rk-comp-sel")) sel.innerHTML = Object.entries(COMPARACOES).map(([k, r]) =>
    `<option value="${k}"${k === st.rkComp ? " selected" : ""}>${esc(r)}${k === padrao ? " (padrão)" : ""}</option>`).join("");
  for (const b of $$(".rk-comp-padrao")) { b.disabled = st.rkComp === padrao; b.textContent = st.rkComp === padrao ? "★ É o padrão" : "★ Tornar padrão"; }
  for (const el of $$(".rk-comp-info")) el.textContent = `Vale para todos os rankings. Padrão: ${COMPARACOES[padrao].toLowerCase()}.`;
}
// troca a data de comparação: refaz os rankings já calculados com as cotas já baixadas (não baixa nada)
async function recalcularRankings() {
  if (!st.rk?.lista.length) return;
  if (st.rk.lista.some((R) => R._pre)) {                                   // pré-calculado só vale para 1 mês antes
    if (st.rkComp === "1m" && !st.rkAoVivo) { const id = ++rkCalcId, P = await preRk(st.rk.lista.map((R) => R.def)); if (id !== rkCalcId) return; if (P) { st.rk.lista = st.rk.lista.map((R) => (R._pre ? montarRankingPre(R.nome, R.def, P) : R)); renderRankings(); return; } }
    return rankingsAoVivo();
  }
  const sec = $("#secRank"); sec.classList.add("rk-recalc"); await pausa();
  try { st.rk.lista = st.rk.lista.map((R) => ({ ...montarRanking(R.nome, R.def, st.rk.fundos), _xp: R._xp, _env: R._env })); renderRankings(); }
  finally { sec.classList.remove("rk-recalc"); }
}
document.addEventListener("click", (e) => {
  if (e.target.closest?.(".rk-comp-padrao")) { salvar("rkCompPadrao", st.rkComp); renderCompRk(); }
});
renderCompRk();


// fundo destacado fora da lista visível do ranking (top 10): avisa a posição
function avisoDestaqueRk() {
  const R = rkAtivo(), el = $("#rkDestAviso"); if (!R) return;
  const box = el || ($("#rkInfo").insertAdjacentHTML("afterend", `<p id="rkDestAviso" class="nota rk-dest-aviso" hidden></p>`), $("#rkDestAviso"));
  if (!st.destaque || st.rkTodos) { box.hidden = true; return; }
  const visiveis = new Set(fundosVisiveis(R).map((x) => x.id));
  const achados = R.ordem.filter((x) => { const q = st.xp ? camposXP(x.id) : {}; return casa(st.destaque, nomeRk(R, x.id), cnpjFmt(x.id), st.porCnpj.get(x.id)?.NOME || "", q["XP Nome"] || ""); });
  const fora = achados.filter((x) => !visiveis.has(x.id));
  box.hidden = !fora.length;
  if (fora.length) box.innerHTML = `🔎 ${fora.slice(0, 3).map((x) => `<b>${esc(nomeRk(R, x.id))}</b> está em ${x.pos}º lugar`).join("; ")}${fora.length > 3 ? ` e mais ${fora.length - 3}` : ""} — fora do top ${TOP_RANK}: use o botão de ver todos os fundos para vê-lo nas tabelas e gráficos.`;
}

// interruptor "Ponderar consistência" direto na tabela de tipos de cálculo
document.addEventListener("change", async (e) => {
  const id = e.target.dataset?.rkmProp; if (!id) return;
  const M = modeloDe(id), liga = e.target.checked;
  if (id.startsWith("cn:")) {                                            // tipo da conta: grava na conta (só o dono chega aqui)
    await apontarRankingsParaTipo(id);                                   // os rankings com a cópia igual acompanham a mudança
    const def = { ...semInternos(M), nome: M._nome }; if (liga) def.jmProporcional = true; else delete def.jmProporcional;
    const r = await salvarNaNuvem({ id: M._id, tipo: "modelo", nome: M._nome, compartilhado: M._comp, conteudo: { modelo: def } });
    if (!r.ok) { e.target.checked = !liga; return avisar("Não foi possível alterar", esc(r.erro)); }
  } else {
    const salvos = modelosSalvos(), base = salvos[id] || semInternos({ ...M });
    if (liga) base.jmProporcional = true; else delete base.jmProporcional;
    salvos[id] = base; salvar("modelosRank", salvos);
  }
  const nome = modeloDe(id).nome; renderModelos();
  const av = $("#rkmPropAviso"); av.hidden = false;
  av.innerHTML = `"${esc(nome)}": ponderação da consistência ${e.target.checked ? "<b>ligada</b>" : "<b>desligada</b>"}.` + (st.rk?.lista.some((R) => R.M.nome === nome) ? " Recalcule os rankings para aplicar." : "");
  $(`[data-rkm-prop="${CSS.escape(id)}"]`)?.focus();
});
// ---------- slider de datas (dois cursores)
function configurarSlider(dIni, dFim, [zi, zf]) {
  const a = $("#zIni"), b = $("#zFim");
  for (const el of [a, b]) { el.min = dIni; el.max = dFim; }
  a.value = zi; b.value = zf;
  $("#zTxt").textContent = `${fmtData(zi)} – ${fmtData(zf)}`;
  const tot = dFim - dIni || 1;
  $("#zFaixa").style.left = `${(zi - dIni) / tot * 100}%`;
  $("#zFaixa").style.right = `${(dFim - zf) / tot * 100}%`;
}
let tSlider;
function aoMoverSlider(ev) {
  let zi = Number($("#zIni").value), zf = Number($("#zFim").value);
  if (zi > zf) { if (ev.target.id === "zIni") zi = zf; else zf = zi; }
  st.zoom[st.perAtivo] = [zi, zf];
  configurarSlider(Number($("#zIni").min), Number($("#zIni").max), [zi, zf]);
  semZoom("gAcum", "gDd");
  clearTimeout(tSlider); tSlider = setTimeout(() => { renderAcum(); renderDd(); }, 120);
}

function atualizarEspaco() {
  const mb = D.espacoUsado() / 1024 / 1024;
  $("#espaco").textContent = D.guardarAtivo() ? `usando ${br(mb, 1)} MB neste computador` : "desligado";
}

// ---------- seções minimizadas (guardadas neste navegador)
function aplicarMinimizados() {
  $$("[data-sec]").forEach((s) => {
    const min = st.minimizados.has(s.dataset.sec);
    s.classList.toggle("min", min);
    const b = $(".btn-min", s);
    if (b) { b.textContent = min ? "+" : "−"; b.title = min ? "Mostrar esta seção" : "Minimizar esta seção"; b.setAttribute("aria-label", b.title); b.setAttribute("aria-expanded", String(!min)); }
  });
}
// ---------- barra de período: acompanha a rolagem ou fica só no topo
function desenharTravar() {
  for (const el of $$(".barra")) el.classList.toggle("solta", st.travar);        // vale para a barra da análise e para a da carteira
  const b = $("#btnTravar");
  b.textContent = "Barra fixa";                                    // interruptor: ligado = a barra acompanha a rolagem
  b.setAttribute("aria-pressed", String(!st.travar));
  b.title = st.travar ? "Desligada: a barra fica só no topo da página. Clique para ela acompanhar a rolagem." : "Ligada: a barra acompanha a rolagem. Clique para deixá-la só no topo.";
}

// ============================== composição da carteira dos fundos (CDA da CVM) ==============================
// Totais por tipo de aplicação em todos os meses (resumo) e os ativos do mês escolhido (baixados só ao escolher o mês).
// Nos meses em sigilo a CVM só publica o total de cada tipo de aplicação: os ativos aparecem quando o sigilo acaba.
const MESES_NOME = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const rotMes = (m) => `${MESES_NOME[(m % 100) - 1]}/${Math.floor(m / 100)}`;
const brR = (v) => { if (typeof v !== "number" || !Number.isFinite(v)) return ""; const a = Math.abs(v);
  return a >= 1e9 ? `R$ ${br(v / 1e9, 2)} bi` : a >= 1e6 ? `R$ ${br(v / 1e6, 2)} mi` : a >= 1e3 ? `R$ ${br(v / 1e3, 1)} mil` : `R$ ${br(v, 2)}`; };
const APLIC_ORDEM = ["Debêntures", "Depósitos a prazo e outros títulos de IF", "Operações Compromissadas", "Cotas de Fundos", "Títulos de Crédito Privado",
  "Títulos ligados ao agronegócio", "Títulos Públicos", "Investimento no Exterior", "Ações", "Disponibilidades", "Valores a receber", "Valores a pagar"];
function corAplic(a) {                                     // mesma cor para o mesmo tipo de aplicação em qualquer fundo
  let i = APLIC_ORDEM.indexOf(a);
  if (i < 0) { i = 0; for (const ch of a) i = (i * 31 + ch.charCodeAt(0)) >>> 0; }
  return PALETA[i % PALETA.length];
}
const pctComp = (v) => brPct(Math.abs(v) < 5e-5 ? 0 : v);           // sem "-0,00%"
const diaComp = (v) => (v instanceof Date ? diaDe(v) : v ? diaDe(new Date(v)) : null);
const dataComp = (v) => { const d = diaComp(v); return d == null ? "" : fmtData(d); };
// página própria: qualquer fundo da base, pela busca ou pelos atalhos (vistos por último e selecionados na análise)
const cnpjOk = (c) => typeof c === "string" && /^[0-9A-Z]{14}$/.test(c);
const recentesComp = (Array.isArray(pref("compRecentes", [])) ? pref("compRecentes", []) : []).filter(cnpjOk).slice(0, 8);
const fundoUrl = new URLSearchParams(location.search).get("fundo");
st.comp = { c: cnpjOk(fundoUrl) ? fundoUrl : recentesComp[0] || null, recentes: recentesComp, mes: null, abertos: new Set(), resumo: null, resumoDe: null, det: null, detDe: null, erro: "", emis: new Map(), emisCnpj: new Map(), emisPref: new Map() };
let compId = 0, tCompBusca;
st.nomesCota = new Map();                                                    // CNPJ da cota -> nome, como veio no informe
const CART_PREF = "CART:", CART_SEM = "Sem composição na CVM", CART_IDX = "Índices de referência";
const ehCart = (c) => typeof c === "string" && c.startsWith(CART_PREF);
// carteira mostrada: a montada ou, comparando carteiras salvas, a escolhida no seletor da seção
function cartDaComp() {
  const L = st.cartComp;
  if (!L?.length) return { cart: st.cart, nome: st.cart.nome || "Carteira montada", i: null };
  const i = Math.min(Math.max(0, st.comp.cartSel || 0), L.length - 1);
  return { cart: L[i].cart, nome: L[i].nome, i };
}
const nomeComp = (c) => (ehCart(c) ? cartDaComp().nome : st.xp && st.porCnpj.has(c) ? nomeXPde(c) : st.porCnpj.get(c)?.NOME || st.nomesCota.get(c) || cnpjFmt(c));
// carteira montada: chave com valor, ativos e pesos (muda quando a carteira muda); null sem fundo com peso
function chaveCartComp() {
  const { cart, i } = cartDaComp(), its = (cart.itens || []).filter((it) => (Number(it.peso) || 0) > 0);
  if (!its.some((it) => it.tipo === "f")) return null;
  return CART_PREF + (i ?? "m") + ":" + Math.round(cart.valor || 0) + ":" + its.map((it) => `${it.tipo}${it.v}=${Number(it.peso)}`).join(",");
}
const lerComp = (c, parte) => (ehCart(c) ? compCarteira(parte) : D.lerComposicao(c, parte));
// composição consolidada: cada fundo entra com o peso que tem na carteira (sobre o valor aplicado), pela fração de cada aplicação
// na soma das posições do fundo no mês; o mesmo ativo em vários fundos vira uma linha só ("Via fundo" lista os fundos).
// Índices da carteira e fundos sem informe no mês entram como grupos próprios. Cotas de outros fundos não são abertas.
async function compCarteira(parte) {
  const { cart } = cartDaComp(), its = (cart.itens || []).filter((it) => (Number(it.peso) || 0) > 0), soma = its.reduce((s, it) => s + Number(it.peso), 0);
  const V = cart.valor || 10000, c = chaveCartComp();
  if (!soma || !c) return [];
  const ws = its.map((it) => ({ it, w: Number(it.peso) / soma, nome: it.tipo === "f" ? nomeComp(it.v) : nomeItem(it) }));     // nome inteiro (o "…" fica na coluna)
  const resumos = await Promise.all(ws.map(({ it }) => (it.tipo === "f" ? D.lerComposicao(it.v, "resumo") : null)));
  const totais = resumos.map((r) => { const t = new Map(); for (const l of r || []) t.set(l.MES, (t.get(l.MES) || 0) + l.VALOR); return t; });
  if (parte === "resumo") {
    const meses = new Set(), acc = new Map();
    resumos.forEach((r) => r?.forEach((l) => meses.add(l.MES)));
    const somar = (m, aplic, v, sig, n, confid) => {
      const k = `${m}|${aplic}`; let r = acc.get(k);
      if (!r) acc.set(k, (r = { CNPJ: c, MES: m, APLIC: aplic, VALOR: 0, VALOR_SIG: null, N: 0, CONFID: null, PL: V }));
      r.VALOR += v; r.N += n || 0;
      if (sig != null) r.VALOR_SIG = (r.VALOR_SIG || 0) + sig;
      if (confid != null && (r.CONFID == null || diaComp(confid) > diaComp(r.CONFID))) r.CONFID = confid;
    };
    for (const m of meses) ws.forEach(({ it, w }, i) => {
      if (it.tipo !== "f") return somar(m, CART_IDX, V * w, null, 1);
      const tot = totais[i].get(m);
      if (!tot) return somar(m, CART_SEM, V * w, null, 1);
      for (const l of resumos[i]) if (l.MES === m) somar(m, l.APLIC, (V * w * l.VALOR) / tot, l.VALOR_SIG != null ? (V * w * l.VALOR_SIG) / tot : null, l.N, l.CONFID);
    });
    return [...acc.values()];
  }
  const m = Number(parte);
  const dets = await Promise.all(ws.map(({ it }, i) => (it.tipo === "f" && totais[i].get(m) && resumos[i].some((l) => l.MES === m && l.N > 0) ? D.lerComposicao(it.v, parte) : null)));
  const acc = new Map(), out = [];
  ws.forEach(({ it, w, nome }, i) => {
    if (it.tipo !== "f") return out.push({ CNPJ: c, APLIC: CART_IDX, ATIVO: "Índice", DESCR: `Índice ${nome}`, VALOR: V * w, FUNDOS: "" });
    const tot = totais[i].get(m);
    if (!tot) return out.push({ CNPJ: c, APLIC: CART_SEM, ATIVO: "Fundo", DESCR: nome, VALOR: V * w, FUNDOS: nome });
    for (const a of dets[i] || []) {
      const venc = a.VENC instanceof Date ? a.VENC.getTime() : a.VENC ?? "";
      const k = a.COD ? `${a.APLIC}|${a.COD}` : `${a.APLIC}|${a.DESCR ?? ""}|${a.EMISSOR ?? ""}|${a.DOC_EMISSOR ?? ""}|${venc}|${a.TAXA ?? ""}`;
      let r = acc.get(k);
      if (!r) { r = { ...a, CNPJ: c, VALOR: 0, QTD: null, FUNDOS: new Set() }; acc.set(k, r); out.push(r); }
      r.VALOR += (V * w * a.VALOR) / tot; r.FUNDOS.add(nome);
    }
  });
  for (const r of out) if (r.FUNDOS instanceof Set) r.FUNDOS = [...r.FUNDOS].join(", ");
  return out;
}
function escolherFundoComp(c, desenhar = true) {
  if (!cnpjOk(c)) return;
  if (st.comp.ctx !== "pagina") st.comp.pag = { c, mes: null };
  else if (c !== st.comp.c) { st.comp.c = c; st.comp.mes = null; }
  st.comp.recentes = [c, ...st.comp.recentes.filter((x) => x !== c)].slice(0, 8); salvar("compRecentes", st.comp.recentes);
  $("#compBuscaIn").value = ""; $("#compBuscaRes").hidden = true;
  if (desenhar) { sincronizarUrl(); renderPaginaComp(); }
}
function renderAtalhosComp() {
  const chip = (c) => `<button type="button" class="comp-atalho" data-comp-ir="${c}" aria-pressed="${c === st.comp.c}" title="${esc(nomeComp(c))} · ${cnpjFmt(c)}">${esc(curto(nomeComp(c), 34))}</button>`;
  const grupo = (rot, cs, resto = 0) => cs.length ? `<div class="comp-atalhos-g"><span class="nota">${rot}</span>${cs.map(chip).join("")}${resto ? `<span class="nota">+${resto}</span>` : ""}</div>` : "";
  const sel = st.sel.filter((c) => c !== st.comp.c);
  $("#compAtalhos").innerHTML = grupo("Vistos por último", st.comp.recentes.filter((c) => c !== st.comp.c && !st.sel.includes(c))) +
    grupo("Selecionados na análise", sel.slice(0, 12), Math.max(0, sel.length - 12));
}
function renderBuscaComp() {
  const box = $("#compBuscaRes"), txt = $("#compBuscaIn").value, achados = buscar(txt, 12);
  box.hidden = semAcento(txt).trim().length < 3;
  box.innerHTML = achados.length ? achados.map((f) => `<button type="button" class="xp-busca-op" role="option" data-comp-ir="${f.CNPJ}"><span>${esc(nomeComp(f.CNPJ))}</span>` +
    `<small>${cnpjFmt(f.CNPJ)}${f.GESTOR ? " · " + esc(f.GESTOR) : ""}</small></button>`).join("") : `<p class="nota">Nenhum fundo com esse nome ou CNPJ.</p>`;
}
async function renderPaginaComp() {
  renderAtalhosComp(); $("#compCartRot").hidden = true;
  const c = st.comp.c, limpar = (html) => {
    $("#compMesRot").hidden = true; $("#compTodas").hidden = true; $("#compEvol").hidden = true; $("#compNota").innerHTML = ""; $("#compBarra").innerHTML = ""; $("#compTab").innerHTML = html; };
  if (!c) {
    $("#compTit").textContent = "Composição da carteira"; $("#compSub").innerHTML = "";
    return limpar(`<p class="nota comp-vazio">Busque um fundo pelo nome, gestor ou CNPJ para ver em que ele investe: os ativos de cada tipo de aplicação, mês a mês, como informado à CVM.</p>`);
  }
  const cad = st.porCnpj.get(c), nome = nomeComp(c);
  const L = ehCart(c) ? st.cartComp : null;                                  // comparando carteiras: escolhe qual mostrar
  $("#compCartRot").hidden = !L?.length;
  if (ehCart(c)) {
    const { cart, nome: nc, i } = cartDaComp();
    if (L?.length) $("#compCartSel").innerHTML = L.map((x, k) => `<option value="${k}"${k === i ? " selected" : ""}>${esc(x.nome)}</option>`).join("");
    $("#compTit").innerHTML = (i != null ? `<span class="sw" style="background:${corComp(i)}"></span>` : "") + "Composição consolidada da carteira";
    $("#compSub").innerHTML = `${esc(nc)} · o que há dentro dos fundos, com os pesos da carteira, para ${esc(brR(cart.valor || 10000))} aplicados`;
  } else if (st.comp.painel) { $("#compTit").textContent = "Composição da carteira"; $("#compSub").innerHTML = "Informes mensais da CVM: tipos de aplicação, ativos e evolução mês a mês"; }
  else $("#compTit").innerHTML = cad ? `<span class="lk-fundo" data-pf="${c}" role="button" tabindex="0" title="Abrir o painel do fundo">${esc(nome)}</span>` : esc(nome);
  if (!st.comp.painel && !ehCart(c)) $("#compSub").innerHTML = [`CNPJ ${cnpjFmt(c)}${botaoCopiar(cnpjFmt(c), "o CNPJ")}`, cad?.GESTOR ? `Gestor: ${esc(cad.GESTOR)}` : "",
    cad?.NOME && cad.NOME !== nome ? `CVM: ${esc(cad.NOME)}` : ""].filter(Boolean).join(" · ");
  $("#compMesRot").hidden = false;
  const meta = await D.metaComposicao();
  if (st.comp.c !== c) return;
  if (!meta) return limpar(`<p class="aviso-calc">A composição das carteiras não está disponível agora. Tente de novo mais tarde.</p>`);
  carregarComp();
}
// ---------- a mesma seção da composição em três lugares (o bloco muda de lugar, como os resultados da análise na página XP):
// página Composição ("pagina": o fundo buscado), página Carteira ("cart": a carteira montada, consolidada pelos pesos) e a
// ficha do fundo (por cima de qualquer página). Cada lugar guarda o seu fundo e mês; a ficha devolve o lugar de antes ao fechar.
st.comp.ctx = "pagina"; st.comp.pag = null; st.comp.cartMes = null;
const lugarComp = (ctx) => (ctx === "cart" ? $("#cartCompSlot") : $("#pgComp"));
function sairDoLugarComp() {
  if (st.comp.ctx === "pagina") st.comp.pag = { c: st.comp.c, mes: st.comp.mes };
  else if (st.comp.ctx === "cart") st.comp.cartMes = st.comp.mes;
}
function compNaPagina() {
  if (st.comp.painel) return;                                                // ficha aberta: o lugar volta quando ela fechar
  if (st.comp.ctx !== "pagina") { sairDoLugarComp(); st.comp.ctx = "pagina"; st.comp.c = st.comp.pag?.c ?? null; st.comp.mes = st.comp.pag?.mes ?? null; }
  const sec = $("#secComp"); sec.hidden = false; $("#pgComp").append(sec);
  renderPaginaComp();
}
function compNaCarteira() {
  if (st.comp.painel || st.pagina !== "carteira" || !st.idx) return;
  const sec = $("#secComp"), chave = chaveCartComp();
  if (st.comp.ctx !== "cart") { sairDoLugarComp(); st.comp.ctx = "cart"; st.comp.mes = st.comp.cartMes; }
  if (sec.parentElement !== $("#cartCompSlot")) $("#cartCompSlot").append(sec);
  sec.hidden = !chave;                                                       // sem fundos com peso: nada a mostrar
  if (!chave) return;
  if (st.comp.c === chave && st.comp.resumoDe === chave) return;            // mesma carteira: já está desenhada
  st.comp.c = chave;
  renderPaginaComp();
}
function guardarComp() { const sec = $("#secComp"); if (sec && sec.closest("#pfConteudo")) lugarComp(st.comp.painel?.ctx || st.comp.ctx).append(sec); }
function compNaFicha(c) {
  const slot = $("#pfCompSlot"); if (!slot) return;
  if (!st.comp.painel) st.comp.painel = { ctx: st.comp.ctx, c: st.comp.c, mes: st.comp.mes };
  const sec = $("#secComp"); slot.append(sec); sec.hidden = false;
  st.comp.c = c;                                    // o mês continua (ex.: do feeder para o master no mesmo mês), se o fundo tiver

  renderPaginaComp();
}
function compDeVolta() {
  if (!st.comp.painel) return;
  guardarComp();
  const { ctx, c, mes } = st.comp.painel; st.comp.painel = null;
  Object.assign(st.comp, { ctx, c, mes });
  if (st.pagina === "carteira") { st.comp.c = null; compNaCarteira(); }      // refaz a carteira (pode ter mudado)
  else if (st.pagina === "comp") compNaPagina();
}
$("#dlgFundo").addEventListener("close", () => { if (!$("#dlgFundo").open) compDeVolta(); });     // fechou e abriu de novo (troca de fundo): fica
document.addEventListener("input", (e) => { if (e.target.id === "compBuscaIn") { clearTimeout(tCompBusca); tCompBusca = setTimeout(renderBuscaComp, 120); } });
document.addEventListener("keydown", (e) => {
  if (e.target.id === "compBuscaIn") {
    if (e.key === "Escape") $("#compBuscaRes").hidden = true;
    else if (e.key === "Enter") { e.preventDefault(); renderBuscaComp(); $("#compBuscaRes [data-comp-ir]")?.click(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); $("#compBuscaRes [data-comp-ir]")?.focus(); }
    return;
  }
  const op = e.target.closest?.("#compBuscaRes [data-comp-ir]"); if (!op) return;          // setas entre os resultados
  const irmao = e.key === "ArrowDown" ? op.nextElementSibling : e.key === "ArrowUp" ? op.previousElementSibling || $("#compBuscaIn") : null;
  if (irmao) { e.preventDefault(); irmao.focus(); } else if (e.key === "Escape") { $("#compBuscaRes").hidden = true; $("#compBuscaIn").focus(); }
});
document.addEventListener("click", (e) => {
  if (!e.target.closest?.("#pgComp .xp-busca-campo") && $("#compBuscaRes")) $("#compBuscaRes").hidden = true;
  const ir = e.target.closest?.("[data-comp-ir]"); if (ir) return escolherFundoComp(ir.dataset.compIr);
});
async function carregarComp() {
  const id = ++compId, c = st.comp.c;
  const carregando = (txt) => { $("#compBarra").innerHTML = ""; $("#compTab").innerHTML = `<div class="comp-aguarde" role="status"><span class="spin"></span>${txt}</div>`; };
  st.comp.erro = "";
  if (st.comp.resumoDe !== c) {
    carregando("Carregando a composição da carteira…"); $("#compNota").textContent = ""; $("#compEvol").hidden = true; $("#compMes").innerHTML = "";
    try { const r = await lerComp(c, "resumo"); if (id !== compId) return; st.comp.resumo = r || []; st.comp.resumoDe = c; }
    catch (e) { if (id !== compId) return; st.comp.erro = `Não foi possível carregar a composição (${e.message}). Tente de novo mais tarde.`; return renderCompTabela(); }
  }
  const R = st.comp.resumo, meses = [...new Set(R.map((l) => l.MES))].sort((a, b) => b - a);
  if (!meses.includes(st.comp.mes)) st.comp.mes = meses[0] ?? null;
  $("#compMes").innerHTML = meses.map((m) => {
    const ls = R.filter((l) => l.MES === m), sig = ls.filter((l) => l.VALOR_SIG != null), so = sig.length && ls.every((l) => !l.N);
    return `<option value="${m}"${m === st.comp.mes ? " selected" : ""}>${rotMes(m)}${so ? " · só totais (sigilo)" : sig.length ? " · parte em sigilo" : ""}</option>`;
  }).join("");
  $("#compMes").disabled = meses.length < 2;
  const temDet = R.some((l) => l.MES === st.comp.mes && l.N > 0), chave = `${c}|${st.comp.mes}`;
  if (temDet && st.comp.detDe !== chave) {
    carregando(`Carregando os ativos de ${rotMes(st.comp.mes).toLowerCase()}…`);
    try {
      const [d, emis] = await Promise.all([lerComp(c, String(st.comp.mes)), D.emissoresComposicao()]); if (id !== compId) return;
      st.comp.det = d || []; st.comp.detDe = chave; usarEmissores(emis);
    }
    catch (e) { if (id !== compId) return; st.comp.erro = `Não foi possível carregar os ativos (${e.message}).`; }
  }
  if (id === compId) { renderCompTabela(); renderEvolComp(); }
}
// emissor das debêntures pelo código (tabela do SND publicada com a composição). Código fora da tabela (série nova ou
// repactuada): usa as 4 letras do emissor no código (LIGHB4 → LIGH), se todas as debêntures com essas letras forem da mesma empresa
// No crédito privado o CDA traz o CNPJ do emissor com o nome cortado em 15 letras: o CNPJ busca o nome inteiro.
function usarEmissores(t) {
  if (!t?.porCod.size || t === st.comp.emisDe) return;
  const pref = new Map();
  for (const [cod, emp] of t.porCod) { const p = cod.slice(0, 4); pref.set(p, pref.has(p) && pref.get(p) !== emp ? null : emp); }
  Object.assign(st.comp, { emis: t.porCod, emisCnpj: t.porCnpj, emisPref: pref, emisDe: t });
}
const emissorDeb = (a) => (a.DOC_EMISSOR && st.comp.emisCnpj.get(a.DOC_EMISSOR)) || (!a.COD ? null : st.comp.emis.get(a.COD) ||
  (a.APLIC === "Debêntures" && /^[A-Z]{4}/.test(a.COD) ? st.comp.emisPref.get(a.COD.slice(0, 4)) : null)) || null;
const LIMITE_ATIVOS_GRUPO = 1500;                         // fundos com dezenas de milhares de opções: mostra os maiores
function renderCompTabela() {
  const { c, mes } = st.comp, nomeF = nomeComp(c);
  if (st.comp.erro) { $("#compEvol").hidden = true; $("#compNota").textContent = ""; $("#compBarra").innerHTML = ""; $("#compTab").innerHTML = `<p class="aviso-calc">${esc(st.comp.erro)}</p>`; return; }
  const cats = (st.comp.resumo || []).filter((l) => l.MES === mes).sort((a, b) => b.VALOR - a.VALOR);
  $("#compTodas").hidden = !cats.some((l) => l.N > 0);
  if (!cats.length) {
    $("#compNota").innerHTML = ""; $("#compBarra").innerHTML = "";
    $("#compTab").innerHTML = `<p class="nota">A CVM não tem a composição da carteira de <b>${esc(nomeF)}</b> nos últimos meses publicados. Alguns fundos não enviam esse informe: FIDCs (mandam outro informe à CVM), fundos de previdência e os que deixaram de existir, por exemplo.</p>`;
    return;
  }
  const total = cats.reduce((s, l) => s + l.VALOR, 0), pl = cats[0].PL, positivo = cats.reduce((s, l) => s + Math.max(0, l.VALOR), 0);
  const sig = cats.filter((l) => l.VALOR_SIG != null), fimSig = sig.map((l) => diaComp(l.CONFID)).filter((d) => d != null);
  $("#compNota").innerHTML = (ehCart(c)
    ? `Cada fundo entra com o peso que tem na carteira, pela posição no fim de ${rotMes(mes).toLowerCase()} informada à CVM; valores para ${brR(total)} aplicados. ` +
      `Cotas de outros fundos aparecem como estão (não são abertas).` + (cats.some((l) => l.APLIC === CART_SEM) ? ` "${CART_SEM}": fundos da carteira sem o informe desse mês.` : "")
    : `Fonte: CVM (composição e diversificação das aplicações), posição no fim de ${rotMes(mes).toLowerCase()}` +
      (typeof pl === "number" ? ` · patrimônio líquido ${brR(pl)}` : "") + `. Percentuais sobre a soma das posições (${brR(total)}), como no informe.`) +
    (sig.length ? ` <span class="comp-sig">${ico("cadeado")}${sig.length === cats.length && cats.every((l) => !l.N) ? "Mês em sigilo: a CVM só mostra o total de cada tipo de aplicação" : "Parte das aplicações está em sigilo (só o total aparece)"}${fimSig.length ? ` até ${fmtData(Math.max(...fimSig))}` : ""}; os ativos aparecem quando o sigilo acaba.</span>` : "");
  const chaveG = (a) => `comp|${c}|${mes}|${a}`;
  $("#compBarra").innerHTML = pizzaComp(cats, total, chaveG);
  const det = st.comp.detDe === `${c}|${mes}` ? st.comp.det || [] : [];
  // todas as linhas do mês, já no formato da tabela (refeitas só quando muda o mês, o fundo ou a tabela de emissores)
  const chaveLinhas = `${c}|${mes}|${det.length}|${st.comp.emis.size}`;
  if (st.comp.linhasDe !== chaveLinhas) {
    const porAplic = new Map();
    for (const a of det) {
      // nome: código (ex.: CMGDA2) e descrição ou emissor; "DEB" e outras siglas curtas da CVM não descrevem o ativo
      const emis = emissorDeb(a) || a.EMISSOR, d = a.DESCR && a.DESCR.length > 4 ? a.DESCR : null, desc = d || emis;
      const cnpjCota = a.COD && /^\d{14}$/.test(a.COD), isin = a.COD && /^BR[A-Z0-9]{10}$/.test(a.COD), cod = !cnpjCota && !isin && a.COD !== desc ? a.COD : null;
      const nome = cod && desc ? `${cod} - ${desc}` : cod || desc || a.ATIVO || a.APLIC;
      if (cnpjCota && desc) st.nomesCota.set(a.COD, desc);
      if (!porAplic.has(a.APLIC)) porAplic.set(a.APLIC, []);
      porAplic.get(a.APLIC).push({ Ativo: nome, Tipo: a.ATIVO || "", Emissor: emis && emis !== desc ? emis : "", Venc: diaComp(a.VENC), Taxa: a.TAXA || "",
        Valor: a.VALOR, pc: a.VALOR / total, Codigo: cnpjCota ? cnpjFmt(a.COD) : a.COD || "", Fundos: a.FUNDOS || "", _pf: cnpjCota ? a.COD : null, _cor: corAplic(a.APLIC), _g: chaveG(a.APLIC) });
    }
    Object.assign(st.comp, { linhasPorAplic: porAplic, linhasTodas: [...porAplic.values()].flat(), linhasDe: chaveLinhas });
  }
  const porAplic = st.comp.linhasPorAplic;
  const filtro = filtrosAtivos("comp"), aberto = (k) => filtro || st.comp.abertos.has(k);
  const cols = [
    // cota de fundo da base: o nome abre a ficha daquele fundo (ex.: o master de um feeder)
    { chave: "Ativo", nome: "Ativo", tipo: "txt", filtro: "txt", html: (v, l) => `<span class="sw" style="background:${l._cor}"></span>` +
      (l._pf ? `<span class="lk-fundo" data-pf="${l._pf}" role="button" tabindex="0" title="Abrir a ficha deste fundo">${esc(v)}</span>` : esc(v)) },
    ...(ehCart(c) ? [{ chave: "Fundos", nome: "Via fundo", tipo: "txt", max: 160 }] : []),
    { chave: "Tipo", nome: "Tipo", tipo: "txt", max: 110 },
    { chave: "Emissor", nome: "Emissor", tipo: "txt", max: 140 },
    { chave: "Venc", nome: "Vencimento", linhas: ["Venci-", "mento"], tipo: "data", crescente: true, filtroData: true },
    { chave: "Taxa", nome: "Taxa", tipo: "txt", max: 100 },
    { chave: "Valor", nome: "Valor", tipo: "valor", html: (v) => brR(v) },
    { chave: "pc", nome: "% da carteira", linhas: ["%", "carteira"], tipo: "pct" },
    { chave: "Codigo", nome: "Código", tipo: "txt", max: 110, filtro: "txt" },
  ];
  const linhas = [];
  for (const l of cats) {
    const k = chaveG(l.APLIC), membros = porAplic.get(l.APLIC) || [], cor = corAplic(l.APLIC);
    const info = [pctComp(l.VALOR / total), brR(l.VALOR)];
    if (l.VALOR_SIG != null) info.push(`${ico("cadeado")}${l.N ? `${brR(l.VALOR_SIG)} em sigilo` : "em sigilo"}${l.CONFID ? ` até ${dataComp(l.CONFID)}` : ""}`);
    if (membros.length > LIMITE_ATIVOS_GRUPO) info.push(`mostrando os ${br(LIMITE_ATIVOS_GRUPO, 0)} maiores`);
    linhas.push({ _cab: true, chave: k, rotulo: l.APLIC, n: membros.length || l.N, unid: ["ativo", "ativos"], cor, info: info.join(" · "), vazio: !l.N });
    if (!aberto(k)) continue;
    // com filtro, filtra antes do limite: os ativos achados aparecem mesmo num tipo com milhares de linhas
    const ms = ordenar(filtro ? membros.filter((r) => passaFiltros("comp", cols, r)) : membros.slice(), "comp", cols).slice(0, LIMITE_ATIVOS_GRUPO);
    linhas.push(...ms);
  }
  redesenharMantendo($("#compTab"), () => {
    $("#compTab").innerHTML = tabelaHTML({ colunas: cols, linhas, fixas: 1, larguras: [230], ordenavel: "comp", altura: 520, fechado: (k) => !aberto(k),
      sempreFiltros: true, linhasFiltro: st.comp.linhasTodas, unidade: ["ativo", "ativos"] });
  });
  const todas = cats.filter((l) => l.N > 0).every((l) => aberto(chaveG(l.APLIC)));
  $("#compTodas").textContent = todas ? "Recolher todas" : "Abrir todas";
}
// gráfico de pizza (rosca) dos tipos de aplicação: passar o mouse mostra nome e % e destaca a linha do tipo na tabela; clique abre o tipo
function pizzaComp(cats, total, chaveG) {
  const pos = cats.filter((l) => l.VALOR > 0), soma = pos.reduce((s, l) => s + l.VALOR, 0);
  if (!pos.length || !(soma > 0)) return "";
  const C = 110, R = 104, r = 64, pt = (a, raio) => `${(C + raio * Math.cos(a)).toFixed(2)} ${(C + raio * Math.sin(a)).toFixed(2)}`;
  let a = -Math.PI / 2;
  const fatias = pos.map((l) => {
    const a0 = a, a1 = a + (l.VALOR / soma) * 2 * Math.PI, g = a1 - a0 > Math.PI ? 1 : 0; a = a1;
    const d = pos.length === 1                                              // uma fatia só: anel inteiro (dois meios arcos)
      ? `M${pt(-Math.PI / 2, R)} A${R} ${R} 0 1 1 ${pt(Math.PI / 2, R)} A${R} ${R} 0 1 1 ${pt(-Math.PI / 2, R)} M${pt(-Math.PI / 2, r)} A${r} ${r} 0 1 0 ${pt(Math.PI / 2, r)} A${r} ${r} 0 1 0 ${pt(-Math.PI / 2, r)}Z`
      : `M${pt(a0, R)} A${R} ${R} 0 ${g} 1 ${pt(a1, R)} L${pt(a1, r)} A${r} ${r} 0 ${g} 0 ${pt(a0, r)}Z`;
    const pct = pctComp(l.VALOR / total), meio = (a0 + a1) / 2;
    return `<path d="${d}" fill-rule="evenodd" class="comp-fatia" fill="${corAplic(l.APLIC)}" data-comp-aplic="${esc(l.APLIC)}" data-k="${esc(chaveG(l.APLIC))}"
      data-pct="${pct}" data-valor="${brR(l.VALOR)}" data-mx="${(0.5 + 0.42 * Math.cos(meio)).toFixed(3)}" data-my="${(0.5 + 0.42 * Math.sin(meio)).toFixed(3)}"
      tabindex="0" role="button" aria-label="${esc(l.APLIC)}: ${pct} da carteira, ${brR(l.VALOR)}. Abrir na tabela"></path>`;
  }).join("");
  return `<div class="comp-pizza-g"><svg viewBox="0 0 220 220" role="group" aria-label="Divisão da carteira por tipo de aplicação">${fatias}
      <text class="comp-centro-v" x="110" y="108" text-anchor="middle">${brR(total)}</text>
      <text class="comp-centro-l" x="110" y="128" text-anchor="middle">${pos.length} tipo${pl(pos.length)} de aplicação</text></svg>
    <div class="comp-dica" role="status" hidden></div></div>
    <p class="nota comp-pizza-nota">Passe o mouse para ver cada tipo; clique para abrir os ativos na tabela.</p>`;
}
// destaque ligado entre a fatia e a linha do tipo na tabela
function focoComp(k, ev = null) {
  const box = $("#compBarra .comp-pizza-g"); if (!box) return;
  const fat = k ? [...box.querySelectorAll(".comp-fatia")].find((f) => f.dataset.k === k) : null;
  destacarEvol(fat?.dataset.compAplic || null);
  box.classList.toggle("foco", !!fat);
  box.querySelectorAll(".comp-fatia.on").forEach((f) => f !== fat && f.classList.remove("on"));
  $$("#compTab tr.comp-real").forEach((tr) => tr.classList.remove("comp-real"));
  const dica = box.querySelector(".comp-dica"), [tv, tl] = box.querySelectorAll("text");
  if (!fat) {
    dica.hidden = true;
    if (tv.dataset.orig != null) { tv.textContent = tv.dataset.orig; tl.textContent = tl.dataset.orig; }
    return;
  }
  fat.classList.add("on");
  tv.dataset.orig ??= tv.textContent; tl.dataset.orig ??= tl.textContent;
  tv.textContent = fat.dataset.pct; tl.textContent = fat.dataset.valor;
  dica.innerHTML = `<b>${esc(fat.dataset.compAplic)}</b><span>${fat.dataset.pct} da carteira · ${fat.dataset.valor}</span>`;
  dica.hidden = false;
  const caixa = box.getBoundingClientRect();
  const x = ev ? ev.clientX - caixa.left : Number(fat.dataset.mx) * caixa.width, y = ev ? ev.clientY - caixa.top : Number(fat.dataset.my) * caixa.width;
  dica.style.left = `${Math.min(Math.max(x, 80), caixa.width - 80)}px`; dica.style.top = `${y}px`;
  // linha do tipo na tabela: destaca e, se estiver fora da área visível da tabela, rola só a tabela até ela
  const tr = [...$$("#compTab tr.grupo")].find((t) => (t.dataset.g || t.dataset.gk) === k); if (!tr) return;
  tr.classList.add("comp-real"); tr.style.setProperty("--cc", fat.getAttribute("fill"));
  const w = tr.closest(".tb-wrap"), cab = w.querySelector("thead")?.offsetHeight || 0;
  if (tr.offsetTop < w.scrollTop + cab || tr.offsetTop + tr.offsetHeight > w.scrollTop + w.clientHeight) w.scrollTop = tr.offsetTop - cab - 4;
}
document.addEventListener("pointermove", (e) => {
  const f = e.target.closest?.("#compBarra .comp-fatia");
  if (f) focoComp(f.dataset.k, e);
});
document.addEventListener("pointerout", (e) => { if (e.target.closest?.("#compBarra .comp-fatia") && !e.relatedTarget?.closest?.("#compBarra .comp-fatia")) focoComp(null); });
document.addEventListener("focusin", (e) => { const f = e.target.closest?.("#compBarra .comp-fatia"); if (f) focoComp(f.dataset.k); });
document.addEventListener("focusout", (e) => { if (e.target.closest?.("#compBarra .comp-fatia")) focoComp(null); });
document.addEventListener("keydown", (e) => {
  const f = e.target.closest?.("#compBarra .comp-fatia");
  if (f && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); f.dispatchEvent(new MouseEvent("click", { bubbles: true })); }
});
// mouse na linha do tipo na tabela: a fatia correspondente acende (sem mexer na rolagem)
const aplicDaChave = (k) => (k ? k.split("|").slice(3).join("|") : null);       // "comp|CNPJ|AAAAMM|tipo" -> tipo
const acenderFatia = (k) => {
  destacarEvol(aplicDaChave(k));
  const box = $("#compBarra .comp-pizza-g"); if (!box) return;
  const fat = k ? [...box.querySelectorAll(".comp-fatia")].find((f) => f.dataset.k === k) : null;
  box.classList.toggle("foco", !!fat); box.querySelectorAll(".comp-fatia").forEach((f) => f.classList.toggle("on", f === fat));
};
document.addEventListener("pointerover", (e) => { const tr = e.target.closest?.("#compTab tr.grupo"); if (tr) acenderFatia(tr.dataset.g || tr.dataset.gk); });
document.addEventListener("pointerout", (e) => { if (e.target.closest?.("#compTab tr.grupo") && !e.relatedTarget?.closest?.("#compTab tr.grupo")) acenderFatia(null); });
// evolução mês a mês: barras empilhadas por tipo de aplicação (inclui o que está em sigilo: o total de cada tipo é público).
// Clique numa barra abre aquele mês na pizza e na tabela; o mês aberto fica marcado.
const MESES_CURTO = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const rotMesCurto = (m) => `${MESES_CURTO[(m % 100) - 1]}/${String(Math.floor(m / 100)).slice(2)}`;
st.comp.escala = pref("compEscala", "pct") === "valor" ? "valor" : "pct";
const faixaMesComp = { id: "faixaMesComp", afterDatasetsDraw(ch) {                // contorno no mês aberto na pizza e na tabela
  const i = ch.$meses?.indexOf(st.comp.mes); if (i == null || i < 0) return;
  const x = ch.scales.x, passo = x.width / ch.$meses.length, { top, bottom } = ch.chartArea, cx = x.getPixelForValue(i), ctx = ch.ctx;
  ctx.save(); ctx.strokeStyle = corTexto(); ctx.lineWidth = 2; ctx.setLineDash([]);
  ctx.strokeRect(cx - passo * 0.47, top - 3, passo * 0.94, bottom - top + 3); ctx.restore();
} };
// a ficha do mês só existe com o mouse sobre as barras: ao ir para a legenda (ou sair do gráfico) ela some
const semDicaEvol = (ch) => { if (ch.tooltip?.getActiveElements().length) { ch.tooltip.setActiveElements([], { x: 0, y: 0 }); ch.setActiveElements([]); return true; } return false; };
const dicaSoNasBarras = { id: "dicaSoNasBarras", afterEvent(ch, args) {
  const e = args.event, a = ch.chartArea;
  if ((e.type === "mousemove" || e.type === "mouseout") && (e.type === "mouseout" || e.x < a.left || e.x > a.right || e.y < a.top || e.y > a.bottom) && semDicaEvol(ch)) args.changed = true;
} };
function renderEvolComp() {
  const box = $("#compEvol"), R = st.comp.resumo, c = st.comp.c;
  const meses = R && st.comp.resumoDe === c ? [...new Set(R.map((l) => l.MES))].sort((a, b) => a - b) : [];
  if (!Chart && meses.length >= 2) { chartPronto.then(renderEvolComp); return; }          // biblioteca dos gráficos ainda carregando
  if (meses.length < 2 || st.comp.erro) { box.hidden = true; st.graficos.gCompEvol?.destroy(); delete st.graficos.gCompEvol; return; }
  box.hidden = false;
  $$("[data-comp-escala]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.compEscala === st.comp.escala)));
  const pct = ehCart(c) || st.comp.escala === "pct", chave = `${c}|${pct}|${meses.join()}`, g = st.graficos.gCompEvol;
  $("#compEvol .opcoes").hidden = ehCart(c);
  if (g && g.$chave === chave) { g.update("none"); return; }                       // só mudou o mês aberto: redesenha a marca
  // positivo de cada mês (as barras somam 100%; "valores a pagar" ficam de fora do gráfico) e valor por tipo e mês
  const pos = new Map(meses.map((m) => [m, 0])), val = new Map(), sig = new Set();
  for (const l of R) {
    if (l.VALOR_SIG != null) sig.add(l.MES);
    if (!(l.VALOR > 0)) continue;
    pos.set(l.MES, pos.get(l.MES) + l.VALOR); val.set(`${l.MES}|${l.APLIC}`, l.VALOR);
  }
  const peso = new Map();                                                     // ordem: maior participação média em cima… embaixo
  for (const l of R) if (l.VALOR > 0 && pos.get(l.MES)) peso.set(l.APLIC, (peso.get(l.APLIC) || 0) + l.VALOR / pos.get(l.MES));
  // até 8 tipos com nome e cor própria; os demais (pequenos) juntam em "Outros", cinza: cores não se repetem no gráfico
  const ordem = [...peso.keys()].sort((a, b) => peso.get(b) - peso.get(a)), MAX_TIPOS = 8;
  const aplics = ordem.length > MAX_TIPOS + 1 ? ordem.slice(0, MAX_TIPOS) : ordem, outros = ordem.slice(aplics.length);
  const fundo = getComputedStyle(box).getPropertyValue("--card").trim() || "#fff";
  const serie = (label, tipos, cor) => {
    const v = meses.map((m) => tipos.reduce((t, a) => t + (val.get(`${m}|${a}`) || 0), 0)), p = meses.map((m, i) => (pos.get(m) ? (v[i] / pos.get(m)) * 100 : 0));
    return { label, data: pct ? p : v, $v: v, $p: p, $tipos: tipos, $cor: cor, backgroundColor: corEvol, borderColor: fundo, borderWidth: { top: 1 }, borderSkipped: false, stack: "s",
      barPercentage: 0.86, categoryPercentage: 0.92 };
  };
  const datasets = aplics.map((a) => serie(a, [a], corAplic(a)));
  if (outros.length) datasets.push(serie(`Outros (${outros.length} tipos)`, outros, escuro() ? "#6b7390" : "#a3abbd"));
  g?.destroy();
  const ch = new Chart($("#gCompEvol"), {
    type: "bar", data: { labels: meses.map(rotMesCurto), datasets },
    options: { animation: false, responsive: true, maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      scales: {
        x: { stacked: true, grid: { display: false },
          ticks: { color: corTexto(), maxRotation: 0, autoSkip: true, font: (ctx) => ({ weight: meses[ctx.index] === st.comp.mes ? "800" : "500" }) } },
        y: { stacked: true, min: 0, max: pct ? 100 : undefined, grid: { color: "rgba(128,128,128,.15)" },
          ticks: { color: corTexto(), callback: (v) => (pct ? `${br(v, 0)}%` : brR(v)) } },
      },
      plugins: {
        legend: { position: "bottom", labels: { color: corTexto(), boxWidth: 12, boxHeight: 12, font: { size: 11.5 } },
          onHover: (e, item, leg) => { leg.chart.canvas.style.cursor = "pointer"; if (semDicaEvol(leg.chart)) leg.chart.update("none"); destacarEvol(leg.chart.data.datasets[item.datasetIndex].$tipos[0]); },
          onLeave: (e, item, leg) => { leg.chart.canvas.style.cursor = "default"; destacarEvol(null); } },
        tooltip: { itemSort: (a, b) => b.raw - a.raw, filter: (it) => it.dataset.$v[it.dataIndex] > 0,
          callbacks: {
            title: (its) => `${rotMes(meses[its[0].dataIndex])}${sig.has(meses[its[0].dataIndex]) ? " · parte em sigilo (só os totais)" : ""}`,
            label: (it) => ` ${it.dataset.label}: ${pctComp(it.dataset.$p[it.dataIndex] / 100)} · ${brR(it.dataset.$v[it.dataIndex])}`,
            afterLabel: (it) => (it.dataset.$tipos.length > 1 ? "   " + it.dataset.$tipos.filter((a) => val.get(`${meses[it.dataIndex]}|${a}`)).map((a) => curto(a, 28)).join(", ") : ""),
            footer: (its) => `Total: ${brR(pos.get(meses[its[0].dataIndex]))} · clique para ver os ativos deste mês` } } },
      onHover: (e, els, chart) => { chart.canvas.style.cursor = chart.getElementsAtEventForMode(e, "index", { intersect: false }, false).length ? "pointer" : "default"; },
      onClick: (e, els, chart) => {
        const i = chart.getElementsAtEventForMode(e, "index", { intersect: false }, false)[0]?.index; if (i == null || meses[i] === st.comp.mes) return;
        st.comp.mes = meses[i]; $("#compMes").value = String(meses[i]); carregarComp();
      } },
    plugins: [faixaMesComp, dicaSoNasBarras],
  });
  ch.$chave = chave; ch.$meses = meses; st.comp.evolDest = undefined;
  st.graficos.gCompEvol = ch;
}
// tipo em destaque no gráfico de evolução (passar o mouse na fatia da pizza, na linha do tipo na tabela ou na legenda):
// as outras cores ficam claras. Tipo pequeno, juntado em "Outros", acende o "Outros".
const corApagada = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c + "33" : c);
// cor calculada a cada desenho (função): o Chart.js guarda as cores fixas e só as relê depois de passar o mouse nas barras
const corEvol = (ctx) => { const alvo = ctx.chart.$alvo; return !alvo || ctx.dataset === alvo ? ctx.dataset.$cor : corApagada(ctx.dataset.$cor); };
function destacarEvol(aplic) {
  const ch = st.graficos.gCompEvol; if (!ch || st.comp.evolDest === aplic) return;
  st.comp.evolDest = aplic;
  ch.$alvo = aplic ? ch.data.datasets.find((d) => d.$tipos.includes(aplic)) || null : null;
  ch.update("none");
}
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-comp-escala]"); if (!b || b.dataset.compEscala === st.comp.escala) return;
  st.comp.escala = b.dataset.compEscala; salvar("compEscala", st.comp.escala); renderEvolComp();
});
function abrirTodasComp() {
  const { c, mes } = st.comp, ks = (st.comp.resumo || []).filter((l) => l.MES === mes && l.N > 0).map((l) => `comp|${c}|${mes}|${l.APLIC}`);
  if (ks.every((k) => st.comp.abertos.has(k))) ks.forEach((k) => st.comp.abertos.delete(k)); else ks.forEach((k) => st.comp.abertos.add(k));
  renderCompTabela();
}
document.addEventListener("change", (e) => {
  if (e.target.id === "compCartSel") { st.comp.cartSel = Number(e.target.value) || 0; compNaCarteira(); return; }     // o mesmo mês, outra carteira
  if (e.target.id === "compMes") { st.comp.mes = Number(e.target.value); carregarComp(); }
});
document.addEventListener("click", (e) => {
  if (e.target.closest?.("#compTodas")) return abrirTodasComp();
  const seg = e.target.closest?.("[data-comp-aplic]");
  if (!seg) return;
  const k = `comp|${st.comp.c}|${st.comp.mes}|${seg.dataset.compAplic}`;
  st.comp.abertos.add(k); renderCompTabela();
  const tr = [...$$("#compTab tr.grupo")].find((r) => r.dataset.g === k);
  if (tr) { const w = tr.closest(".tb-wrap"); w.scrollTop = tr.offsetTop - (w.querySelector("thead")?.offsetHeight || 0); w.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
});

// ---------- minigráfico ao passar o mouse sobre um fundo: cota dos últimos 12 meses (dados já carregados)
let miniTimer = null, miniAlvo = null;
function mostrarMini(el, x, y) {
  const c = el.dataset.mini, f = st.res?.fundos.get(c) || st.rk?.fundos.get(c), box = $("#mini");
  if (!f || f.d.length < 3) return;
  const ult = f.d[f.d.length - 1], i0 = lowerBound(f.d, somarMeses(ult, -12));
  const q = Array.from(f.q.subarray(Math.max(0, i0 - 1)));
  if (q.length < 3) return;
  const W = 220, H = 60, p = 3, mn = Math.min(...q), mx = Math.max(...q), amp = mx - mn || 1;
  const pts = q.map((v, i) => [p + i * (W - 2 * p) / (q.length - 1), H - p - (v - mn) / amp * (H - 2 * p)]);
  const var12 = q[q.length - 1] / q[0] - 1, cor = var12 >= 0 ? VERDE : VERMELHO;
  const linha = pts.map((t) => t[0].toFixed(1) + "," + t[1].toFixed(1)).join(" ");
  const oXP = st.xp && ofertaXP(c), nomeCVM = st.porCnpj.get(c)?.NOME;
  box.innerHTML = `<div class="mini-tit">${esc(oXP ? String(oXP.NAME).toLocaleUpperCase("pt-BR") : st.res?.apelidos[c] || curto(nomeCVM || c))}</div>` +
    (oXP ? `<div class="mini-nomes"><b>XP:</b> ${esc(String(oXP.NAME).toLocaleUpperCase("pt-BR"))}<br><b>CVM:</b> ${esc(nomeCVM || "–")}</div>` : "") + `
    <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true"><path d="M${pts[0][0]},${H - p} L${linha.replace(/ /g, " L")} L${pts[pts.length - 1][0]},${H - p} Z" fill="${cor}" opacity=".13"/>
    <polyline points="${linha}" fill="none" stroke="${cor}" stroke-width="1.8" stroke-linejoin="round"/></svg>
    <div class="mini-rod">12 meses até ${fmtData(ult)}: <b style="${corSinal(var12)}">${brPct(var12)}</b></div>`;
  posicionarMini(x, y); box.hidden = false;
}
// dica que segue o mouse: anda com transform, no máximo uma vez por quadro (não recalcula o layout a cada movimento)
function moverDica(el, x, y) {
  el._xy = [x, y];
  if (el.hidden) { el.style.transform = `translate3d(${x}px, ${y}px, 0)`; return; }     // vai aparecer agora: já no lugar certo
  if (el._quadro) return;
  el._quadro = requestAnimationFrame(() => { el._quadro = 0; el.style.transform = `translate3d(${el._xy[0]}px, ${el._xy[1]}px, 0)`; });
}
function posicionarMini(x, y) {
  const box = $("#mini"), w = 250, h = 120;
  let l = x + 16, t = y + 16;
  if (l + w > innerWidth - 8) l = x - w - 12;
  if (t + h > innerHeight - 8) t = y - h - 12;
  moverDica(box, Math.max(8, l), Math.max(8, t));
}
if (MINIGRAFICOS && matchMedia("(hover: hover)").matches) {
  document.addEventListener("mouseover", (e) => {
    const el = e.target.closest?.("[data-mini]");
    if (!el || el === miniAlvo) return;
    miniAlvo = el; clearTimeout(miniTimer);
    miniTimer = setTimeout(() => mostrarMini(el, e.clientX, e.clientY), 280);
  });
  document.addEventListener("mouseout", (e) => {
    const el = e.target.closest?.("[data-mini]");
    if (el && (!e.relatedTarget || !el.contains(e.relatedTarget))) { miniAlvo = null; clearTimeout(miniTimer); $("#mini").hidden = true; }
  });
  document.addEventListener("mousemove", (e) => { if (!$("#mini").hidden && miniAlvo) posicionarMini(e.clientX, e.clientY); }, { passive: true });
  addEventListener("scroll", () => { $("#mini").hidden = true; miniAlvo = null; }, { passive: true });
}

// ============================== eventos ==============================
document.addEventListener("click", (e) => {
  const t = e.target;
  // grupos de linhas: clique no título ou na linha-guia recolhe/expande
  const guia = t.closest(".guia"), cabG = !guia && t.closest("tr.grupo[data-g]");      // grupo vazio: nada para abrir
  if (guia || cabG) { alternarGrupo(guia ? guia.dataset.guia : cabG.dataset.g); return; }
  const ord = t.closest("button.ord");
  if (ord) {
    const tab = ord.dataset.ord; clicarOrdem(tab, ord.dataset.col, ord.dataset.txt === "1");
    const fn = funcaoTab(tab);
    if (fn) manterRolagem(ord, fn);
    return;
  }
  const min = t.closest(".btn-min");
  if (min) {
    const k = min.dataset.min; st.minimizados.has(k) ? st.minimizados.delete(k) : st.minimizados.add(k);
    salvar("minimizados", [...st.minimizados]); aplicarMinimizados(); return;
  }
  const bIdx = t.closest("#idxChips button");
  if (bIdx) {
    const k = bIdx.dataset.idx; st.idxSel.has(k) ? st.idxSel.delete(k) : st.idxSel.add(k);
    salvar("indices", [...st.idxSel]); desenharChipsIndices(); sincronizarUrl(); renderAcum(); renderRisco(); renderCorrelacao(); return;
  }
  if (t.closest("#riscoEixo button")) { st.riscoEixo = t.closest("button").dataset.e; salvar("riscoEixo", st.riscoEixo); delete st.ord.risco; semZoom("gRisco"); renderRisco(); return; }
  if (t.id === "btnTravar") { st.travar = !st.travar; salvar("travar", st.travar); desenharTravar(); return; }
  if (t.id === "btnTopo") { scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); return; }
  if (t.id === "abrirFontes") { $("#dlgFontes").showModal(); return; }
  if (t.closest("[data-fechar]") || t.id === "dlgFontes") { $("#dlgFontes").close(); return; }
  if (t.id === "jmAtualizar") { semZoom("gJM"); calcularJM(); renderJM(); return; }
  if (t.id === "jmBaixar") { baixarJM(); return; }
  if (t.closest("#resBusca button.add[data-c]")) { adicionar([t.closest("button.add").dataset.c]); }
  else if (t.closest("#resBusca button.ja")) {                         // já selecionado: abre a lista (se estiver oculta) e leva até o chip
    if ($("#selecionados").hidden) $("#selMostrar").click();
    const chip = $(`#selecionados [data-chip="${t.closest("button.ja").dataset.ja}"]`);
    chip?.scrollIntoView({ block: "nearest", behavior: rolagemSuave() });
    chip?.classList.remove("pisca"); void chip?.offsetWidth; chip?.classList.add("pisca");
  }
  else if (t.dataset.rm) remover(t.dataset.rm);
  else if (t.id === "limpar") {               // limpa na hora, mas dá para desfazer pelo aviso
    st.selDesfazer = [...st.sel]; st.sel = []; atualizarSidebar(); sincronizarUrl();
    avisoSel(`Seleção limpa (${st.selDesfazer.length} fundo${st.selDesfazer.length > 1 ? "s" : ""}). <button id="desfazerLimpar" class="link" type="button">Desfazer</button>`);
    $("#desfazerLimpar")?.focus();
  }
  else if (t.id === "desfazerLimpar") { st.sel = st.selDesfazer || []; st.selDesfazer = null; atualizarSidebar(); sincronizarUrl(); avisoSel(`<span class="ok">Seleção restaurada (${st.sel.length} fundos).</span>`); }
  else if (t.closest("#periodos button")) {
    const p = t.closest("button").dataset.p;
    st.periodos.has(p) ? st.periodos.delete(p) : st.periodos.add(p); atualizarSidebar();
  }
  else if (t.id === "calcular") calcular();
  else if (t.closest("#barraPer button")) { st.perAtivo = t.closest("button").dataset.per; semZoom("gAcum", "gDd", "gRisco"); renderResultado(); }
  else if (t.closest("#relModo button")) { const m = t.closest("button").dataset.m; st.rel.on = m !== "abs"; if (st.rel.on) st.rel.modo = m; semZoom("gAcum"); renderAcum(); }
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.("tr.grupo")) { e.preventDefault(); alternarGrupo(e.target.dataset.g); }
});
// linha-guia do grupo: ao passar o mouse, destaca a guia do grupo inteiro
document.addEventListener("mouseover", (e) => {
  const g = e.target.closest?.(".guia");
  $$("tr.guia-ativa").forEach((r) => r.classList.remove("guia-ativa"));
  if (g) $$(`tr[data-gm="${CSS.escape(g.dataset.guia)}"]`).forEach((r) => r.classList.add("guia-ativa"));
});
document.addEventListener("change", async (e) => {
  const t = e.target;
  if (false) { /* seleção: tratada no módulo de seleção */ }
  else if (t.dataset.todos) { st.todos[t.dataset.todos] = t.checked; ({ acum: renderAcum, dd: renderDd, jm: renderJM, cartAcum: renderCartAcum, cartDd: renderCartDd, cartJM: renderCartJM, rkJM: renderRkJM })[t.dataset.todos]?.(); }
  else if (t.id === "agrupar") { st.agrupar = t.value; salvar("agrupar", st.agrupar); renderMetricas(); }

  else if (t.id === "guardar") { await D.definirGuardar(t.checked); atualizarEspaco(); }
  else if (t.id === "jmIni") st.jmIniAuto = false;
  else if (t.id === "jmFim") st.jmFimAuto = false;
  else if (["refMes", "refAno", "pIni", "pFim", "peso"].includes(t.id)) atualizarSidebar();
});
let tBusca, tDest, tDlg;
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "busca") { clearTimeout(tBusca); tBusca = setTimeout(atualizarSidebar, 150); }
  else if (t.id === "destaque" || t.id === "rkDestaque" || t.id === "cartDestaque") {   // um destaque só: Análise, Rankings e Carteira
    clearTimeout(tDest);
    tDest = setTimeout(() => {
      st.destaque = t.value; for (const id of ["destaque", "rkDestaque", "cartDestaque"]) if ($("#" + id) !== t) $("#" + id).value = t.value;
      if (st.res) renderResultado({ semCarteira: st.pagina !== "carteira" }); else if (st.pagina === "carteira") renderCarteira();
      if (st.rk) { renderRankings(); avisoDestaqueRk(); }
    }, 200);
  }
  else if (t.id === "zIni" || t.id === "zFim") aoMoverSlider(e);
});
addEventListener("scroll", () => { $("#btnTopo").hidden = scrollY < 400; }, { passive: true });
$("#guardar").checked = (() => { try { return JSON.parse(localStorage.getItem("fundos.guardar") ?? "true"); } catch { return true; } })();
function trocouTema() {                                                  // recria os gráficos com as cores novas (análise, carteira e rankings)
  _corTexto = null;
  Object.values(st.graficos).forEach((g) => g?.destroy()); st.graficos = {};
  desenharChipsIndices(); renderResultado();
  if (!st.res) renderCarteira();                                        // sem análise calculada, a carteira não passa pelo renderResultado
  if (st.rk?.lista.length) renderRankings();
  renderEvolComp();
}
function definirTema(t) {
  document.documentElement.dataset.theme = t;
  $("#btnTema").setAttribute("aria-label", t === "dark" ? "Usar o tema claro" : "Usar o tema escuro");
  $("#btnTema").title = $("#btnTema").getAttribute("aria-label");
  trocouTema();
}
$("#btnTema").addEventListener("click", () => { const t = escuro() ? "light" : "dark"; salvar("tema", t); definirTema(t); });
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => { if (!pref("tema", null)) definirTema(e.matches ? "dark" : "light"); });
$("#btnTema").setAttribute("aria-label", escuro() ? "Usar o tema claro" : "Usar o tema escuro"); $("#btnTema").title = $("#btnTema").getAttribute("aria-label");
$("#btnConfig").addEventListener("click", () => $("#dlgConfig").showModal());

// celular: a lateral vira gaveta; fecha ao calcular, ao trocar de aba, no véu ou com Esc
function gaveta(abrir) {
  $("#app").classList.toggle("gaveta-aberta", abrir);                  // o véu aparece e some pelo CSS (com transição)
  for (const b of $$("#btnMenu, #btnMenuFixo")) b.setAttribute("aria-expanded", String(abrir));
  if (abrir) $("#lateral [role=tab][aria-selected=true]")?.focus(); else if ($("#lateral").contains(document.activeElement)) ($("#btnMenuFixo").hidden ? $("#btnMenu") : $("#btnMenuFixo")).focus();
}
document.addEventListener("click", (e) => {
  const t = e.target;
  if (t.closest?.("#btnMenu, #btnMenuFixo, [data-abrir-gaveta]")) gaveta(!$("#app").classList.contains("gaveta-aberta"));
  else if (t.id === "veu" || t.closest?.("#calcular, .lat-topo [role=tab]")) { if ($("#app").classList.contains("gaveta-aberta")) gaveta(false); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("#app").classList.contains("gaveta-aberta")) gaveta(false); });
// ☰ flutuante (canto inferior esquerdo): quando o ☰ do topo começa a sair da tela, ele "voa" até o canto; ao voltar ao topo, voa de volta.
// Técnica FLIP (como o Flip do GSAP): parte de onde o botão está e anda até o destino. Na volta persegue o ☰ do topo, que se move com a rolagem.
const menuTopo = $("#btnMenu"), menuFixo = $("#btnMenuFixo");
let vooMenu = 0, menuFora = false;
function voarMenu(descer) {
  const id = ++vooMenu, de = (menuFixo.hidden ? menuTopo : menuFixo).getBoundingClientRect();   // onde o botão está agora (no meio de um voo, inclusive)
  menuFixo.hidden = false; menuFixo.classList.add("voando"); menuTopo.style.visibility = "hidden";
  menuFixo.style.transform = ""; const casa = menuFixo.getBoundingClientRect();
  const pousar = () => { menuFixo.style.transform = ""; menuFixo.classList.remove("voando");
    if (!descer) { menuFixo.hidden = true; menuTopo.style.visibility = ""; } };
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return pousar();
  const t0 = performance.now(), DUR = 500;
  requestAnimationFrame(function passo(agora) {
    if (id !== vooMenu) return;                                          // outro voo começou: ele continua daqui
    const p = Math.min(1, (agora - t0) / DUR), k = p < .5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2;   // acelera e freia (ease in-out)
    const para = descer ? casa : menuTopo.getBoundingClientRect();
    const x = de.left + (para.left - de.left) * k - casa.left, y = de.top + (para.top - de.top) * k - casa.top;
    menuFixo.style.transform = `translate(${x}px, ${y}px) scale(${(de.height + (para.height - de.height) * k) / casa.height})`;
    if (p < 1) requestAnimationFrame(passo); else pousar();
  });
}
new IntersectionObserver(([e]) => { const fora = e.intersectionRatio < 1; if (fora !== menuFora) voarMenu(menuFora = fora); }, { threshold: 1 }).observe(menuTopo);

aplicarMinimizados();
desenharTravar();
iniciar();

// editor do tipo de cálculo: mostra o equivalente em anos ao lado do número de meses ("= 4 anos", "= 1 ano e meio")
function equivalenteMeses() {
  const n = Number($("#rkmPeriodo")?.value), el = $("#rkmPeriodoEq"); if (!el) return;
  if (!Number.isInteger(n) || n < 1) { el.textContent = ""; return; }
  const a = Math.floor(n / 12), m = n % 12;
  const anos = a ? `${a} ano${a > 1 ? "s" : ""}` : "";
  el.textContent = n < 12 ? "" : m === 0 ? `= ${anos}` : m === 6 ? `= ${anos} e meio` : `= ${anos} e ${m} ${m > 1 ? "meses" : "mês"}`;
}
document.addEventListener("input", (e) => { if (e.target.id === "rkmPeriodo") equivalenteMeses(); });

// ============================== lista de fundos: caixinhas de filtro (várias opções e datas), dentro da janela
function fecharPopLista() { const p = $("#dlgPop"); if (p) p.hidden = true; }
function abrirPopLista(btn, html, k) {
  let p = $("#dlgPop");
  if (!p) { $("#seletor").insertAdjacentHTML("beforeend", `<div id="dlgPop" class="pop-filtro dlg-pop" role="dialog" hidden></div>`); p = $("#dlgPop"); }
  p.innerHTML = html; p.dataset.k = k; p.setAttribute("aria-label", btn.getAttribute("aria-label")); p.hidden = false;
  const r = btn.getBoundingClientRect();
  p.style.left = `${Math.max(8, Math.min(innerWidth - p.offsetWidth - 8, r.left))}px`;
  p.style.top = `${Math.min(innerHeight - p.offsetHeight - 8, r.bottom + 4)}px`;
  p.querySelector("input")?.focus();
}
function atualizarBotaoFiltro(k) {
  const b = $(`#dlgTabela [data-fmulti="${k}"], #dlgTabela [data-fdata="${k}"], #dlgTabela [data-ffaixa="${k}"]`); if (!b) return;
  const t = b.dataset.fmulti ? rotuloMulti(k) : b.dataset.ffaixa ? rotuloFaixa(dlg.f[k], colsFundo().find((c) => c.k === k)?.un) : rotuloData(dlg.f[k]);
  b.textContent = `${t} ▾`; b.classList.toggle("ativo", b.dataset.fmulti ? !!dlg.f[k]?.length : !!dlg.f[k]);
  b.setAttribute("aria-label", b.getAttribute("aria-label").replace(/:.*$/, `: ${t}`));
}
function listaMulti(k, busca = "") {
  const sel = new Set(dlg.f[k] || []), b = semAcento(busca);
  return (dlg.opcoes[k] || []).filter((v) => !b || semAcento(v).includes(b))
    .map((v) => `<label class="tog"><input type="checkbox" data-fmv="${esc(v)}"${sel.has(v) ? " checked" : ""}> <span>${esc(v)}</span></label>`).join("") || `<p class="nota">Nada encontrado.</p>`;
}
const dataInput = (n) => (n == null ? "" : (() => { const [a, m, d] = partes(n); return `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`; })());
const deInput = (v) => (v ? diaDe(new Date(v + "T00:00:00Z")) : null);
document.addEventListener("click", (e) => {
  const t = e.target;
  const bm = t.closest?.("#dlgTabela [data-fmulti]");
  if (bm) { const k = bm.dataset.fmulti, longa = (dlg.opcoes[k] || []).length > 10;
    abrirPopLista(bm, `<b>${esc(colsFundo().find((c) => c.k === k)?.nome || "")}</b>${longa ? `<input type="search" id="dlgPopBusca" placeholder="procurar…" aria-label="Procurar opção" autocomplete="off">` : ""}
      <div class="pop-lista" id="dlgPopLista">${listaMulti(k)}</div>
      <div class="pf-bts"><button type="button" class="sec mini-btn" id="dlgPopTodas">Todas</button><button type="button" class="prim mini-btn" id="dlgPopFechar">Fechar</button></div>`, k); return; }
  const bd = t.closest?.("#dlgTabela [data-fdata]");
  if (bd) { const k = bd.dataset.fdata, v = dlg.f[k] || {};
    abrirPopLista(bd, `<b>${esc(colsFundo().find((c) => c.k === k)?.nome || "")}</b>
      <label class="campo">De <input type="date" id="dlgPopDe" value="${dataInput(v.de)}"></label><label class="campo">Até <input type="date" id="dlgPopAte" value="${dataInput(v.ate)}"></label>
      <p class="nota">Ex.: para tirar fundos novos, preencha só o "Até" da 1ª cota.</p>
      <div class="pf-bts"><button type="button" class="sec mini-btn" id="dlgPopLimpar">Limpar</button><button type="button" class="prim mini-btn" id="dlgPopAplicar">Aplicar</button></div>`, k); $("#dlgPop").dataset.tipo = "data"; return; }
  const bf = t.closest?.("#dlgTabela [data-ffaixa]");
  if (bf) { const k = bf.dataset.ffaixa, v = dlg.f[k] || {}, c = colsFundo().find((x) => x.k === k);
    abrirPopLista(bf, `<b>${esc(c?.nome || "")}</b>
      <label class="campo">Mínimo (${esc(c?.un || "")}) <input type="number" id="dlgPopMin" min="0" step="1" inputmode="numeric" value="${v.de ?? ""}"></label>
      <label class="campo">Máximo (${esc(c?.un || "")}) <input type="number" id="dlgPopMax" min="0" step="1" inputmode="numeric" value="${v.ate ?? ""}"></label>
      <p class="nota">Total do resgate: cotização + liquidação. Deixe um dos campos vazio para não limitar.</p>
      <div class="pf-bts"><button type="button" class="sec mini-btn" id="dlgPopLimpar">Limpar</button><button type="button" class="prim mini-btn" id="dlgPopAplicar">Aplicar</button></div>`, k);
    $("#dlgPop").dataset.tipo = "faixa"; return; }
  const p = $("#dlgPop"); if (!p || p.hidden) return;
  const k = p.dataset.k;
  if (t.id === "dlgPopFechar") { fecharPopLista(); $(`#dlgTabela [data-fmulti="${k}"]`)?.focus(); return; }
  if (t.id === "dlgPopTodas") { delete dlg.f[k]; $("#dlgPopLista").innerHTML = listaMulti(k, $("#dlgPopBusca")?.value); atualizarBotaoFiltro(k); dlg.limite = LIMITE_LISTA; renderSeletor(true); return; }
  if (t.id === "dlgPopLimpar" || t.id === "dlgPopAplicar") {
    const faixa = p.dataset.tipo === "faixa", ler = (id) => { const v = $(id)?.value; return v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v); };
    let de = null, ate = null;
    if (t.id === "dlgPopAplicar") { if (faixa) { de = ler("#dlgPopMin"); ate = ler("#dlgPopMax"); if (de != null && ate != null && de > ate) [de, ate] = [ate, de]; }
      else { de = deInput($("#dlgPopDe").value); ate = deInput($("#dlgPopAte").value); } }
    if (de == null && ate == null) delete dlg.f[k]; else dlg.f[k] = { de, ate };
    fecharPopLista(); atualizarBotaoFiltro(k); dlg.limite = LIMITE_LISTA; renderSeletor(true); $(`#dlgTabela [data-fdata="${k}"], #dlgTabela [data-ffaixa="${k}"]`)?.focus(); return;
  }
  if (!t.closest("#dlgPop")) fecharPopLista();                                // clique fora fecha a caixinha
});
document.addEventListener("change", (e) => {
  const v = e.target.dataset?.fmv; if (v == null) return;
  const k = $("#dlgPop").dataset.k, sel = new Set(dlg.f[k] || []);
  e.target.checked ? sel.add(v) : sel.delete(v);
  if (sel.size) dlg.f[k] = [...sel]; else delete dlg.f[k];
  atualizarBotaoFiltro(k); dlg.limite = LIMITE_LISTA; renderSeletor(true);
});
document.addEventListener("input", (e) => { if (e.target.id === "dlgPopBusca") $("#dlgPopLista").innerHTML = listaMulti($("#dlgPop").dataset.k, e.target.value); });
// Esc fecha só a caixinha (sem fechar a janela da lista)
document.addEventListener("keydown", (e) => {
  const p = $("#dlgPop"); if (e.key !== "Escape" || !p || p.hidden) return;
  e.preventDefault(); e.stopPropagation(); const k = p.dataset.k; fecharPopLista(); $(`#dlgTabela [data-fmulti="${k}"], #dlgTabela [data-fdata="${k}"], #dlgTabela [data-ffaixa="${k}"]`)?.focus();
}, true);
// carregar mais 300
document.addEventListener("click", (e) => { if (e.target.closest?.("#dlgCarregarMais")) { dlg.limite = (dlg.limite || LIMITE_LISTA) + LIMITE_LISTA; renderSeletor(true); } });

// ============================== quadro "Classificações": listas grandes em abas, com todos os itens (sem "Outras")
// Todas as abas são desenhadas (as escondidas também): os filtros marcados nelas continuam valendo.
st.xpAba = "Classificação XP";
function quadroClassificacoes(listas, n) {
  const abas = listas.filter(([, m]) => m && m.size);
  if (!abas.some(([t]) => t === st.xpAba)) st.xpAba = abas[0]?.[0];
  const marcados = (t) => st.xpFiltros.get(t)?.size || 0;
  return `<section class="xp-card xp-classif" aria-label="Classificações">
    <div class="xp-classif-cab"><h3>Classificações</h3>
      <div class="xp-abas" role="tablist" aria-label="Classificações">${abas.map(([t, m]) => { const k = marcados(t), on = t === st.xpAba;
        return `<button type="button" role="tab" class="xp-aba" id="xpAba-${slug(t)}" aria-controls="xpPainel-${slug(t)}" aria-selected="${on}" tabindex="${on ? 0 : -1}" data-xpaba="${esc(t)}">${esc(t)} <small>${m.size}</small>${k ? ` <b class="xp-aba-n" title="${k} filtro${pl(k)} marcado${pl(k)}">${k}</b>` : ""}</button>`; }).join("")}</div>
      <span class="campo-lupa">${ico("busca")}<input type="search" id="xpClassBusca" placeholder="Procurar nesta aba…" aria-label="Procurar na aba de classificação" autocomplete="off" value="${esc(st.xpClassBusca || "")}"></span>
    </div>
    ${abas.map(([t, m]) => `<div role="tabpanel" id="xpPainel-${slug(t)}" aria-labelledby="xpAba-${slug(t)}"${t === st.xpAba ? "" : " hidden"}>
      ${cartaoBarras(t, m, n, { bloco: true, todos: true, colunas: 4, tituloOculto: true })}</div>`).join("")}
    <p class="nota" id="xpClassVazio" hidden>Nada encontrado nesta aba.</p>
  </section>`;
}
const slug = (t) => semAcento(t).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
function filtrarAbaClassif() {
  const q = semAcento($("#xpClassBusca")?.value || "").trim(), painel = $(`.xp-classif [role=tabpanel]:not([hidden])`); if (!painel) return;
  let vis = 0;
  for (const b of painel.querySelectorAll(".xp-barra")) { const ok = !q || semAcento(b.querySelector(".xb-rot").textContent).includes(q); b.hidden = !ok; vis += ok; }
  $("#xpClassVazio").hidden = vis > 0;
}
function trocarAbaClassif(t, foco = false) {
  st.xpAba = t;
  for (const b of $$(".xp-classif .xp-aba")) { const on = b.dataset.xpaba === t; b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; if (on && foco) b.focus(); }
  for (const p of $$(".xp-classif [role=tabpanel]")) p.hidden = p.id !== `xpPainel-${slug(t)}`;
  filtrarAbaClassif();
}
document.addEventListener("click", (e) => { const b = e.target.closest?.(".xp-classif .xp-aba"); if (b) trocarAbaClassif(b.dataset.xpaba); });
document.addEventListener("keydown", (e) => {                      // setas entre as abas
  const b = e.target.closest?.(".xp-classif .xp-aba"); if (!b || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
  const abas = $$(".xp-classif .xp-aba"), i = abas.indexOf(b);
  const j = e.key === "Home" ? 0 : e.key === "End" ? abas.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + abas.length) % abas.length;
  e.preventDefault(); trocarAbaClassif(abas[j].dataset.xpaba, true);
});
document.addEventListener("input", (e) => { if (e.target.id === "xpClassBusca") { st.xpClassBusca = e.target.value; filtrarAbaClassif(); } });