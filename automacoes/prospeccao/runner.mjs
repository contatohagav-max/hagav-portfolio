// Executor agendado da prospeccao HAGAV.
// Pesquisa paginas publicas via Tavily e grava apenas oportunidades e rascunhos.
// Nenhuma mensagem e enviada por este arquivo.

const CADENCIAS_VALIDAS = [30, 120, 180];
const DEFAULT_CADENCE = 180;
const MAX_NEW_PER_NICHE = 15;
const MAX_QUERIES = 10;
const MAX_RESULTS_PER_QUERY = 15;
const MIN_PROSPECT_SCORE = 35;
const API_BASE = String(process.env.AUTOMATION_API_BASE || 'https://hagav.com.br/api/automacao').replace(/\/$/, '');

function secret(value) {
  return String(value || '').replace(/[\u0000-\u0020\u007f]/g, '');
}

const TOKEN = secret(process.env.AUTOMATION_TOKEN);
const TAVILY_KEY = secret(process.env.TAVILY_API_KEY);
const TIMEZONE = process.env.TZ || 'America/Sao_Paulo';

const NICHE_SEARCHES = [
  { nicho: 'Infoprodutores e mentores', terms: 'curso online mentoria infoproduto lancamento', instagram: '"aula gratuita" OR "link na bio" OR "inscreva-se"' },
  { nicho: 'Medicina e saúde', terms: 'medico clinica saude especialista', instagram: 'consulta OR clinica OR especialista' },
  { nicho: 'Psicologia', terms: 'psicologo psicologa terapia saude mental', instagram: 'terapia OR psicologia OR atendimento' },
  { nicho: 'Advocacia', terms: 'advogado advogada escritorio advocacia', instagram: 'direito OR advocacia OR consultoria' },
  { nicho: 'Idiomas e educação', terms: 'professor ingles espanhol curso idioma', instagram: 'ingles OR espanhol OR aulas' },
  { nicho: 'Beleza e perfumaria', terms: 'beleza cosmeticos perfume loja marca', instagram: 'beleza OR perfume OR cosmeticos' },
  { nicho: 'Fitness e nutrição', terms: 'personal trainer nutricionista academia', instagram: 'treino OR nutricao OR consultoria' },
  { nicho: 'Gastronomia e negócios locais', terms: 'restaurante gastronomia chef confeitaria', instagram: 'cardapio OR encomendas OR restaurante' },
];

const EXTRA_SEARCHES = [
  { fonte: 'meta_ads', query: 'site:facebook.com/ads/library curso mentoria Brasil anuncios ativos', nicho: 'Infoprodutores e mentores' },
  { fonte: 'youtube', query: 'site:youtube.com/@ curso online mentoria Brasil canal', nicho: 'Infoprodutores e mentores' },
  { fonte: 'threads', query: 'site:threads.net curso mentoria lancamento criador Brasil', nicho: 'Infoprodutores e mentores' },
  { fonte: 'workana', query: 'site:workana.com/job "edicao de video" OR "editor de video" Brasil', nicho: 'Demanda ativa por edicao' },
  { fonte: '99freelas', query: 'site:99freelas.com.br/project "edicao de video" OR "editor de video"', nicho: 'Demanda ativa por edicao' },
  { fonte: 'linkedin', query: 'site:linkedin.com/posts "editor de video" contratando Brasil', nicho: 'Demanda ativa por edicao' },
  { fonte: 'linkedin', query: 'site:linkedin.com/in professor curso online mentor Brasil criador', nicho: 'Infoprodutores e mentores' },
  { fonte: 'web', query: 'site:reddit.com ("editor de video" OR "edicao de video") Brasil contratar OR indicacao', nicho: 'Demanda ativa por edicao' },
  { fonte: 'marketplaces', query: 'site:hotmart.com OR site:kiwify.com.br curso online mentoria Brasil produtor', nicho: 'Infoprodutores e mentores' },
  { fonte: 'web', query: 'site:tiktok.com/@ curso mentoria Brasil criador profissional', nicho: 'Criadores e especialistas' },
  { fonte: 'facebook', query: 'site:facebook.com curso mentoria "inscricoes abertas" Brasil Instagram', nicho: 'Infoprodutores e mentores' },
  { fonte: 'web', query: 'curso online "lista de espera" OR "inscricoes abertas" Instagram Brasil', nicho: 'Infoprodutores e mentores' },
  { fonte: 'web', query: 'criador de conteudo profissional Instagram Brasil curso consultoria', nicho: 'Criadores e especialistas' },
  { fonte: 'youtube', query: 'canal brasileiro lancamento curso online Instagram produtor', nicho: 'Infoprodutores e mentores' },
  { fonte: 'web', query: 'site:instagram.com "contrate" editor video OR reels Brasil', nicho: 'Demanda ativa por edicao' },
  { fonte: 'web', query: 'site:google.com/maps clinica psicologia advogado restaurante Instagram Brasil', nicho: 'Negocios locais' },
  { fonte: 'web', query: 'forum Brasil empreendedor procura editor de video reels contratacao', nicho: 'Demanda ativa por edicao' },
];

const RESERVED_INSTAGRAM_PATHS = new Set([
  'p', 'reel', 'reels', 'stories', 'explore', 'accounts', 'about', 'direct', 'tv', 'share', 'developer',
]);
const NON_BUSINESS_HOSTS = /(^|\.)(instagram\.com|threads\.net|threads\.com|facebook\.com|fb\.com|linkedin\.com|youtube\.com|youtu\.be|tiktok\.com|x\.com|twitter\.com|google\.com|workana\.com|99freelas\.com\.br|hotmart\.com|kiwify\.com|eduzz\.com|linktr\.ee)$/i;

function text(value, max = 2000) {
  return String(value ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function normalizeSearchText(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function canonicalUrl(value) {
  try {
    const url = new URL(String(value || ''));
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    url.hash = '';
    url.search = '';
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, '');
    url.pathname = url.pathname.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/';
    return url.toString();
  } catch {
    return '';
  }
}

function fonteFor(url, fallback = 'web') {
  const host = hostOf(url);
  if (host.includes('threads.net') || host.includes('threads.com')) return 'threads';
  if (host.includes('reddit.com')) return 'reddit';
  if (host.includes('workana.com')) return 'workana';
  if (host.includes('99freelas.com.br')) return '99freelas';
  if (host.includes('linkedin.com')) return 'linkedin';
  if (host.includes('instagram.com')) return 'instagram';
  if (host.includes('facebook.com') && /ads\/library/i.test(String(url))) return 'meta_ads';
  if (host.includes('facebook.com')) return 'facebook';
  if (host.includes('youtube.com') || host.includes('youtu.be')) return 'youtube';
  if (host.includes('tiktok.com')) return 'tiktok';
  if (host.includes('hotmart.com') || host.includes('kiwify.com') || host.includes('eduzz.com')) return 'marketplaces';
  return fallback;
}

function extractEmail(value) {
  return String(value || '').match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]?.toLowerCase() || '';
}

function extractInstagram(value) {
  const input = String(value || '');
  const urls = input.match(/https?:\/\/(?:www\.)?instagram\.com\/[a-z0-9._%/?#=-]+/ig) || [];
  for (const candidate of urls) {
    try {
      const first = new URL(candidate).pathname.split('/').filter(Boolean)[0]?.toLowerCase() || '';
      if (/^[a-z0-9._]{2,30}$/.test(first) && !RESERVED_INSTAGRAM_PATHS.has(first)) return first;
    } catch { /* Ignore malformed links in snippets. */ }
  }
  return '';
}

function extractWhatsapp(value) {
  const input = String(value || '');
  const labeled = input.match(/(?:whats\s?app|wa\.me|telefone|contato)[^\d]{0,32}(\+?\s?(?:55\s?)?\(?\d{2}\)?[\s.-]?\d{4,5}[\s.-]?\d{4})/i);
  if (!labeled) return '';
  let digits = labeled[1].replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
  return digits.length >= 12 && digits.length <= 13 ? digits : '';
}

function extractFollowers(value) {
  const match = String(value || '').match(/([\d.,]+)\s*(milhoes?|mi|m|mil|k)?\s*(?:de\s*)?(?:seguidores|followers)/i);
  if (!match) return null;
  const raw = Number(match[1].replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(raw)) return null;
  const unit = String(match[2] || '').toLowerCase();
  const multiplier = /milhao|mi|m$/.test(unit) ? 1_000_000 : (/mil|k/.test(unit) ? 1_000 : 1);
  return Math.round(raw * multiplier);
}

function extractWebsite(result) {
  const host = hostOf(result?.url);
  return host && !NON_BUSINESS_HOSTS.test(host) ? host : '';
}

function sourceEvidence(result) {
  return normalizeSearchText(text(`${result?.title || ''} ${result?.content || ''} ${result?.raw_content || ''}`, 12000));
}

function scoreResult(result, learning = {}) {
  const haystack = sourceEvidence(result);
  const reasons = [];
  let score = 0;
  const signals = {
    creator: /criador|criadora|criador de conteudo|criadora de conteudo|influenciador|influenciadora|youtube|reels|canal|podcast|video|videoaula/.test(haystack),
    offer: /curso|mentoria|consultoria|treinamento|inscricao|matricula|produto digital|infoproduto|agende|agenda|clinica|loja|aulas|programa|encomendas/.test(haystack),
    acquisition: /lancamento|lista de espera|aula gratuita|webinar|masterclass|link na bio|inscreva|captacao|trafego|anuncio|meta ads|vagas abertas|turma aberta/.test(haystack),
    activeDemand: /procuro editor|preciso de editor|contratando editor|vaga para editor|edicao de video|editor de video|edicao de reels/.test(haystack),
    professional: /medico|medica|psicologo|psicologa|advogado|advogada|professor|professora|nutricionista|personal trainer|dentista|especialista/.test(haystack),
  };
  if (signals.creator) { score += 18; reasons.push('presenca de conteudo em video'); }
  if (signals.offer) { score += 22; reasons.push('sinal de oferta ou servico comercial'); }
  if (signals.acquisition) { score += 18; reasons.push('sinal de captacao, turma ou campanha'); }
  if (signals.activeDemand) { score += 30; reasons.push('demanda publica por edicao de video'); }
  if (signals.professional) { score += 10; reasons.push('atividade profissional identificavel'); }
  if (extractInstagram(`${result?.url || ''} ${result?.content || ''}`)) { score += 15; reasons.push('perfil publico do Instagram identificado'); }
  const email = extractEmail(`${result?.content || ''} ${result?.raw_content || ''}`);
  const website = extractWebsite(result);
  const followers = extractFollowers(haystack);
  if (email || website) { score += 8; reasons.push('rota publica de contato ou site'); }
  if (result?.published_date) { score += 4; reasons.push('resultado com data publica'); }
  const coreSignals = Number(signals.creator) + Number(signals.offer) + Number(signals.acquisition);
  const socialProfile = Boolean(extractInstagram(`${result?.url || ''} ${result?.content || ''}`));
  if (coreSignals >= 2 || signals.activeDemand) score += 10;
  else if (signals.professional && (signals.offer || signals.acquisition) && socialProfile) score += 5;
  else score = Math.min(score, 30);
  const rejectionCounts = learning.rejectionCounts || {};
  if (rejectionCounts['Já tem editor ou agência'] && /ja tem editor|editor interno|equipe interna de edicao|ja trabalha com agencia/i.test(haystack)) {
    score -= 25;
    reasons.push('ajustado por rejeicoes anteriores: estrutura de edicao ja existe');
  }
  if (rejectionCounts['Grande demais'] && followers && followers > 1_000_000) {
    score -= 15;
    reasons.push('ajustado por rejeicoes anteriores: audiencia muito grande');
  }
  if (rejectionCounts['Momento errado'] && !signals.acquisition && !signals.activeDemand) {
    score -= 10;
    reasons.push('ajustado por rejeicoes anteriores: sem sinal de momento de compra');
  }
  if (Array.isArray(learning.preferredNiches) && learning.preferredNiches.some((niche) => haystack.includes(normalizeSearchText(niche)))) {
    score += 5;
    reasons.push('nicho semelhante a oportunidades que avancaram');
  }
  return { score: Math.max(0, Math.min(100, score)), reasons, email, website, followers, signals };
}

function inferNiche(value, fallback = 'Criadores e especialistas') {
  const haystack = normalizeSearchText(value);
  if (/psicolog|terapia|saude mental/.test(haystack)) return 'Psicologia';
  if (/medic|clinica|dentista|saude|hospital/.test(haystack)) return 'Medicina e saúde';
  if (/advog|advocacia|direito|juridic/.test(haystack)) return 'Advocacia';
  if (/idioma|ingles|espanhol|frances|professor|aulas/.test(haystack)) return 'Idiomas e educação';
  if (/perfume|beleza|cosmet|estetica|skincare/.test(haystack)) return 'Beleza e perfumaria';
  if (/personal trainer|fitness|academia|nutricion|treino/.test(haystack)) return 'Fitness e nutrição';
  if (/restaurante|gastronomia|chef|confeitaria|cardapio/.test(haystack)) return 'Gastronomia e negócios locais';
  if (/curso|mentoria|infoproduto|lancamento|coprodu|webinar/.test(haystack)) return 'Infoprodutores e mentores';
  return fallback || 'Criadores e especialistas';
}

function buildManualMessage({ nome, nicho, signals }) {
  if (signals.activeDemand) {
    return `Olá, ${nome}! Vi sua publicação procurando apoio com edição de vídeo. Somos a HAGAV Studio e trabalhamos com Reels, cortes e criativos, com valores normalmente entre R$ 30 e R$ 120 por vídeo conforme a complexidade. Ainda está buscando um parceiro para esse projeto?`;
  }
  const contexto = signals.acquisition
    ? 'Vi sinais públicos de divulgação de oferta, turma ou captação de audiência.'
    : signals.offer
      ? `Vi que você apresenta produtos ou serviços na área de ${nicho.toLowerCase()}.`
      : `Encontrei sua página pública na área de ${nicho.toLowerCase()}.`;
  return `Olá, ${nome}! ${contexto} A HAGAV Studio ajuda profissionais e marcas com edição de Reels, cortes e criativos, normalmente entre R$ 30 e R$ 120 por vídeo conforme a complexidade. Faz sentido eu te enviar alguns exemplos do nosso trabalho?`;
}

function candidateFromResult(result, queryInfo, learning = {}) {
  const url = canonicalUrl(result?.url);
  const host = hostOf(url);
  if (!url || !host) return null;
  const sourceText = text(`${result?.title || ''} ${result?.content || ''} ${result?.raw_content || ''}`, 700);
  const scored = scoreResult(result, learning);
  if (scored.score < MIN_PROSPECT_SCORE) return null;
  const instagram = extractInstagram(`${url} ${result?.content || ''} ${result?.raw_content || ''}`);
  const whatsapp = extractWhatsapp(`${result?.content || ''} ${result?.raw_content || ''}`);
  const genericTitle = /^(instagram|facebook|threads|youtube|linkedin|perfil|pagina|página)(\s*[·|–—-].*)?$/i;
  const title = text(result?.title || '', 160)
    .replace(/\s+[|–—-]\s+(LinkedIn|Instagram|Threads|Workana|99Freelas|YouTube).*$/i, '')
    .trim();
  const nome = (!title || genericTitle.test(title)) ? (instagram ? `@${instagram}` : host) : title;
  const nicheText = `${sourceText} ${queryInfo?.nicho || ''}`;
  const nicho = inferNiche(sourceText, queryInfo?.nicho);
  const fonte = fonteFor(url, queryInfo?.fonte || 'web');
  const mensagens = [{
    canal: instagram ? 'instagram' : 'outro',
    etapa: 1,
    assunto: null,
    corpo: buildManualMessage({ nome, nicho, signals: scored.signals }),
    status: 'rascunho',
  }];
  const evidence = text(result?.content || result?.raw_content || result?.title, 280);
  return {
    nome,
    empresa: nome,
    perfil: scored.signals.professional ? 'especialista' : (scored.signals.creator ? 'criador' : 'empresa'),
    nicho: inferNiche(nicheText, nicho),
    email: scored.email || undefined,
    whatsapp: whatsapp || undefined,
    instagram: instagram || undefined,
    seguidores: scored.followers || undefined,
    site: scored.website || undefined,
    fonte,
    fonte_url: url,
    score: scored.score,
    score_motivos: scored.reasons.join('; '),
    momento: scored.signals.activeDemand ? 'demanda_ativa' : (scored.signals.acquisition ? 'captacao' : 'sem_sinal'),
    sinais: {
      como_achei: `Resultado publico encontrado pela busca ${queryInfo?.fonte || 'web'}.`,
      busca: queryInfo?.query || '',
      evidencia: evidence,
      publicado_em: result?.published_date || null,
      sinais_comerciais: scored.signals,
      identidade_por_url: !instagram && !scored.email && !scored.website ? true : undefined,
    },
    resumo: `${evidence}${evidence ? ' ' : ''}Sinal de adequacao: ${scored.reasons.join(', ')}.`,
    canal: instagram ? 'instagram' : 'outro',
    mensagens,
  };
}

function buildQueryPlan(roundNumber = 1, customInstruction = '') {
  const round = Math.max(1, Number(roundNumber) || 1);
  const variant = (round - 1) % 2;
  const nicheQueries = NICHE_SEARCHES.map((item) => ({
    fonte: variant === 0 ? 'instagram' : 'web',
    nicho: item.nicho,
    query: variant === 0
      ? `site:instagram.com (${item.terms}) (${item.instagram}) Brasil`
      : `(${item.terms}) (${item.instagram}) Instagram Brasil perfil profissional`,
  }));
  const start = ((round - 1) * 2) % EXTRA_SEARCHES.length;
  const extras = [0, 1].map((offset) => EXTRA_SEARCHES[(start + offset) % EXTRA_SEARCHES.length]);
  const plan = [...nicheQueries, ...extras];
  const instruction = text(customInstruction, 180);
  if (instruction) {
    plan[plan.length - 1] = {
      fonte: 'web',
      nicho: 'Pesquisa solicitada',
      query: `${instruction} Brasil Instagram perfil profissional`,
      custom: true,
    };
  }
  return plan.slice(0, MAX_QUERIES);
}

function applyNicheQuota(candidates, perNiche = MAX_NEW_PER_NICHE) {
  const counts = new Map();
  return candidates.filter((candidate) => {
    const niche = candidate.nicho || 'Outros';
    const count = counts.get(niche) || 0;
    if (count >= perNiche) return false;
    counts.set(niche, count + 1);
    return true;
  });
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
    body: JSON.stringify({
      api_key: TAVILY_KEY,
      query,
      topic: 'general',
      search_depth: 'advanced',
      max_results: MAX_RESULTS_PER_QUERY,
      include_answer: false,
      include_raw_content: true,
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`tavily_${response.status}`);
  return Array.isArray(data.results) ? data.results : [];
}

async function closeRun(id, status, resumo, metricas, erro = null) {
  return api(`/execucoes/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status, resumo: text(resumo, 4000), metricas, erro } });
}

export {
  applyNicheQuota,
  buildQueryPlan,
  cadenceFrom,
  candidateFromResult,
  extractInstagram,
  extractWhatsapp,
  fonteFor,
  extractFollowers,
  scoreResult,
};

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
  const started = await api('/execucoes', { method: 'POST', body: { tipo: 'prospeccao', status: 'rodando', resumo: 'Rodada de pesquisa publica iniciada.' } });
  const runId = started.execucao?.id;
  const roundNumber = Number(lastRun?.metricas?.numero_rodada || 0) + 1;
  const metricas = {
    numero_rodada: roundNumber,
    cadencia_minutos: cadence,
    fontes: [],
    bloqueadas: [],
    pesquisas: 0,
    resultados: 0,
    candidatos_avaliados: 0,
    candidatos_qualificados: 0,
    novos: 0,
    mensagens_rascunho: 0,
    duplicados: 0,
    ignorados_no_crm: 0,
    por_nicho: {},
  };
  try {
    if (!TAVILY_KEY) {
      metricas.bloqueadas.push('provedor de busca: TAVILY_API_KEY ausente');
      await closeRun(runId, 'parcial', 'Executor conectado, mas falta configurar o provedor de pesquisa. Nenhuma fonte foi consultada.', metricas, 'TAVILY_API_KEY ausente');
      return { skipped: false, parcial: true, reason: 'TAVILY_API_KEY ausente' };
    }

    const recados = await api(`/execucoes?tipo=chat_prospeccao&desde=${encodeURIComponent(lastRun?.iniciado_em || startedAt)}&limite=20`);
    const preferences = (recados.execucoes || [])
      .filter((row) => row.metricas?.autor === 'equipe')
      .map((row) => text(row.resumo, 180))
      .filter(Boolean);
    const customInstruction = preferences[0] || '';
    const queries = buildQueryPlan(roundNumber, customInstruction);
    const [rejectedRows, positiveRows] = await Promise.all([
      api('/prospects?status=descartado&limit=100').catch(() => ({ prospects: [] })),
      api('/prospects?status=quer_conversar,convertido&limit=100').catch(() => ({ prospects: [] })),
    ]);
    const rejectionCounts = {};
    (rejectedRows.prospects || []).forEach((prospect) => {
      const reason = String(prospect.notas || '').match(/Reprovado na aprova[cç][aã]o:\s*([^.(\n]+)/i)?.[1]?.trim();
      if (reason) rejectionCounts[reason] = (rejectionCounts[reason] || 0) + 1;
    });
    const preferredNiches = [...new Set((positiveRows.prospects || []).map((prospect) => prospect.nicho).filter(Boolean))];
    const learning = { rejectionCounts, preferredNiches };
    metricas.feedback_aprovacao = rejectionCounts;
    metricas.nichos_que_avancaram = preferredNiches;
    const unique = new Map();
    for (const queryInfo of queries) {
      metricas.pesquisas += 1;
      try {
        const results = await searchTavily(queryInfo.query);
        metricas.fontes.push(queryInfo.fonte);
        metricas.resultados += results.length;
        results.forEach((result) => {
          const url = canonicalUrl(result?.url);
          if (!url) return;
          if (!unique.has(url)) unique.set(url, { result, queryInfo });
          else {
            const previous = unique.get(url);
            const merged = { ...previous.result };
            merged.title ||= result.title;
            merged.content = [merged.content, result.content].filter(Boolean).join(' ');
            merged.raw_content ||= result.raw_content;
            unique.set(url, { result: merged, queryInfo: previous.queryInfo });
          }
        });
      } catch (error) {
        metricas.bloqueadas.push(`${queryInfo.fonte}: ${error.message}`);
      }
    }

    const evaluated = [...unique.values()]
      .map(({ result, queryInfo }) => candidateFromResult(result, queryInfo, learning))
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);
    const candidates = applyNicheQuota(evaluated);
    metricas.resultados_unicos = unique.size;
    metricas.candidatos_avaliados = unique.size;
    metricas.candidatos_qualificados = evaluated.length;
    metricas.por_nicho = candidates.reduce((counts, candidate) => {
      counts[candidate.nicho] = (counts[candidate.nicho] || 0) + 1;
      return counts;
    }, {});

    let inserted = { inseridos: [], mensagens_agendadas: 0, ignorados: {} };
    if (candidates.length) {
      inserted = await api('/prospects', { method: 'POST', body: { prospects: candidates } });
      metricas.novos = inserted.inseridos?.length || 0;
      metricas.mensagens_rascunho = inserted.mensagens_agendadas || 0;
      const ignored = inserted.ignorados || {};
      metricas.duplicados = (ignored.ja_prospectados?.length || 0) + (ignored.duplicados_no_lote?.length || 0);
      metricas.ignorados_no_crm = ignored.ja_no_crm?.length || 0;
      metricas.invalidos = ignored.invalidos?.length || 0;
      if (metricas.novos) {
        await api('/notificacoes', { method: 'POST', body: {
          tipo: 'info',
          titulo: `${metricas.novos} nova(s) oportunidade(s) para revisar`,
          corpo: 'A pesquisa gerou mensagem personalizada em rascunho. Nenhuma mensagem foi enviada.',
          link: '/admin/prospeccao',
        } });
      }
    }

    const sourceSummary = [...new Set(metricas.fontes)].join(', ') || 'nenhuma fonte';
    const zeroReason = metricas.resultados === 0
      ? 'As fontes nao retornaram paginas.'
      : metricas.candidatos_qualificados === 0
        ? 'Os resultados nao trouxeram evidencia suficiente de perfil comercial.'
        : metricas.novos === 0
          ? `Os qualificados ja estavam cadastrados (${metricas.duplicados} duplicados, ${metricas.ignorados_no_crm} ja no CRM).`
          : '';
    const summary = `Rodada ${roundNumber}: ${metricas.pesquisas} consultas em ${sourceSummary}; ${metricas.resultados} resultados brutos, ${metricas.resultados_unicos} paginas unicas, ${metricas.candidatos_qualificados} perfis qualificados e ${metricas.novos} novos com mensagem pronta. ${metricas.bloqueadas.length ? `Falhas: ${metricas.bloqueadas.slice(0, 2).join(' | ')}.` : ''} ${zeroReason}`.trim();
    const status = metricas.bloqueadas.length || !metricas.novos ? 'parcial' : 'ok';
    await closeRun(runId, status, summary, metricas, metricas.bloqueadas.length ? metricas.bloqueadas.join(' | ') : null);
    return { skipped: false, status, metricas, resumo: summary };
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
