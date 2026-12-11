// HAGAV - espelho do ClickUp em Demandas.
//
// O ClickUp segue sendo onde a equipe trabalha. Aqui a gente:
// - le as tarefas do espaco "Clientes" e grava cada uma como demanda (production_jobs, origem 'clickup');
// - liga cada pasta do ClickUp a um cliente do painel (deals.clickup_folder_id) e da uma sigla (AL, MP...);
// - da a cada demanda um codigo (AL-03) que se repete no Drive, no Premiere e no Financeiro;
// - le os links do Drive da descricao (brutos, editados, entrega, referencias);
// - cria a pasta e a lista "Demandas" de um cliente novo;
// - recebe os avisos (webhook) do ClickUp para atualizar na hora.
//
// Token: variavel CLICKUP_API_TOKEN no Cloudflare Pages (token pessoal "pk_...").

import { firstEnvValue } from './admin-auth.js';

const CLICKUP_API = 'https://api.clickup.com/api/v2';
const ESTADO_CHAVE = 'clickup';
const LISTA_PADRAO = 'Demandas';
const TAREFAS_INICIAIS = [
  { name: '00 — Briefing e referências', markdown_content: '**Briefing:** \n\n**Referências:** \n\n**Tom de voz:** ' },
  { name: '00 — Upload de vídeos brutos', markdown_content: '**Pasta de brutos:** \n\n**Pasta de entrega:** ' },
];
const EVENTOS_WEBHOOK = [
  'taskCreated', 'taskUpdated', 'taskDeleted', 'taskMoved', 'taskStatusUpdated',
  'taskAssigneeUpdated', 'taskDueDateUpdated', 'taskPriorityUpdated',
];

export class ClickUpErro extends Error {
  constructor(status, code, details) {
    super(code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

// ---------------------------------------------------------------------------
// Texto
// ---------------------------------------------------------------------------

export function normalizar(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function limpo(valor, max = 240) {
  return String(valor ?? '')
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function dataIso(ms) {
  const numero = Number(ms);
  if (!Number.isFinite(numero) || numero <= 0) return null;
  const data = new Date(numero);
  return Number.isFinite(data.getTime()) ? data.toISOString() : null;
}

// ---------------------------------------------------------------------------
// Regras de leitura das tarefas
// ---------------------------------------------------------------------------

// Status de cada lista viram uma das etapas do painel. O status original do ClickUp continua visivel.
export function etapaDoStatus(nome, tipo) {
  const s = normalizar(nome);
  const t = normalizar(tipo);
  if (t === 'closed' || t === 'done') return 'entregue';
  if (/entreg|finaliz|conclu|complet/.test(s)) return 'entregue';
  if (/ajust|corre[cç]/.test(s)) return 'ajustes';
  if (s === 'aprovado' || s === 'aprovada') return 'aprovado';
  if (/aprova|revis/.test(s)) return 'revisao_cliente';
  if (/render|export/.test(s)) return 'renderizando';
  if (/produ|progress|edi[cç]|editand/.test(s)) return 'em_edicao';
  if (/bruto|materia|aguard/.test(s)) return 'aguardando_materiais';
  if (/bloq|travad|parad/.test(s)) return 'bloqueado';
  if (/to do|pendent|a fazer|fila|importante|backlog|novo|ideia/.test(s)) return 'pronto_preparar';
  if (t === 'open' || t === 'unstarted') return 'pronto_preparar';
  return 'em_edicao';
}

export function prioridadeDa(tarefa) {
  if (normalizar(tarefa?.status?.status) === 'importante') return 'alta';
  const p = normalizar(tarefa?.priority?.priority || tarefa?.priority);
  if (p === 'urgent' || p === 'high') return 'alta';
  if (p === 'low') return 'baixa';
  return 'media';
}

// "Anúncios Captação (7 vídeos) LEVA 01" -> 7; "Novas Versões Criativos 14 versões" -> 14.
export function quantidadeDa(nome, texto) {
  const doNome = String(nome || '').match(/(\d{1,3})\s*(v[ií]deos?|vers[oõ]es|vers[aã]o|cortes?|reels|pe[cç]as?)\b/i);
  if (doNome) return Number(doNome[1]);
  const doTexto = String(texto || '').match(/quantidade:?\**\s*:?\s*(\d{1,3})/i);
  return doTexto ? Number(doTexto[1]) : null;
}

// "Reels - MIND GAMES BLOCKADE" -> "Reels"; "Anúncio Sigrid (1 vídeo)" -> null.
export function servicoDa(nome) {
  const partes = String(nome || '').split(/\s+[-—–]\s+/);
  if (partes.length < 2) return null;
  const tipo = limpo(partes[0], 60);
  return tipo && tipo.length <= 30 ? tipo : null;
}

export function ehApoio(tarefa) {
  const nome = normalizar(tarefa?.name);
  const lista = normalizar(tarefa?.list?.name);
  if (/recurso|links/.test(lista)) return true;
  if (/^0{1,2}\s*[-—–.]/.test(nome) || /^00\b/.test(nome)) return true;
  if (/^(planilha|fotos?|pasta|drive|links?|materiais)\b/.test(nome)) return true;
  return /^[^\p{L}\p{N}]/u.test(String(tarefa?.name || '').trim());
}

function tipoDoRotulo(rotulo) {
  const r = normalizar(rotulo);
  if (/entrega/.test(r)) return 'entrega';
  if (/editad|finaliz|final\b/.test(r)) return 'editados';
  if (/bruto|arquivo|materia|upload|grava/.test(r)) return 'brutos';
  if (/refer|inspira|exemplo|perfume|produto/.test(r)) return 'referencia';
  return 'outro';
}

// Le os links da descricao em markdown, guardando o rotulo que vem antes ("Brutos — X:", "PASTA DE ENTREGA:").
export function linksDa(markdown) {
  const linhas = String(markdown || '').replace(/\\_/g, '_').split(/\r?\n/);
  const vistos = new Set();
  const links = [];
  let contexto = '';
  for (const linhaBruta of linhas) {
    const linha = linhaBruta.trim();
    if (!linha) continue;
    const rotuloDaLinha = linha.match(/^\**\s*([^*[\]():]{2,60}?)\s*:\s*\**/);
    if (rotuloDaLinha) contexto = limpo(rotuloDaLinha[1].replace(/\*/g, ''), 60);
    const achados = [];
    const md = /\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
    let m;
    let resto = linha;
    while ((m = md.exec(linha))) {
      achados.push({ texto: m[1], url: m[2] });
      resto = resto.replace(m[0], ' ');
    }
    const solto = /https?:\/\/[^\s)\]>]+/g;
    while ((m = solto.exec(resto))) achados.push({ texto: '', url: m[0] });
    for (const achado of achados) {
      const url = achado.url.replace(/[.,;]+$/, '');
      if (vistos.has(url) || url.length > 600) continue;
      vistos.add(url);
      const texto = limpo(achado.texto, 80);
      const textoEhUrl = /^https?:\/\//i.test(texto);
      const rotulo = [contexto, texto && !textoEhUrl && normalizar(texto) !== 'abrir pasta' ? texto : '']
        .filter(Boolean).join(' · ') || (url.includes('/folders/') ? 'Pasta' : 'Link');
      links.push({ rotulo: limpo(rotulo, 120), url, tipo: tipoDoRotulo(contexto || texto) });
      if (links.length >= 30) return links;
    }
  }
  return links;
}

function primeiroLink(links, tipos) {
  for (const tipo of tipos) {
    const pastas = links.filter((l) => l.tipo === tipo && l.url.includes('/folders/'));
    if (pastas.length) return pastas[0].url;
    const qualquer = links.find((l) => l.tipo === tipo);
    if (qualquer) return qualquer.url;
  }
  return null;
}

export function siglaDe(nome) {
  const palavras = normalizar(nome).replace(/[^a-z0-9 ]/g, ' ').split(' ').filter((p) => p && !['de', 'da', 'do', 'dos', 'das', 'e'].includes(p));
  if (!palavras.length) return 'CL';
  if (palavras.length === 1) return palavras[0].slice(0, 2).toUpperCase();
  return (palavras[0][0] + palavras[1][0]).toUpperCase();
}

function siglaValida(valor) {
  const sigla = String(valor || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return sigla.length >= 2 && sigla.length <= 4 ? sigla : '';
}

function numeroDoCodigo(codigo, sigla) {
  const m = String(codigo || '').match(/^([A-Z0-9]+)-(\d+)$/);
  return m && m[1] === sigla ? Number(m[2]) : 0;
}

// Liga pasta do ClickUp a cliente do painel: primeiro pelo vinculo salvo, depois pelo nome.
export function casarPastas(pastas, clientes) {
  const usados = new Set();
  const resultado = new Map();
  for (const pasta of pastas) {
    const ligado = clientes.find((c) => c.clickup_folder_id && String(c.clickup_folder_id) === String(pasta.id));
    if (ligado) {
      resultado.set(pasta.id, { deal: ligado, novo: false });
      usados.add(ligado.id);
    }
  }
  for (const pasta of pastas) {
    if (resultado.has(pasta.id)) continue;
    const alvo = normalizar(pasta.name);
    // Mesmo nome, ou um comeca com o outro ("Aldênia" e "Aldênia Souza").
    const candidatos = clientes.filter((c) => {
      if (usados.has(c.id) || c.clickup_folder_id) return false;
      const nome = normalizar(c.nome);
      if (!nome || !alvo) return false;
      return nome === alvo || nome.startsWith(`${alvo} `) || alvo.startsWith(`${nome} `);
    });
    if (candidatos.length === 1) {
      resultado.set(pasta.id, { deal: candidatos[0], novo: true });
      usados.add(candidatos[0].id);
    }
  }
  return resultado;
}

// Siglas sem repetir entre pastas.
export function siglasDasPastas(pastas, ligacoes, siglasExistentes = {}) {
  const usadas = new Set();
  const siglas = {};
  const ordem = [...pastas].sort((a, b) => Number(Boolean(siglasExistentes[b.id] || ligacoes.get(b.id)?.deal?.sigla)) - Number(Boolean(siglasExistentes[a.id] || ligacoes.get(a.id)?.deal?.sigla)));
  for (const pasta of ordem) {
    let sigla = siglaValida(ligacoes.get(pasta.id)?.deal?.sigla) || siglaValida(siglasExistentes[pasta.id]) || siglaDe(pasta.name);
    if (usadas.has(sigla)) {
      const letras = normalizar(pasta.name).replace(/[^a-z0-9]/g, '').toUpperCase();
      let alternativa = '';
      for (const letra of letras.slice(2)) {
        if (!usadas.has(sigla.slice(0, 2) + letra)) { alternativa = sigla.slice(0, 2) + letra; break; }
      }
      let n = 2;
      while (!alternativa) {
        if (!usadas.has(`${sigla}${n}`)) alternativa = `${sigla}${n}`;
        n += 1;
      }
      sigla = alternativa;
    }
    usadas.add(sigla);
    siglas[pasta.id] = sigla;
  }
  return siglas;
}

// Monta a linha de production_jobs a partir de uma tarefa. Todas as linhas tem as mesmas chaves
// (o upsert em lote do PostgREST exige isso).
export function linhaDaTarefa(tarefa, { pasta, deal, codigo }) {
  const markdown = tarefa.markdown_description || tarefa.text_content || tarefa.description || '';
  const links = linksDa(markdown);
  const status = etapaDoStatus(tarefa?.status?.status, tarefa?.status?.type);
  const entregue = status === 'entregue';
  const responsaveis = (tarefa.assignees || []).map((a) => limpo(a.username || a.email || '', 60)).filter(Boolean);
  return {
    origem: 'clickup',
    clickup_task_id: String(tarefa.id),
    clickup_url: tarefa.url || `https://app.clickup.com/t/${tarefa.id}`,
    clickup_list_id: tarefa.list?.id ? String(tarefa.list.id) : null,
    clickup_list_nome: tarefa.list?.name ? limpo(tarefa.list.name, 120) : null,
    clickup_folder_id: pasta?.id ? String(pasta.id) : null,
    clickup_status: limpo(tarefa?.status?.status, 60) || null,
    clickup_status_cor: /^#[0-9a-f]{3,8}$/i.test(tarefa?.status?.color || '') ? tarefa.status.color : null,
    clickup_criado_em: dataIso(tarefa.date_created),
    clickup_atualizado_em: dataIso(tarefa.date_updated),
    titulo: limpo(tarefa.name, 240) || 'Tarefa sem nome',
    cliente_nome: limpo(deal?.nome || pasta?.name || tarefa.list?.name || 'Cliente', 160),
    servico: servicoDa(tarefa.name),
    status,
    prioridade: prioridadeDa(tarefa),
    prazo_em: dataIso(tarefa.due_date),
    responsavel: responsaveis.join(', ') || null,
    quantidade: quantidadeDa(tarefa.name, markdown),
    links,
    descricao: String(markdown).slice(0, 6000) || null,
    pasta_materiais: primeiroLink(links, ['brutos']),
    pasta_entrega: primeiroLink(links, ['entrega', 'editados']),
    entregue_em: entregue ? dataIso(tarefa.date_done || tarefa.date_closed || tarefa.date_updated) : null,
    arquivado_em: null,
    apoio: ehApoio(tarefa),
    codigo: codigo || null,
    deal_id: deal?.id || null,
  };
}

// ---------------------------------------------------------------------------
// Acesso ao ClickUp e ao Supabase
// ---------------------------------------------------------------------------

export function tokenClickUp(env) {
  return firstEnvValue(env, ['CLICKUP_API_TOKEN', 'CLICKUP_TOKEN']);
}

export function criarClickUp(env) {
  const token = tokenClickUp(env);
  const base = (firstEnvValue(env, ['CLICKUP_API_BASE']) || CLICKUP_API).replace(/\/+$/, '');
  return async function clickup(caminho, { method = 'GET', body } = {}) {
    if (!token) throw new ClickUpErro(503, 'clickup_nao_configurado');
    const controle = new AbortController();
    const prazo = setTimeout(() => controle.abort(), 20000);
    let resposta;
    try {
      resposta = await fetch(`${base}${caminho}`, {
        method,
        headers: { authorization: token, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controle.signal,
      });
    } catch {
      throw new ClickUpErro(502, 'clickup_sem_resposta');
    } finally {
      clearTimeout(prazo);
    }
    const texto = await resposta.text();
    let dados = null;
    try { dados = texto ? JSON.parse(texto) : null; } catch { dados = null; }
    if (!resposta.ok) {
      if (resposta.status === 401) throw new ClickUpErro(502, 'clickup_token_invalido');
      if (resposta.status === 429) throw new ClickUpErro(429, 'clickup_limite');
      if (resposta.status === 404) throw new ClickUpErro(404, 'clickup_nao_encontrado');
      throw new ClickUpErro(502, 'clickup_erro', { status: resposta.status, codigo: dados?.ECODE || null });
    }
    return dados;
  };
}

export function criarBanco(config) {
  return async function sb(caminho, { method = 'GET', body, prefer } = {}) {
    const headers = {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
      'content-type': 'application/json; charset=utf-8',
    };
    if (prefer) headers.Prefer = prefer;
    const resposta = await fetch(`${config.url}/rest/v1/${caminho}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const texto = await resposta.text();
    let dados = null;
    try { dados = texto ? JSON.parse(texto) : null; } catch { dados = texto; }
    if (!resposta.ok) {
      const semMigracao = /integracoes_estado|clickup_folder_id|origem|apoio|sigla/.test(String(dados?.message || '')) && ['42P01', '42703', 'PGRST204', 'PGRST205'].includes(dados?.code);
      throw new ClickUpErro(semMigracao ? 503 : 502, semMigracao ? 'migracao_pendente' : 'banco_erro', { message: dados?.message || null, code: dados?.code || null });
    }
    return dados;
  };
}

export async function lerEstado(sb) {
  const linhas = await sb(`integracoes_estado?chave=eq.${ESTADO_CHAVE}&select=valor,atualizado_em`);
  return linhas?.[0]?.valor || {};
}

export async function gravarEstado(sb, valor) {
  await sb('integracoes_estado?on_conflict=chave', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: [{ chave: ESTADO_CHAVE, valor, atualizado_em: new Date().toISOString() }],
  });
}

// Equipe e espaco "Clientes" (guardados no estado depois da primeira vez).
export async function localizarEspaco(clickup, env, estado) {
  let equipe = firstEnvValue(env, ['CLICKUP_TEAM_ID']) || estado.team_id || '';
  if (!equipe) {
    const times = await clickup('/team');
    equipe = String(times?.teams?.[0]?.id || '');
  }
  if (!equipe) throw new ClickUpErro(502, 'clickup_sem_equipe');
  let espaco = firstEnvValue(env, ['CLICKUP_SPACE_ID']) || (estado.team_id === equipe ? estado.space_id : '') || '';
  if (!espaco) {
    const espacos = await clickup(`/team/${equipe}/space?archived=false`);
    const achado = (espacos?.spaces || []).find((s) => normalizar(s.name) === 'clientes');
    espaco = String(achado?.id || '');
  }
  if (!espaco) throw new ClickUpErro(404, 'clickup_sem_espaco_clientes');
  return { equipe: String(equipe), espaco: String(espaco) };
}

async function lerPastas(clickup, espaco) {
  const [pastas, soltas] = await Promise.all([
    clickup(`/space/${espaco}/folder?archived=false`),
    clickup(`/space/${espaco}/list?archived=false`),
  ]);
  const lista = (pastas?.folders || []).map((f) => ({ id: String(f.id), name: f.name, lists: (f.lists || []).map((l) => ({ id: String(l.id), name: l.name, statuses: l.statuses || null })) }));
  // Lista solta no espaco: tratada como um cliente com o nome da lista.
  for (const l of soltas?.lists || []) lista.push({ id: `lista-${l.id}`, name: l.name, lists: [{ id: String(l.id), name: l.name, statuses: l.statuses || null }], solta: true });
  return lista;
}

async function lerStatusDasListas(clickup, pastas) {
  const listas = {};
  for (const pasta of pastas) {
    for (const lista of pasta.lists) {
      let statuses = lista.statuses;
      if (!Array.isArray(statuses) || !statuses.length) {
        const detalhe = await clickup(`/list/${lista.id}`).catch(() => null);
        statuses = detalhe?.statuses || [];
      }
      listas[lista.id] = {
        nome: limpo(lista.name, 120),
        pasta: pasta.id,
        statuses: statuses.map((s) => ({ status: limpo(s.status, 60), cor: s.color || null, tipo: s.type || null }))
          .filter((s) => s.status),
      };
    }
  }
  return listas;
}

async function lerTarefas(clickup, equipe, espaco) {
  const todas = [];
  for (let pagina = 0; pagina < 30; pagina += 1) {
    const dados = await clickup(`/team/${equipe}/task?space_ids%5B%5D=${espaco}&include_closed=true&subtasks=true&include_markdown_description=true&page=${pagina}`);
    const tarefas = dados?.tasks || [];
    todas.push(...tarefas);
    if (dados?.last_page === true || tarefas.length < 100) return { tarefas: todas, completo: true };
  }
  return { tarefas: todas, completo: false };
}

function pastaDaTarefa(tarefa, pastasPorId, pastaPorLista) {
  const id = tarefa?.folder?.id && !tarefa.folder.hidden ? String(tarefa.folder.id) : null;
  if (id && pastasPorId.has(id)) return pastasPorId.get(id);
  return pastaPorLista.get(String(tarefa?.list?.id || '')) || (id ? { id, name: tarefa.folder.name } : null);
}

async function lerClientes(sb) {
  return sb('deals?select=id,nome,sigla,clickup_folder_id,status&or=(status.in.(aprovado,fechado),clickup_folder_id.not.is.null)&limit=1000');
}

async function lerCodigos(sb) {
  return sb('production_jobs?origem=eq.clickup&select=id,clickup_task_id,clickup_folder_id,codigo,status&limit=5000');
}

function proximoNumero(existentes, sigla) {
  return existentes.reduce((max, codigo) => Math.max(max, numeroDoCodigo(codigo, sigla)), 0) + 1;
}

async function upsertLinhas(sb, linhas) {
  for (let i = 0; i < linhas.length; i += 200) {
    await sb('production_jobs?on_conflict=clickup_task_id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: linhas.slice(i, i + 200),
    });
  }
}

// ---------------------------------------------------------------------------
// Sincronizar tudo
// ---------------------------------------------------------------------------

export async function sincronizarTudo({ env, sb }) {
  const clickup = criarClickUp(env);
  const estado = await lerEstado(sb);
  const { equipe, espaco } = await localizarEspaco(clickup, env, estado);
  const pastas = await lerPastas(clickup, espaco);
  const [listas, { tarefas, completo }, clientes, existentes] = await Promise.all([
    lerStatusDasListas(clickup, pastas),
    lerTarefas(clickup, equipe, espaco),
    lerClientes(sb),
    lerCodigos(sb),
  ]);

  const ligacoes = casarPastas(pastas.filter((p) => !p.solta), clientes || []);
  const siglasAntigas = Object.fromEntries((estado.pastas || []).map((p) => [p.id, p.sigla]));
  const siglas = siglasDasPastas(pastas, ligacoes, siglasAntigas);
  const pastasPorId = new Map(pastas.map((p) => [p.id, p]));
  const pastaPorLista = new Map(pastas.flatMap((p) => p.lists.map((l) => [l.id, p])));

  // Novos vinculos cliente <-> pasta achados pelo nome.
  for (const [pastaId, { deal, novo }] of ligacoes) {
    if (!novo) continue;
    await sb(`deals?id=eq.${deal.id}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: { clickup_folder_id: pastaId, sigla: deal.sigla || siglas[pastaId] },
    });
  }

  const codigoPorTarefa = new Map((existentes || []).map((j) => [String(j.clickup_task_id), j.codigo]));
  const codigosPorSigla = {};
  for (const j of existentes || []) {
    const sigla = String(j.codigo || '').split('-')[0];
    if (sigla) (codigosPorSigla[sigla] ||= []).push(j.codigo);
  }

  const ordenadas = [...tarefas].sort((a, b) => Number(a.date_created || 0) - Number(b.date_created || 0));
  const linhas = [];
  let novas = 0;
  for (const tarefa of ordenadas) {
    const pasta = pastaDaTarefa(tarefa, pastasPorId, pastaPorLista);
    const deal = pasta ? ligacoes.get(pasta.id)?.deal || null : null;
    let codigo = codigoPorTarefa.get(String(tarefa.id)) || null;
    if (!codigoPorTarefa.has(String(tarefa.id))) novas += 1;
    if (!codigo && pasta && !ehApoio(tarefa)) {
      const sigla = siglas[pasta.id] || siglaDe(pasta.name);
      const lista = (codigosPorSigla[sigla] ||= []);
      codigo = `${sigla}-${String(proximoNumero(lista, sigla)).padStart(2, '0')}`;
      lista.push(codigo);
    }
    linhas.push(linhaDaTarefa(tarefa, { pasta, deal, codigo }));
  }
  await upsertLinhas(sb, linhas);

  // Tarefas que sumiram do ClickUp (apagadas ou arquivadas) saem do quadro.
  let arquivadas = 0;
  if (completo) {
    const vivas = new Set(tarefas.map((t) => String(t.id)));
    const sumidas = (existentes || []).filter((j) => j.clickup_task_id && !vivas.has(String(j.clickup_task_id)) && j.status !== 'arquivado');
    for (let i = 0; i < sumidas.length; i += 100) {
      const ids = sumidas.slice(i, i + 100).map((j) => j.id).join(',');
      await sb(`production_jobs?id=in.(${ids})`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: { status: 'arquivado', arquivado_em: new Date().toISOString() },
      });
    }
    arquivadas = sumidas.length;
  }

  const agora = new Date().toISOString();
  const resumo = {
    tarefas: linhas.filter((l) => !l.apoio).length,
    apoio: linhas.filter((l) => l.apoio).length,
    novas,
    arquivadas,
    pastas: pastas.length,
    clientes_ligados: [...ligacoes.values()].length,
  };
  await gravarEstado(sb, {
    ...estado,
    team_id: equipe,
    space_id: espaco,
    ultima_sync: agora,
    resumo,
    listas,
    pastas: pastas.map((p) => ({
      id: p.id,
      nome: limpo(p.name, 120),
      sigla: siglas[p.id],
      deal_id: ligacoes.get(p.id)?.deal?.id || null,
      listas: p.lists.map((l) => l.id),
      solta: Boolean(p.solta),
    })),
  });
  return { ultima_sync: agora, resumo };
}

// ---------------------------------------------------------------------------
// Uma tarefa so (webhook ou mudanca de status pelo painel)
// ---------------------------------------------------------------------------

export async function sincronizarTarefa({ env, sb, taskId }) {
  const clickup = criarClickUp(env);
  const estado = await lerEstado(sb);
  let tarefa;
  try {
    tarefa = await clickup(`/task/${encodeURIComponent(taskId)}?include_markdown_description=true`);
  } catch (erro) {
    if (erro instanceof ClickUpErro && erro.code === 'clickup_nao_encontrado') return arquivarTarefa({ sb, taskId });
    throw erro;
  }
  if (estado.space_id && String(tarefa?.space?.id || '') !== String(estado.space_id)) {
    // Tarefa saiu do espaco Clientes (ou nunca esteve nele).
    await arquivarTarefa({ sb, taskId });
    return { ok: true, ignorada: true };
  }
  const pastas = estado.pastas || [];
  let pastaEstado = pastas.find((p) => p.id === String(tarefa?.folder?.id || ''))
    || pastas.find((p) => (p.listas || []).includes(String(tarefa?.list?.id || '')));
  const pasta = pastaEstado
    ? { id: pastaEstado.id, name: pastaEstado.nome }
    : (tarefa?.folder?.id && !tarefa.folder.hidden ? { id: String(tarefa.folder.id), name: tarefa.folder.name } : null);

  let deal = null;
  if (pasta) {
    const ligados = await sb(`deals?clickup_folder_id=eq.${encodeURIComponent(pasta.id)}&select=id,nome,sigla&limit=1`);
    deal = ligados?.[0] || null;
  }
  const existente = (await sb(`production_jobs?clickup_task_id=eq.${encodeURIComponent(String(tarefa.id))}&select=codigo&limit=1`))?.[0];
  let codigo = existente?.codigo || null;
  if (!codigo && pasta && !ehApoio(tarefa)) {
    const sigla = siglaValida(deal?.sigla) || pastaEstado?.sigla || siglaDe(pasta.name);
    const mesmos = await sb(`production_jobs?codigo=like.${encodeURIComponent(`${sigla}-*`)}&select=codigo&limit=5000`);
    codigo = `${sigla}-${String(proximoNumero((mesmos || []).map((m) => m.codigo), sigla)).padStart(2, '0')}`;
  }
  await upsertLinhas(sb, [linhaDaTarefa(tarefa, { pasta, deal, codigo })]);
  return { ok: true, tarefa: String(tarefa.id), codigo };
}

export async function arquivarTarefa({ sb, taskId }) {
  await sb(`production_jobs?clickup_task_id=eq.${encodeURIComponent(String(taskId))}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: { status: 'arquivado', arquivado_em: new Date().toISOString() },
  });
  return { ok: true, arquivada: String(taskId) };
}

export async function mudarStatus({ env, sb, taskId, status }) {
  const clickup = criarClickUp(env);
  const estado = await lerEstado(sb);
  const job = (await sb(`production_jobs?clickup_task_id=eq.${encodeURIComponent(String(taskId))}&select=clickup_list_id&limit=1`))?.[0];
  if (!job) throw new ClickUpErro(404, 'demanda_nao_encontrada');
  const permitidos = estado.listas?.[job.clickup_list_id]?.statuses?.map((s) => s.status) || [];
  if (permitidos.length && !permitidos.includes(status)) throw new ClickUpErro(400, 'status_invalido');
  await clickup(`/task/${encodeURIComponent(String(taskId))}`, { method: 'PUT', body: { status } });
  return sincronizarTarefa({ env, sb, taskId });
}

// ---------------------------------------------------------------------------
// Cliente novo no ClickUp, ou ligar a uma pasta que ja existe
// ---------------------------------------------------------------------------

export async function ligarCliente({ env, sb, dealId, pastaId, sigla, criar }) {
  const clickup = criarClickUp(env);
  const deal = (await sb(`deals?id=eq.${encodeURIComponent(dealId)}&select=id,nome,sigla,clickup_folder_id&limit=1`))?.[0];
  if (!deal) throw new ClickUpErro(404, 'cliente_nao_encontrado');
  const estado = await lerEstado(sb);
  const { equipe, espaco } = await localizarEspaco(clickup, env, estado);
  const siglaFinal = siglaValida(sigla) || siglaValida(deal.sigla) || siglaDe(deal.nome);
  const outrasSiglas = (estado.pastas || []).filter((p) => p.deal_id !== deal.id && p.id !== pastaId).map((p) => p.sigla);
  if (outrasSiglas.includes(siglaFinal)) throw new ClickUpErro(409, 'sigla_em_uso');

  let pasta = pastaId ? String(pastaId) : '';
  let criada = false;
  if (!pasta) {
    if (!criar) throw new ClickUpErro(400, 'pasta_obrigatoria');
    if (deal.clickup_folder_id) throw new ClickUpErro(409, 'cliente_ja_ligado');
    const nova = await clickup(`/space/${espaco}/folder`, { method: 'POST', body: { name: limpo(deal.nome, 100) } });
    pasta = String(nova?.id || '');
    if (!pasta) throw new ClickUpErro(502, 'clickup_erro');
    const modelo = firstEnvValue(env, ['CLICKUP_LIST_TEMPLATE_ID']);
    const lista = modelo
      ? await clickup(`/folder/${pasta}/list_template/${encodeURIComponent(modelo)}`, { method: 'POST', body: { name: LISTA_PADRAO } })
      : await clickup(`/folder/${pasta}/list`, { method: 'POST', body: { name: LISTA_PADRAO } });
    const listaId = String(lista?.id || lista?.list?.id || '');
    if (listaId) {
      for (const tarefa of TAREFAS_INICIAIS) {
        await clickup(`/list/${listaId}/task`, { method: 'POST', body: tarefa }).catch(() => null);
      }
    }
    criada = true;
  }

  await sb(`deals?clickup_folder_id=eq.${encodeURIComponent(pasta)}&id=neq.${deal.id}`, {
    method: 'PATCH', prefer: 'return=minimal', body: { clickup_folder_id: null },
  });
  await sb(`deals?id=eq.${deal.id}`, {
    method: 'PATCH', prefer: 'return=minimal', body: { clickup_folder_id: pasta, sigla: siglaFinal },
  });
  await gravarEstado(sb, {
    ...estado,
    team_id: equipe,
    space_id: espaco,
    pastas: (estado.pastas || []).map((p) => (p.id === pasta ? { ...p, sigla: siglaFinal, deal_id: deal.id } : p)),
  });
  const sync = await sincronizarTudo({ env, sb });
  return { ok: true, pasta, criada, sigla: siglaFinal, sync };
}

// ---------------------------------------------------------------------------
// Webhook
// ---------------------------------------------------------------------------

function hex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function assinaturaConfere(segredo, corpo, assinatura) {
  if (!segredo || !assinatura) return false;
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const esperado = hex(await crypto.subtle.sign('HMAC', chave, new TextEncoder().encode(corpo)));
  const recebido = String(assinatura).trim().toLowerCase();
  if (esperado.length !== recebido.length) return false;
  let diferenca = 0;
  for (let i = 0; i < esperado.length; i += 1) diferenca |= esperado.charCodeAt(i) ^ recebido.charCodeAt(i);
  return diferenca === 0;
}

export async function ativarWebhook({ env, sb, origem }) {
  const clickup = criarClickUp(env);
  const estado = await lerEstado(sb);
  const { equipe, espaco } = await localizarEspaco(clickup, env, estado);
  if (estado.webhook?.id) {
    await clickup(`/webhook/${encodeURIComponent(estado.webhook.id)}`, { method: 'DELETE' }).catch(() => null);
  }
  const criado = await clickup(`/team/${equipe}/webhook`, {
    method: 'POST',
    body: { endpoint: `${origem}/api/clickup/webhook`, events: EVENTOS_WEBHOOK, space_id: Number(espaco) },
  });
  const id = String(criado?.id || criado?.webhook?.id || '');
  const segredo = String(criado?.webhook?.secret || criado?.secret || '');
  if (!id || !segredo) throw new ClickUpErro(502, 'clickup_webhook_sem_segredo');
  await gravarEstado(sb, {
    ...estado,
    team_id: equipe,
    space_id: espaco,
    webhook: { id, secret: segredo, criado_em: new Date().toISOString(), ultimo_aviso: null },
  });
  return { ok: true, webhook: true };
}

export async function receberWebhook({ env, sb, corpo, assinatura }) {
  const estado = await lerEstado(sb);
  if (!(await assinaturaConfere(estado.webhook?.secret, corpo, assinatura))) {
    throw new ClickUpErro(401, 'assinatura_invalida');
  }
  let evento = {};
  try { evento = JSON.parse(corpo || '{}'); } catch { throw new ClickUpErro(400, 'json_invalido'); }
  if (String(evento.webhook_id || '') !== String(estado.webhook?.id || '')) throw new ClickUpErro(401, 'webhook_desconhecido');
  const taskId = evento.task_id ? String(evento.task_id) : '';
  let resultado = { ok: true, ignorado: true };
  if (taskId && /^task/.test(String(evento.event || ''))) {
    resultado = evento.event === 'taskDeleted'
      ? await arquivarTarefa({ sb, taskId })
      : await sincronizarTarefa({ env, sb, taskId });
  }
  await gravarEstado(sb, { ...(await lerEstado(sb)), webhook: { ...estado.webhook, ultimo_aviso: new Date().toISOString() } });
  return resultado;
}

// O que o painel pode ver do estado (nunca o segredo do webhook).
export function estadoPublico(estado, env) {
  return {
    configurado: Boolean(tokenClickUp(env)),
    team_id: estado.team_id || null,
    ultima_sync: estado.ultima_sync || null,
    resumo: estado.resumo || null,
    webhook: estado.webhook?.id ? { ativo: true, criado_em: estado.webhook.criado_em || null, ultimo_aviso: estado.webhook.ultimo_aviso || null } : { ativo: false },
    pastas: (estado.pastas || []).map((p) => ({ id: p.id, nome: p.nome, sigla: p.sigla, deal_id: p.deal_id || null, listas: p.listas || [], solta: Boolean(p.solta) })),
    listas: Object.fromEntries(Object.entries(estado.listas || {}).map(([id, l]) => [id, { nome: l.nome, pasta: l.pasta, statuses: l.statuses || [] }])),
  };
}
