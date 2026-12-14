// Executor agendado da prospeccao HAGAV.
// Pesquisa paginas publicas via Tavily e grava apenas oportunidades e rascunhos.
// Nenhuma mensagem e enviada por este arquivo.

const CADENCIAS_VALIDAS = [30, 120, 180];
const DEFAULT_CADENCE = 180;
const MAX_NEW_PER_NICHE = 15;
const MAX_EXPANSION_QUERIES = 10;
const MAX_RESULTS_PER_QUERY = 15;
const MIN_PROSPECT_SCORE = 65;
const API_BASE = String(process.env.AUTOMATION_API_BASE || 'https://hagav.com.br/api/automacao').replace(/\/$/, '');

function secret(value) {
  return String(value || '').replace(/[\u0000-\u0020\u007f]/g, '');
}

function apiFailureMessage(data, status) {
  const details = data?.details && typeof data.details === 'object' ? data.details : {};
  const safeDetail = String(details.message || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/https?:\/\/\S+/gi, '[url]')
    .slice(0, 180);
  return [data?.error || `api_${status}`, `HTTP ${status}`, details.code && `DB ${details.code}`, safeDetail || null]
    .filter(Boolean)
    .join(': ');
}

const TOKEN = secret(process.env.AUTOMATION_TOKEN);
const TAVILY_KEY = secret(process.env.TAVILY_API_KEY);
const YOUTUBE_API_KEY = secret(process.env.YOUTUBE_API_KEY);
const TIMEZONE = process.env.TZ || 'America/Sao_Paulo';

const NICHE_SEARCHES = [
  { nicho: 'Medicina e saúde', terms: 'medico especialista clinica consultorio saude', aliases: 'dermatologista cardiologista dentista cirurgiao' },
  { nicho: 'Advocacia', terms: 'advogado escritorio advocacia direito', aliases: 'advogado empresarial tributario trabalhista' },
  { nicho: 'Psicologia', terms: 'psicologo psicologa clinica terapia', aliases: 'terapia online saude mental' },
  { nicho: 'Infoprodutores', terms: 'infoprodutor curso online lancamento', aliases: 'curso digital turma aberta inscricoes' },
  { nicho: 'Mentores e consultores', terms: 'mentor mentoria consultor consultoria especialista', aliases: 'programa de acompanhamento consultoria empresarial' },
  { nicho: 'Cursos de idiomas', terms: 'curso de idiomas escola de ingles professor', aliases: 'ingles espanhol frances matriculas' },
  { nicho: 'Cursos profissionalizantes', terms: 'curso profissionalizante escola tecnica formacao', aliases: 'capacitação certificacao turma aberta' },
  { nicho: 'E-commerce', terms: 'loja virtual ecommerce marca brasileira', aliases: 'lancamento de produto compre online' },
  { nicho: 'Perfumes e beleza', terms: 'marca de perfume cosmeticos beleza estetica', aliases: 'skincare perfumaria loja online' },
  { nicho: 'Empresários e especialistas', terms: 'fundador empresario especialista negocio', aliases: 'palestrante consultor autor executivo' },
];

const SEARCH_ANGLES = [
  (niche) => `(${niche.terms} OR ${niche.aliases}) Brasil Instagram profissional publica videos Reels conteudo`,
  (niche) => `(${niche.terms} OR ${niche.aliases}) Brasil turma aberta inscricoes lancamento aula gratuita Instagram`,
  (niche) => `site:instagram.com (${niche.terms}) Brasil perfil profissional agenda curso consultoria`,
  (niche) => `site:youtube.com (${niche.terms} OR ${niche.aliases}) Brasil canal aulas entrevistas videos`,
  (niche) => `(${niche.terms}) Brasil anuncio campanha trafego pago video marca empresa`,
  (niche) => `(${niche.terms} OR ${niche.aliases}) Brasil palestrante evento congresso podcast especialista`,
  (niche) => `(${niche.terms}) Brasil conteudo semanal Reels videos Instagram consultorio escritorio escola`,
  (niche) => `(${niche.terms} OR ${niche.aliases}) Brasil "editor de video" OR "edicao de video" contratacao`,
  (niche) => `(${niche.terms}) Brasil site oficial contato equipe comercial curso servicos`,
  (niche) => `site:linkedin.com/in OR site:linkedin.com/company (${niche.terms}) Brasil fundador diretor especialista`,
];

const EXTRA_SEARCHES = [
  { query: 'site:workana.com/job OR site:99freelas.com.br/project "edicao de video" OR "editor de video" Brasil contratacao', nicho: 'Demanda ativa por edição' },
  { query: 'site:reddit.com OR site:threads.net Brasil empreendedor "editor de video" OR "edicao de reels"', nicho: 'Demanda ativa por edição' },
  { query: 'site:facebook.com/ads/library Brasil curso mentoria anuncio ativo anunciante', nicho: 'Anunciantes e infoprodutores' },
  { query: 'site:github.com ("looking for a video editor" OR "need video editor" OR "video editing") startup founder creator', nicho: 'Demanda ativa por edição' },
  { query: 'site:hotmart.com OR site:kiwify.com.br OR site:eduzz.com curso online produtor Brasil', nicho: 'Infoprodutores' },
  { query: 'Brasil evento congresso palestrante especialista curso Instagram videos', nicho: 'Empresários e especialistas' },
  { query: 'Brasil empresa procurando editor de video criativos Reels conteudo marca', nicho: 'Demanda ativa por edição' },
];

const RESERVED_INSTAGRAM_PATHS = new Set([
  'p', 'reel', 'reels', 'stories', 'explore', 'accounts', 'about', 'direct', 'tv', 'share', 'developer',
]);
const NON_BUSINESS_HOSTS = /(^|\.)(instagram\.com|threads\.net|threads\.com|facebook\.com|fb\.com|linkedin\.com|youtube\.com|youtu\.be|tiktok\.com|x\.com|twitter\.com|google\.com|workana\.com|99freelas\.com\.br|hotmart\.com|kiwify\.com|eduzz\.com|linktr\.ee|github\.com)$/i;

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

function candidateDedupeKey(candidate) {
  const email = String(candidate?.email || '').trim().toLowerCase();
  const instagram = String(candidate?.instagram || '').trim().toLowerCase().replace(/^@/, '');
  const site = hostOf(/^https?:\/\//i.test(String(candidate?.site || '')) ? candidate.site : `https://${candidate?.site || ''}`);
  const sourceUrl = canonicalUrl(candidate?.fonte_url);
  if (email) return `email:${email}`;
  if (instagram) return `ig:${instagram}`;
  if (site) return `site:${site}`;
  if (sourceUrl) return `url:${sourceUrl}`;
  return '';
}

function fonteFor(url, fallback = 'web') {
  const host = hostOf(url);
  if (host.includes('github.com')) return 'github';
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

function extractPublicProfile(value, pattern) {
  const urls = String(value || '').match(/https?:\/\/[^\s<>"'`]+/ig) || [];
  for (const candidate of urls) {
    const cleaned = candidate.replace(/[),.;]+$/, '');
    if (pattern.test(cleaned)) return canonicalUrl(cleaned);
  }
  return '';
}

function extractCity(value) {
  const match = String(value || '').match(/\b(?:em|na cidade de|localizado em)\s+([A-ZÀ-Ú][A-Za-zÀ-ÿ' -]{2,35})\s*[-/]\s*([A-Z]{2})\b/i);
  return match ? `${match[1].trim()} - ${match[2]}` : '';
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

function resultPath(result) {
  try { return new URL(result?.url).pathname.toLowerCase(); } catch { return ''; }
}

function scoreResult(result, learning = {}) {
  const haystack = sourceEvidence(result);
  const reasons = [];
  const instagramHandle = extractInstagram(`${result?.url || ''} ${result?.content || ''} ${result?.raw_content || ''}`);
  const instagramUrl = instagramHandle ? `https://www.instagram.com/${instagramHandle}/` : '';
  const host = hostOf(result?.url);
  const titleEvidence = normalizeSearchText(result?.title || '');
  const youtubeUrl = extractPublicProfile(`${result?.url || ''} ${result?.content || ''} ${result?.raw_content || ''}`, /(?:youtube\.com|youtu\.be)\//i);
  const linkedinUrl = extractPublicProfile(`${result?.url || ''} ${result?.content || ''} ${result?.raw_content || ''}`, /linkedin\.com\//i);
  const email = extractEmail(`${result?.content || ''} ${result?.raw_content || ''}`);
  const website = extractWebsite(result) || extractPublicProfile(`${result?.content || ''} ${result?.raw_content || ''}`, /https?:\/\/(?![^/]*(?:instagram|youtube|linkedin|facebook|tiktok|threads|twitter|x\.com|reddit|workana|99freelas))/i);
  const path = resultPath(result);
  const signals = {
    videoPresence: /reels?|shorts|videos?|videoaulas?|canal no youtube|podcast|conteudo audiovisual/.test(haystack),
    offer: /curso|mentoria|consultoria|treinamento|inscricao|matricula|produto digital|infoproduto|agende|agenda|clinica|consultorio|escritorio|loja|aulas|programa|encomendas|servicos/.test(haystack),
    acquisition: /lancamento|lista de espera|aula gratuita|webinar|masterclass|link na bio|inscreva|captacao|trafego|anuncio|meta ads|vagas abertas|turma aberta|matriculas abertas/.test(haystack),
    activeDemand: /(?:procuro|preciso|precisamos|busco|buscamos|contratando|contratar|vaga para|contrato mensal)\s+(?:(?:um|uma)\s+)?(?:editor|freelancer|profissional de edicao)|(?:editor|freelancer)\s+(?:de video\s+)?(?:para contratacao|vaga aberta)/.test(haystack),
    professional: /medico|medica|psicologo|psicologa|advogado|advogada|professor|professora|nutricionista|personal trainer|dentista|especialista|consultor|consultora/.test(haystack),
    highValueOffer: /mentoria|consultoria|programa premium|alto valor|turma|lancamento|curso profissionalizante|procedimento|tratamento|plano anual/.test(haystack),
    establishedBusiness: /clinica|consultorio|escritorio|escola|e-commerce|ecommerce|marca propria|loja virtual|proprietario|proprietaria|fundador|fundadora|equipe comercial|unidades/.test(haystack),
    marketingInvestment: /anuncios? ativ[oa]s?|campanha(?: de anuncios| de trafego pago)? ativ[oa]|investe em anuncios|investimento mensal em anuncios|trafego pago ativ[oa]|midia paga ativ[oa]/.test(haystack),
    recurringContent: /semanal|toda semana|semanalmente|mensal|todo dia|diariamente|serie de videos|conteudo recorrente|calendario editorial|retainer|contrato mensal|pacote mensal|producao continua/.test(haystack),
    repeatedOffer: /turmas|novas turmas|varios cursos|programas|assinatura|recorrente|acompanhamento continuo|agenda aberta/.test(haystack),
    agencyOrVendor: /agencia de (marketing|trafego|publicidade|lancamento)|consultoria de marketing|marketing (digital )?para (clinicas|medicos|advogados|psicologos|profissionais|empresas)|gestao de trafego (pago )?para|trafego pago para (clinicas|medicos|advogados|psicologos)|empresa de marketing digital|servicos de (google|meta) ads|atuamos como agencia|criacao de (loja virtual|sites|ecommerce)|sites? profissional (para|de) advogados|paginas? profissionais? (web )?(para|de) advogados|plataforma (de sites?|para) advogados/.test(haystack),
    editorialPage: /\/(blog|artigo|artigos|noticias|noticia|news|insights|guias|guide|tag|category)\//.test(path)
      || /(^|\.)(blog|news|noticias|conteudo)\./i.test(host)
      || /^(como|erros em|guia de|o que|dicas de|entenda|aprenda)\b/.test(titleEvidence),
    marketplaceOrEvent: /(^|\.)(sympla\.com\.br|eventbrite\.com|hotmart\.com|kiwify\.com\.br|eduzz\.com)$/i.test(host),
    videoEditorCourse: /curso (de )?edicao de video|formacao (em )?edicao de video|aprender edicao de video/.test(haystack),
    publicInstagram: Boolean(instagramUrl),
    publicYoutube: Boolean(youtubeUrl),
    publicLinkedin: Boolean(linkedinUrl),
    publicEmail: Boolean(email),
    publicWebsite: Boolean(website),
    recentActivity: Boolean(result?.published_date && Date.now() - new Date(result.published_date).getTime() >= 0 && Date.now() - new Date(result.published_date).getTime() <= 180 * 24 * 60 * 60 * 1000),
  };

  const clamp = (value, max) => Math.max(0, Math.min(max, value));
  const factors = {
    capacidade_financeira: clamp(
      (signals.establishedBusiness ? 8 : 0)
      + (signals.offer ? 5 : 0)
      + (signals.highValueOffer ? 7 : 0)
      + (signals.marketingInvestment ? 5 : 0),
      25,
    ),
    necessidade_de_posicionamento: clamp(
      (signals.activeDemand ? 25 : 0)
      + (signals.videoPresence && signals.acquisition ? 12 : 0)
      + (signals.videoPresence && signals.offer ? 8 : 0)
      + (signals.recurringContent ? 5 : 0),
      25,
    ),
    potencial_recorrente: clamp(
      (signals.recurringContent ? 8 : 0)
      + (signals.offer ? 6 : 0)
      + (signals.repeatedOffer ? 6 : 0),
      20,
    ),
    presenca_digital: clamp(
      (signals.publicInstagram ? 5 : 0)
      + (signals.publicYoutube ? 5 : 0)
      + (signals.publicWebsite || signals.publicLinkedin ? 3 : 0)
      + (signals.recentActivity ? 2 : 0),
      15,
    ),
    contactabilidade: clamp(
      (signals.publicEmail ? 8 : 0)
      + (signals.publicInstagram ? 4 : 0)
      + (signals.publicWebsite || signals.publicLinkedin ? 3 : 0),
      15,
    ),
  };
  let adjustment = 0;
  if (signals.activeDemand) reasons.push('demanda publica explicita por edicao/criativos');
  if (signals.acquisition) reasons.push('oferta, turma ou captacao comercial visivel');
  if (signals.videoPresence) reasons.push('presenca publica de conteudo em video');
  if (signals.establishedBusiness) reasons.push('sinal publico de negocio estabelecido');
  if (signals.marketingInvestment) reasons.push('sinal publico de investimento em marketing');
  if (signals.recurringContent || signals.repeatedOffer) reasons.push('indicios de necessidade recorrente');
  if (signals.publicInstagram || signals.publicYoutube || signals.publicLinkedin) reasons.push('perfil publico verificavel');
  if (email || website) reasons.push('rota publica de contato/site identificada');
  if (signals.agencyOrVendor) reasons.push('página identificada como agência/fornecedor, não comprador');
  if (signals.editorialPage) reasons.push('URL de conteúdo editorial, não página do potencial comprador');
  if (signals.videoEditorCourse) reasons.push('página de curso para formar editores, não demanda de contratação');
  if (signals.marketplaceOrEvent) reasons.push('página de evento/marketplace, não perfil do comprador');

  const followers = extractFollowers(haystack);
  let score = Object.values(factors).reduce((sum, value) => sum + value, 0);
  const rejectionCounts = learning.rejectionCounts || {};
  if (rejectionCounts['Já tem editor ou agência'] && /ja tem editor|editor interno|equipe interna de edicao|ja trabalha com agencia/i.test(haystack)) {
    adjustment -= 20;
    reasons.push('ajustado por rejeicoes anteriores: estrutura de edicao ja existe');
  }
  if (rejectionCounts['Momento errado'] && !signals.acquisition && !signals.activeDemand) {
    adjustment -= 5;
    reasons.push('ajustado por rejeicoes anteriores: sem sinal de momento de compra');
  }
  if (Array.isArray(learning.preferredNiches) && learning.preferredNiches.some((niche) => haystack.includes(normalizeSearchText(niche)))) {
    adjustment += 3;
    reasons.push('nicho semelhante a oportunidades que avancaram');
  }
  score = Math.max(0, Math.min(100, score + adjustment));
  return {
    score,
    reasons,
    email,
    website,
    followers,
    instagramUrl,
    youtubeUrl,
    linkedinUrl,
    city: extractCity(`${result?.title || ''} ${result?.content || ''} ${result?.raw_content || ''}`),
    signals,
    factors,
    qualification: score >= MIN_PROSPECT_SCORE
      && factors.capacidade_financeira >= 8
      && factors.potencial_recorrente >= 6
      && !signals.agencyOrVendor
      && !signals.editorialPage
      && !signals.videoEditorCourse
      && !signals.marketplaceOrEvent,
  };
}

function inferNiche(value, fallback = 'Criadores e especialistas') {
  const haystack = normalizeSearchText(value);
  if (/psicolog|terapia|saude mental/.test(haystack)) return 'Psicologia';
  if (/medic|clinica|dentista|saude|hospital/.test(haystack)) return 'Medicina e saúde';
  if (/advog|advocacia|direito|juridic/.test(haystack)) return 'Advocacia';
  if (/profissionalizante|curso tecnico|formacao tecnica|certificacao/.test(haystack)) return 'Cursos profissionalizantes';
  if (/idioma|ingles|espanhol|frances|professor|aulas/.test(haystack)) return 'Cursos de idiomas';
  if (/perfume|beleza|cosmet|estetica|skincare/.test(haystack)) return 'Perfumes e beleza';
  if (/e-commerce|ecommerce|loja virtual|comercio eletronico/.test(haystack)) return 'E-commerce';
  if (/curso|mentoria|infoproduto|lancamento|coprodu|webinar/.test(haystack)) return 'Infoprodutores';
  if (/mentor|consultor|consultoria/.test(haystack)) return 'Mentores e consultores';
  if (/fundador|empresario|executivo|palestrante|especialista/.test(haystack)) return 'Empresários e especialistas';
  return fallback || 'Criadores e especialistas';
}

function buildManualMessage({ nome, nicho, signals, sourceTitle }) {
  const greeting = nome && !String(nome).startsWith('@') && !/^https?:/i.test(nome) ? ` ${nome.split(/[|·–—-]/)[0].trim()}` : '';
  if (signals.activeDemand) {
    return `Olá${greeting}! Encontrei sua chamada pública por apoio com edição de vídeo. A HAGAV Studio atende projetos de Reels, cortes e criativos e também estrutura produção recorrente. Ainda está buscando um parceiro para isso?`;
  }
  const title = text(sourceTitle, 100);
  const contexto = title
    ? `Encontrei sua página pública “${title}”.`
    : `Encontrei sua presença pública na área de ${nicho.toLowerCase()}.`;
  return `Olá${greeting}! ${contexto} A HAGAV Studio ajuda negócios a manter uma produção consistente de Reels, cortes e criativos. Faz sentido conversar sobre uma operação recorrente de vídeo para sua marca?`;
}

function candidateFromResult(result, queryInfo, learning = {}) {
  const url = canonicalUrl(result?.url);
  const host = hostOf(url);
  if (!url || !host) return null;
  const sourceText = text(`${result?.title || ''} ${result?.content || ''} ${result?.raw_content || ''}`, 700);
  const scored = scoreResult(result, learning);
  if (!scored.qualification) return null;
  const instagram = extractInstagram(`${url} ${result?.content || ''} ${result?.raw_content || ''}`);
  const whatsapp = extractWhatsapp(`${result?.content || ''} ${result?.raw_content || ''}`);
  const genericTitle = /^(instagram|facebook|threads|youtube|linkedin|perfil|pagina|página)(\s*[·|–—-].*)?$/i;
  const title = text(result?.title || '', 160)
    .replace(/\s+[|–—-]\s+(LinkedIn|Instagram|Threads|Workana|99Freelas|YouTube).*$/i, '')
    .trim();
  const nome = (!title || genericTitle.test(title)) ? (instagram ? `@${instagram}` : host) : title;
  const nicho = inferNiche(sourceText, queryInfo?.nicho);
  const fonte = fonteFor(url, 'web');
  const mensagens = [{
    canal: instagram ? 'instagram' : (scored.email ? 'email' : (whatsapp ? 'whatsapp' : 'outro')),
    etapa: 1,
    assunto: null,
    corpo: buildManualMessage({ nome, nicho, signals: scored.signals, sourceTitle: title }),
    status: 'rascunho',
  }];
  const evidence = text(result?.content || result?.raw_content || result?.title, 280);
  return {
    nome,
    empresa: '',
    perfil: scored.signals.professional ? 'especialista' : (scored.signals.videoPresence ? 'criador' : 'empresa'),
    nicho,
    email: scored.email || undefined,
    whatsapp: whatsapp || undefined,
    instagram: instagram || undefined,
    seguidores: scored.followers || undefined,
    site: scored.website || undefined,
    fonte,
    fonte_url: url,
    score: scored.score,
    score_motivos: [
      `Capacidade financeira potencial ${scored.factors.capacidade_financeira}/25`,
      `Necessidade de posicionamento ${scored.factors.necessidade_de_posicionamento}/25`,
      `Potencial recorrente ${scored.factors.potencial_recorrente}/20`,
      `Presença digital ${scored.factors.presenca_digital}/15`,
      `Contactabilidade ${scored.factors.contactabilidade}/15`,
      ...scored.reasons,
    ].join('; '),
    momento: scored.signals.activeDemand ? 'demanda_ativa' : (scored.signals.acquisition ? 'captacao' : 'sem_sinal'),
    sinais: {
      como_achei: `Página pública encontrada por ${queryInfo?.provider || 'busca web'}; origem classificada pelo domínio real: ${fonte}.`,
      busca: queryInfo?.query || '',
      evidencia: evidence,
      publicado_em: result?.published_date || null,
      sinais_comerciais: scored.signals,
      qualificacao: {
        pontuacao: scored.score,
        faixa: scored.score >= 80 ? 'prioridade' : 'qualificado',
        fatores: scored.factors,
        evidencias: scored.reasons,
        capacidade_de_pagar_2000_comprovada: false,
        observacao: 'Pontuação indica sinais públicos de potencial, não comprova orçamento nem intenção de compra. Validar na conversa.',
      },
      canais_publicos: {
        instagram: scored.instagramUrl || null,
        linkedin: scored.linkedinUrl || null,
        youtube: scored.youtubeUrl || null,
        site: scored.website ? (/^https?:\/\//i.test(scored.website) ? scored.website : `https://${scored.website}`) : null,
        email: scored.email || null,
        whatsapp: whatsapp || null,
        cidade: scored.city || null,
      },
      oportunidade: {
        servico_recomendado: scored.signals.activeDemand
          ? 'Edição sob demanda e produção recorrente'
          : (scored.signals.acquisition ? 'Criativos de campanha e vídeos de lançamento' : 'Reels e cortes em operação recorrente'),
        proxima_acao: 'Validar necessidade, decisor e orçamento antes de apresentar proposta.',
      },
      pesquisa: { provedor: queryInfo?.provider || 'tavily', angulo: queryInfo?.angle || null },
    },
    resumo: `${evidence}${evidence ? ' ' : ''}Por que conversar: ${scored.reasons.slice(0, 4).join('; ')}. Hipótese de oportunidade: ${scored.signals.activeDemand ? 'demanda pública por edição, a confirmar.' : (scored.signals.acquisition ? 'campanha/oferta pode demandar mais peças de vídeo, a confirmar.' : 'produção recorrente de conteúdo pode ser útil, a validar.')} Potencial de contrato mensal de R$ 2 mil não é comprovado por fontes públicas.`,
    canal: instagram ? 'instagram' : (scored.email ? 'email' : (whatsapp ? 'whatsapp' : 'outro')),
    mensagens,
  };
}

function buildQueryPlan(roundNumber = 1, customInstruction = '', { expansionNiches = [] } = {}) {
  const round = Math.max(1, Number(roundNumber) || 1);
  const nicheQueries = NICHE_SEARCHES.flatMap((item) => [
    {
      fonte: 'instagram',
      provider: 'tavily',
      nicho: item.nicho,
      angle: 'instagram_profile',
      query: `site:instagram.com ${item.terms} ${item.aliases} Brasil profissional (Reels OR vídeos OR conteúdo)`,
    },
    {
      fonte: 'web',
      provider: 'tavily',
      nicho: item.nicho,
      angle: `intent_${((round - 1) % SEARCH_ANGLES.length) + 1}`,
      query: SEARCH_ANGLES[(round - 1) % SEARCH_ANGLES.length](item),
    },
  ]);
  const expansions = [...new Set(expansionNiches)].slice(0, MAX_EXPANSION_QUERIES).map((niche) => {
    const item = NICHE_SEARCHES.find((entry) => entry.nicho === niche);
    if (!item) return null;
    const baseAngle = (round - 1) % SEARCH_ANGLES.length;
    const angleIndex = (baseAngle + ((NICHE_SEARCHES.indexOf(item) % (SEARCH_ANGLES.length - 1)) + 1)) % SEARCH_ANGLES.length;
    return {
      fonte: 'web', provider: 'tavily', nicho: item.nicho,
      angle: `expansao_${angleIndex + 1}`,
      query: SEARCH_ANGLES[angleIndex](item),
      expansion: true,
    };
  }).filter(Boolean);
  const start = ((round - 1) * 2) % EXTRA_SEARCHES.length;
  const extras = [0, 1].map((offset) => ({ ...EXTRA_SEARCHES[(start + offset) % EXTRA_SEARCHES.length], fonte: 'web', provider: 'tavily', angle: 'demanda_ativa' }));
  const plan = [...nicheQueries, ...expansions, ...extras];
  const instruction = text(customInstruction, 180);
  if (instruction) {
    plan.push({
      fonte: 'web', provider: 'tavily',
      nicho: 'Pesquisa solicitada',
      query: `${instruction} Brasil Instagram perfil profissional`,
      custom: true,
      angle: 'pedido_manual',
    });
  }
  return plan;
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

function summarizePrecheck(results = []) {
  const counts = {
    elegiveis_novos: 0,
    ja_prospectados: 0,
    descadastrados: 0,
    ja_no_crm: 0,
    sem_chave: 0,
    motivo_desconhecido: 0,
  };
  for (const result of results) {
    if (result?.novo) {
      counts.elegiveis_novos += 1;
    } else if (result?.ja_prospectado) {
      counts.ja_prospectados += 1;
    } else if (result?.descadastrado) {
      counts.descadastrados += 1;
    } else if (result?.ja_no_crm) {
      counts.ja_no_crm += 1;
    } else if (!result?.dedupe_key) {
      counts.sem_chave += 1;
    } else {
      counts.motivo_desconhecido += 1;
    }
  }
  return counts;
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
  if (!response.ok || data.ok === false) throw new Error(apiFailureMessage(data, response.status));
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

function buildYouTubeQueryPlan(roundNumber = 1) {
  const index = (Math.max(1, Number(roundNumber) || 1) - 1) % NICHE_SEARCHES.length;
  const niche = NICHE_SEARCHES[index];
  return {
    provider: 'youtube_data_api',
    fonte: 'youtube',
    nicho: niche.nicho,
    angle: 'canal_publico',
    query: `${niche.terms} ${niche.aliases} Brasil curso profissional especialista`,
  };
}

async function searchYouTube(query, apiKey = YOUTUBE_API_KEY) {
  if (!apiKey) throw new Error('YOUTUBE_API_KEY ausente');
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'channel',
    q: query,
    regionCode: 'BR',
    relevanceLanguage: 'pt',
    maxResults: '25',
    key: apiKey,
  });
  const response = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reason = data?.error?.errors?.[0]?.reason || `youtube_${response.status}`;
    throw new Error(reason);
  }
  return (Array.isArray(data.items) ? data.items : []).flatMap((item) => {
    const channelId = item?.id?.channelId || item?.snippet?.channelId;
    if (!channelId) return [];
    return [{
      title: item.snippet?.title || '',
      content: item.snippet?.description || '',
      url: `https://www.youtube.com/channel/${channelId}`,
      published_date: null,
    }];
  });
}

async function closeRun(id, status, resumo, metricas, erro = null) {
  return api(`/execucoes/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status, resumo: text(resumo, 4000), metricas, erro } });
}

export {
  applyNicheQuota,
  buildQueryPlan,
  cadenceFrom,
  buildYouTubeQueryPlan,
  candidateFromResult,
  extractInstagram,
  extractWhatsapp,
  fonteFor,
  extractFollowers,
  scoreResult,
  searchYouTube,
  summarizePrecheck,
  apiFailureMessage,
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
    provedores_consultados: [],
    consultas_detalhadas: [],
    dominios_encontrados: {},
    bloqueadas: [],
    conectores_indisponiveis: [],
    pesquisas: 0,
    resultados: 0,
    candidatos_avaliados: 0,
    candidatos_qualificados: 0,
    novos: 0,
    mensagens_rascunho: 0,
    duplicados: 0,
    ignorados_no_crm: 0,
    descartes_por_motivo: {},
    descartes_prechecagem: summarizePrecheck([]),
    candidatos_novos_elegiveis: 0,
    limitados_por_cota: 0,
    leads_inseridos: [],
    novos_por_nicho: {},
    faltam_por_nicho: {},
    alvo_por_nicho: MAX_NEW_PER_NICHE,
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
    const candidateKeysByUrl = new Map();
    const appendResults = (results, queryInfo) => {
      metricas.resultados += results.length;
      const providerCounts = metricas.provedores_consultados.find((item) => item.provedor === queryInfo.provider);
      if (providerCounts) providerCounts.resultados += results.length;
      results.forEach((result) => {
        const url = canonicalUrl(result?.url);
        if (!url) return;
        const source = fonteFor(url, 'web');
        metricas.dominios_encontrados[source] = (metricas.dominios_encontrados[source] || 0) + 1;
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
    };

    const executeSearches = async (searches) => {
      for (const queryInfo of searches) {
        metricas.pesquisas += 1;
        if (!metricas.provedores_consultados.some((item) => item.provedor === queryInfo.provider)) {
          metricas.provedores_consultados.push({ provedor: queryInfo.provider, chamadas: 0, resultados: 0 });
        }
        const providerCounts = metricas.provedores_consultados.find((item) => item.provedor === queryInfo.provider);
        providerCounts.chamadas += 1;
        const log = { provedor: queryInfo.provider, nicho: queryInfo.nicho, angulo: queryInfo.angle, consulta: queryInfo.query, resultados: 0, erro: null };
        try {
          const results = queryInfo.provider === 'youtube_data_api'
            ? await searchYouTube(queryInfo.query)
            : await searchTavily(queryInfo.query);
          log.resultados = results.length;
          appendResults(results, queryInfo);
        } catch (error) {
          log.erro = error.message;
          metricas.bloqueadas.push(`${queryInfo.provider}/${queryInfo.nicho}: ${error.message}`);
        }
        metricas.consultas_detalhadas.push(log);
      }
    };

    const evaluateUnique = () => {
      metricas.descartes_por_motivo = {};
      const qualified = [];
      for (const { result, queryInfo } of unique.values()) {
        const scored = scoreResult(result, learning);
        if (!scored.qualification) {
          const reason = scored.signals.agencyOrVendor
            ? 'agencia_ou_fornecedor'
            : scored.signals.editorialPage
              ? 'pagina_editorial'
              : scored.signals.marketplaceOrEvent
                ? 'marketplace_ou_evento'
                : scored.signals.videoEditorCourse
                  ? 'curso_para_editores'
                  : scored.factors.capacidade_financeira < 8
            ? 'sinal_financeiro_insuficiente'
            : scored.factors.potencial_recorrente < 6
              ? 'potencial_recorrente_insuficiente'
              : 'evidencia_total_abaixo_do_corte';
          metricas.descartes_por_motivo[reason] = (metricas.descartes_por_motivo[reason] || 0) + 1;
          continue;
        }
        const candidate = candidateFromResult(result, queryInfo, learning);
        if (candidate) qualified.push(candidate);
        else metricas.descartes_por_motivo.url_ou_identidade_invalida = (metricas.descartes_por_motivo.url_ou_identidade_invalida || 0) + 1;
      }
      return qualified.sort((a, b) => b.score - a.score);
    };

    const checkNovelCandidates = async (candidates) => {
      if (!candidates.length) return [];
      try {
        const checked = await api('/prospects/check', {
          method: 'POST',
          body: { candidatos: candidates.map(({ email, instagram, site, fonte_url, whatsapp }) => ({ email, instagram, site, fonte_url, whatsapp })) },
        });
        candidates.forEach((candidate, index) => {
          candidateKeysByUrl.set(candidate.fonte_url, checked.resultados?.[index]?.dedupe_key || candidateDedupeKey(candidate));
        });
        metricas.descartes_prechecagem = summarizePrecheck(checked.resultados || []);
        metricas.candidatos_novos_elegiveis = metricas.descartes_prechecagem.elegiveis_novos;
        return candidates.filter((candidate, index) => checked.resultados?.[index]?.novo);
      } catch (error) {
        metricas.bloqueadas.push(`checagem de duplicados: ${error.message}`);
        metricas.prechecagem_indisponivel = true;
        return candidates;
      }
    };

    const initialQueries = buildQueryPlan(roundNumber, customInstruction);
    await executeSearches(initialQueries);
    const youtubeQuery = buildYouTubeQueryPlan(roundNumber);
    if (YOUTUBE_API_KEY) await executeSearches([youtubeQuery]);
    else metricas.conectores_indisponiveis.push('YouTube Data API: secret YOUTUBE_API_KEY não configurado no GitHub Actions.');

    let evaluated = evaluateUnique();
    let newCandidates = await checkNovelCandidates(evaluated);
    const initialCounts = newCandidates.reduce((counts, candidate) => {
      counts[candidate.nicho] = (counts[candidate.nicho] || 0) + 1;
      return counts;
    }, {});
    const nichesNeedingExpansion = NICHE_SEARCHES
      .map((item) => item.nicho)
      .filter((niche) => (initialCounts[niche] || 0) < MAX_NEW_PER_NICHE);
    if (nichesNeedingExpansion.length) {
      const expansionQueries = buildQueryPlan(roundNumber, '', { expansionNiches: nichesNeedingExpansion });
      await executeSearches(expansionQueries.filter((item) => item.expansion));
      evaluated = evaluateUnique();
      newCandidates = await checkNovelCandidates(evaluated);
    }
    const candidates = applyNicheQuota(newCandidates);
    metricas.limitados_por_cota = Math.max(0, newCandidates.length - candidates.length);

    metricas.resultados_unicos = unique.size;
    metricas.candidatos_avaliados = unique.size;
    metricas.candidatos_qualificados = evaluated.length;
    metricas.por_nicho = candidates.reduce((counts, candidate) => {
      counts[candidate.nicho] = (counts[candidate.nicho] || 0) + 1;
      return counts;
    }, {});
    metricas.fontes = [...new Set([...unique.values()].map(({ result }) => fonteFor(result.url, 'web')))];

    let inserted = { inseridos: [], mensagens_agendadas: 0, ignorados: {} };
    if (candidates.length) {
      inserted = await api('/prospects', { method: 'POST', body: { prospects: candidates } });
      metricas.novos = inserted.inseridos?.length || 0;
      metricas.mensagens_rascunho = inserted.mensagens_agendadas || 0;
      const ignored = inserted.ignorados || {};
      metricas.duplicados = (ignored.ja_prospectados?.length || 0) + (ignored.duplicados_no_lote?.length || 0);
      metricas.ignorados_no_crm = ignored.ja_no_crm?.length || 0;
      metricas.invalidos = ignored.invalidos?.length || 0;
      const insertedKeys = new Set((inserted.inseridos || []).map((item) => item.dedupe_key).filter(Boolean));
      const candidateByKey = new Map(candidates.map((candidate) => [candidateKeysByUrl.get(candidate.fonte_url), candidate]));
      metricas.leads_inseridos = (inserted.inseridos || []).flatMap((row) => {
        const candidate = candidateByKey.get(row.dedupe_key);
        return candidate ? [{
          id: row.id,
          nome: row.nome || candidate.nome,
          nicho: candidate.nicho,
          score: candidate.score,
          fonte: candidate.fonte,
          fonte_url: candidate.fonte_url,
          mensagem_rascunho: candidate.mensagens?.[0]?.corpo || '',
        }] : [];
      });
      candidates.forEach((candidate) => {
        if (insertedKeys.has(candidateKeysByUrl.get(candidate.fonte_url))) {
          metricas.novos_por_nicho[candidate.nicho] = (metricas.novos_por_nicho[candidate.nicho] || 0) + 1;
        }
      });
      if (metricas.novos) {
        await api('/notificacoes', { method: 'POST', body: {
          tipo: 'info',
          titulo: `${metricas.novos} nova(s) oportunidade(s) para revisar`,
          corpo: 'A pesquisa gerou mensagem personalizada em rascunho. Nenhuma mensagem foi enviada.',
          link: '/admin/prospeccao',
        } });
      }
    }

    NICHE_SEARCHES.forEach((item) => {
      const count = metricas.novos_por_nicho[item.nicho] || 0;
      metricas.faltam_por_nicho[item.nicho] = Math.max(0, MAX_NEW_PER_NICHE - count);
    });

    const sourceSummary = metricas.fontes.join(', ') || 'nenhuma origem identificada';
    const zeroReason = metricas.resultados === 0
      ? 'Nenhum provedor retornou páginas.'
      : metricas.candidatos_qualificados === 0
        ? 'As páginas não atingiram o corte de evidência comercial e potencial recorrente.'
        : metricas.novos === 0
          ? `Os qualificados já estavam cadastrados ou foram bloqueados (${metricas.duplicados} duplicados, ${metricas.ignorados_no_crm} no CRM).`
          : '';
    const summary = `Rodada ${roundNumber}: ${metricas.pesquisas} consultas reais (${metricas.provedores_consultados.map((item) => `${item.provedor}: ${item.chamadas}`).join(', ')}); domínios/origens encontrados: ${sourceSummary}; ${metricas.resultados} resultados brutos, ${metricas.resultados_unicos} páginas únicas, ${metricas.candidatos_qualificados} qualificados pelo corte de 65/100 e ${metricas.novos} novos com mensagem personalizada em rascunho. ${metricas.conectores_indisponiveis.join(' ')} ${metricas.bloqueadas.length ? `Falhas: ${metricas.bloqueadas.slice(0, 2).join(' | ')}.` : ''} ${zeroReason}`.trim();
    const status = metricas.bloqueadas.length || metricas.conectores_indisponiveis.length || !metricas.novos ? 'parcial' : 'ok';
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
