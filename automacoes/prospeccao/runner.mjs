// Executor agendado da prospeccao HAGAV.
//
// Ele pesquisa resultados publicos via Tavily, deduplica pelo endpoint protegido
// do painel e cadastra apenas rascunhos. Nenhuma mensagem e enviada por este arquivo.
// Rode com RUN_PROSPECCAO=1, AUTOMATION_API_BASE, AUTOMATION_TOKEN e TAVILY_API_KEY.

const CADENCIAS_VALIDAS = [30, 120, 180];
const DEFAULT_CADENCE = 180;
const MAX_NEW_PROSPECTS = 5;
const MAX_QUERIES = 10;
const API_BASE = String(process.env.AUTOMATION_API_BASE || 'https://hagav.com.br/api/automacao').replace(/\/$/, '');

function secret(value) {
  return String(value || '').replace(/[\u0000-\u0020\u007f]/g, '');
}

const TOKEN = secret(process.env.AUTOMATION_TOKEN);
const TAVILY_KEY = secret(process.env.TAVILY_API_KEY);
const TIMEZONE = process.env.TZ || 'America/Sao_Paulo';

const QUERIES = [
  { fonte: 'threads', query: 'site:threads.net ("procuro editor" OR "preciso de editor" OR "indica editor") português' },
  { fonte: 'workana', query: 'site:workana.com ("edição de vídeo" OR "editor de vídeo" OR reels)' },
  { fonte: '99freelas', query: 'site:99freelas.com.br ("editor de vídeo" OR reels OR videomaker)' },
  { fonte: 'linkedin', query: 'site:linkedin.com/posts ("editor de vídeo" OR videomaker) (contratando OR "procuro editor" OR vaga)' },
  { fonte: 'google', query: '("agência de lançamento" OR "gestor de tráfego" OR coprodução) vídeo contato' },
  { fonte: 'google', query: '("aula gratuita" OR "lista de espera" OR mentoria) lançamento vídeo contato' },
  { fonte: 'instagram', query: 'site:instagram.com ("aula gratuita" OR "lista de espera" OR mentoria) Brasil' },
];

function text(value, max = 2000) {
  return String(value ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function isoDate(value) {
  const parsed = new Date(value || '');
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function fonteFor(url, fallback = 'google') {
  const host = hostOf(url);
  if (host.includes('threads.net')) return 'threads';
  if (host.includes('workana.com')) return 'workana';
  if (host.includes('99freelas.com.br')) return '99freelas';
  if (host.includes('linkedin.com')) return 'linkedin';
  if (host.includes('instagram.com')) return 'instagram';
  if (host.includes('facebook.com')) return 'meta_ads';
  return fallback;
}

function extractEmail(value) {
  return String(value || '').match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]?.toLowerCase() || '';
}

function extractInstagram(value) {
  const match = String(value || '').match(/instagram\.com\/([a-z0-9._]+)/i);
  return match?.[1]?.replace(/[./]+$/, '') || '';
}

function scoreResult(result, query) {
  const haystack = `${result?.title || ''} ${result?.content || ''} ${query || ''}`.toLowerCase();
  const reasons = [];
  let score = 0;
  if (/editor|edição|edicao|videomaker|reels|vídeo|video/.test(haystack)) {
    score += 20;
    reasons.push('sinal de demanda por vídeo');
  }
  if (/procuro|preciso|contratando|vaga|freela|orçamento|orcamento/.test(haystack)) {
    score += 20;
    reasons.push('sinal de contratação');
  }
  if (/agência|agencia|gestor de tráfego|gestor de trafego|coprodução|coproducao|lançamento|lancamento/.test(haystack)) {
    score += 15;
    reasons.push('atende clientes ou lançamentos');
  }
  if (/aula gratuita|lista de espera|mentoria|imersão|imersao|masterclass/.test(haystack)) {
    score += 15;
    reasons.push('sinal de oferta/captação');
  }
  const email = extractEmail(result?.content);
  if (email) {
    score += 10;
    reasons.push('contato profissional público encontrado');
  }
  if (result?.published_date) {
    score += 5;
    reasons.push('resultado com data pública');
  }
  if (/r\$\s?(?:[0-9]{1,2}|[0-2][0-9]{2})\b/.test(haystack) && /vídeo|video|reels/.test(haystack)) score -= 20;
  return { score: Math.max(0, Math.min(100, score)), reasons, email };
}

function candidateFromResult(result, queryInfo) {
  const url = String(result?.url || '').trim();
  const host = hostOf(url);
  if (!url || !host) return null;
  const sourceText = text(result?.content || result?.title, 500);
  const scored = scoreResult(result, queryInfo.query);
  if (scored.score < 55) return null;
  const title = text(result?.title || host, 160)
    .replace(/\s+[|–—-]\s+(LinkedIn|Instagram|Threads|Workana|99Freelas).*$/i, '')
    .trim();
  const email = scored.email;
  const instagram = extractInstagram(url);
  const nome = title || host;
  const fonte = fonteFor(url, queryInfo.fonte);
  const mensagens = email ? [{
    canal: 'email',
    etapa: 1,
    assunto: 'Uma ideia para seus vídeos',
    corpo: `Olá, ${nome}. Vi que vocês estão movimentando conteúdo e captação. A HAGAV ajuda operações como a sua com edição de vídeos e criativos prontos para publicar. Posso te mostrar como funcionamos?`,
    status: 'rascunho',
  }] : [];
  return {
    nome,
    empresa: nome,
    perfil: /agência|agencia|gestor|coprodução|coproducao/.test(sourceText.toLowerCase()) ? 'agência' : 'empresa',
    nicho: 'negócios que vendem com vídeo',
    email: email || undefined,
    instagram: instagram || undefined,
    site: host,
    fonte,
    fonte_url: url,
    score: scored.score,
    score_motivos: scored.reasons.join('; '),
    momento: /lista de espera|aula gratuita|masterclass|imersão|imersao/.test(sourceText.toLowerCase()) ? 'captacao' : 'sem_sinal',
    sinais: {
      como_achei: `Resultado público encontrado pela busca ${queryInfo.fonte}.`,
      busca: queryInfo.query,
      evidencia: sourceText.slice(0, 280),
      publicado_em: result?.published_date || null,
    },
    resumo: `${text(result?.content || result?.title, 700)} Fonte consultada: ${fonte}.`,
    canal: email ? 'email' : 'outro',
    mensagens,
  };
}

function localHour(date = new Date()) {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: TIMEZONE, hour: '2-digit', hour12: false }).format(date));
}

function cadenceFrom(row) {
  const value = Number(row?.metricas?.cadencia_minutos);
  return CADENCIAS_VALIDAS.includes(value) ? value : DEFAULT_CADENCE;
}

async function api(path, { method = 'GET', body } = {}) {
  if (!TOKEN) throw new Error('AUTOMATION_TOKEN ausente');
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = {}; }
  if (!response.ok || data.ok === false) throw new Error(data.error || `api_${response.status}`);
  return data;
}

async function searchTavily(query) {
  if (!TAVILY_KEY) throw new Error('TAVILY_API_KEY ausente');
  const response = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ api_key: TAVILY_KEY, query, topic: 'general', search_depth: 'advanced', max_results: 5, include_answer: false, include_raw_content: false }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`tavily_${response.status}`);
  return Array.isArray(data.results) ? data.results : [];
}

async function closeRun(id, status, resumo, metricas, erro = null) {
  return api(`/execucoes/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status, resumo: text(resumo, 4000), metricas, erro } });
}

export { cadenceFrom, candidateFromResult, fonteFor, scoreResult };

export async function runProspeccao({ force = false } = {}) {
  const [recent, configData, requests] = await Promise.all([
    api('/execucoes?tipo=prospeccao&limite=5'),
    api('/execucoes?tipo=prospeccao_config&limite=1'),
    api('/execucoes?tipo=prospeccao_request&limite=1'),
  ]);
  const lastRun = recent.execucoes?.find((row) => row.tipo === 'prospeccao') || null;
  const request = requests.execucoes?.[0] || null;
  const cadence = cadenceFrom(configData.execucoes?.[0]);
  const lastStarted = lastRun?.iniciado_em ? new Date(lastRun.iniciado_em).getTime() : 0;
  const requestedAt = request?.iniciado_em ? new Date(request.iniciado_em).getTime() : 0;
  const requestedNow = requestedAt > lastStarted;
  const elapsed = Date.now() - lastStarted;

  if (!force && !requestedNow && lastStarted && elapsed < cadence * 60 * 1000) {
    return { skipped: true, reason: `cadencia_${cadence}m` };
  }
  if (!force && !requestedNow && (localHour() < 8 || localHour() >= 23)) {
    return { skipped: true, reason: 'fora_do_horario' };
  }

  const startedAt = new Date().toISOString();
  const started = await api('/execucoes', { method: 'POST', body: { tipo: 'prospeccao', status: 'rodando', resumo: 'Rodada iniciada pelo executor agendado.' } });
  const runId = started.execucao?.id;
  const metricas = { cadencia_minutos: cadence, fontes: [], bloqueadas: [], pesquisas: 0, resultados: 0, novos: 0, mensagens_rascunho: 0 };
  try {
    if (!TAVILY_KEY) {
      metricas.bloqueadas.push('provedor de busca: TAVILY_API_KEY ausente');
      await closeRun(runId, 'parcial', 'Executor conectado, mas falta configurar o provedor de pesquisa. Nenhuma fonte foi consultada.', metricas, 'TAVILY_API_KEY ausente');
      return { skipped: false, parcial: true, reason: 'TAVILY_API_KEY ausente' };
    }

    const recados = await api(`/execucoes?tipo=chat_prospeccao&desde=${encodeURIComponent(lastRun?.iniciado_em || startedAt)}&limite=20`);
    const preferencias = (recados.execucoes || [])
      .filter((row) => row.metricas?.autor === 'equipe')
      .map((row) => text(row.resumo, 300))
      .join(' | ');
    const queries = preferencias ? QUERIES.map((item) => ({ ...item, query: `${item.query} ${preferencias.slice(0, 250)}` })) : QUERIES;
    const unique = new Map();
    for (const queryInfo of queries.slice(0, MAX_QUERIES)) {
      metricas.pesquisas += 1;
      try {
        const results = await searchTavily(queryInfo.query);
        metricas.fontes.push(queryInfo.fonte);
        results.forEach((result) => {
          if (result?.url && !unique.has(result.url)) unique.set(result.url, { result, queryInfo });
        });
      } catch (error) {
        metricas.bloqueadas.push(`${queryInfo.fonte}: ${error.message}`);
      }
    }

    const candidatos = [...unique.values()]
      .map(({ result, queryInfo }) => candidateFromResult(result, queryInfo))
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_NEW_PROSPECTS);
    metricas.resultados = unique.size;
    if (candidatos.length) {
      const inserted = await api('/prospects', { method: 'POST', body: { prospects: candidatos } });
      metricas.novos = inserted.inseridos?.length || 0;
      metricas.mensagens_rascunho = inserted.mensagens_agendadas || 0;
      if (metricas.novos) {
        await api('/notificacoes', { method: 'POST', body: {
          tipo: 'info',
          titulo: `${metricas.novos} nova(s) oportunidade(s) para aprovar`,
          corpo: 'A rodada cadastrou apenas rascunhos. Revise em Prospecção > Para aprovar.',
          link: '/admin/prospeccao',
        } });
      }
    }
    const status = metricas.bloqueadas.length ? 'parcial' : 'ok';
    const resumo = `Rodada: consultei ${[...new Set(metricas.fontes)].join(', ') || 'nenhuma fonte'}; ${metricas.novos} oportunidade(s) nova(s) em Para aprovar. ${metricas.bloqueadas.length ? `Bloqueios: ${metricas.bloqueadas.slice(0, 2).join(' | ')}` : 'Nenhum bloqueio registrado.'}`;
    await closeRun(runId, status, resumo, metricas, metricas.bloqueadas.length ? metricas.bloqueadas.join(' | ') : null);
    return { skipped: false, status, metricas };
  } catch (error) {
    await closeRun(runId, 'erro', `Rodada interrompida: ${error.message}`, metricas, error.message).catch(() => null);
    throw error;
  }
}

if (process.env.RUN_PROSPECCAO === '1') {
  runProspeccao({ force: process.env.FORCE_PROSPECCAO === 'true' })
    .then((result) => { console.log(JSON.stringify(result)); })
    .catch((error) => { console.error(error); process.exitCode = 1; });
}
