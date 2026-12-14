// Chat do robo de prospeccao, dentro da aba Prospeccao do painel.
// POST /api/prospeccao-chat  { texto: string }
// - Guarda o recado da equipe em automation_runs (tipo chat_prospeccao).
// - Responde na hora com IA quando disponível ou com um diagnóstico determinístico do estado atual.
// Acesso: sessao do painel com perfil admin ou comercial.

import Anthropic from '@anthropic-ai/sdk';
import { authenticateRequest, firstEnvValue, getSupabaseConfig, json } from '../_utils/admin-auth.js';
import { applyRateLimit, rateLimitResponse } from '../_utils/rate-limit.js';

const MODELO = 'claude-opus-5-5';
const MAX_TEXTO = 2000;
const TIPO_CHAT = 'chat_prospeccao';
const GITHUB_REPOSITORY = 'contatohagav-max/hagav-portfolio';
const GITHUB_WORKFLOW = 'prospeccao.yml';

const INSTRUCOES = `Você é o robô de prospecção da HAGAV Studio, estúdio brasileiro de edição de vídeo. A oferta inclui Reels/Shorts, cortes, criativos para anúncios, aulas e VSL; a faixa informada pela equipe é R$ 30 a R$ 120 por vídeo conforme a complexidade. Você conversa com os sócios dentro do painel.

Quando acionado pelo botão ou por um pedido explícito de pesquisa no chat, o executor consulta resultados públicos na web por nichos e fontes disponíveis, deduplica, registra oportunidades verificáveis e prepara uma mensagem em rascunho. Ele não acessa caixas privadas do Instagram e não envia mensagens de prospecção automaticamente. A equipe revisa o perfil, personaliza a mensagem e decide o contato manual. O envio oficial por Instagram/WhatsApp só pode ocorrer quando as regras da plataforma, a janela de atendimento e o consentimento aplicável permitirem e houver clique explícito no botão do painel.

Como responder:
- Português do Brasil, frases curtas, sem jargão. Até umas 150 palavras, a menos que peçam detalhes.
- Use os números da prospecção abaixo. Não invente pessoas, números ou resultados.
- Responda agora. Diferencie o que está registrado da última rodada de uma busca nova realmente executada.
- Nunca diga que pesquisou uma fonte nesta mensagem se o executor externo não tiver retornado resultados.
- Termine, quando fizer sentido, com o próximo passo concreto para os sócios (ex.: "3 pessoas esperando resposta: abra Querem conversar").`;

function limpar(valor, max) {
  return String(valor ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, max);
}

async function supabase(config, path, { method = 'GET', body, prefer } = {}) {
  const headers = {
    apikey: config.serviceRoleKey,
    authorization: `Bearer ${config.serviceRoleKey}`,
    'content-type': 'application/json; charset=utf-8',
  };
  if (prefer) headers.Prefer = prefer;
  const resposta = await fetch(`${config.url}/rest/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const texto = await resposta.text();
  let dados = null;
  try {
    dados = texto ? JSON.parse(texto) : null;
  } catch {
    dados = null;
  }
  if (!resposta.ok) throw new Error(`supabase_${resposta.status}`);
  return dados;
}

async function gravar(config, autor, texto, extra = {}) {
  const linhas = await supabase(config, 'automation_runs', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      tipo: TIPO_CHAT,
      status: 'ok',
      resumo: texto,
      metricas: { autor, ...extra },
      finalizado_em: new Date().toISOString(),
    },
  });
  return linhas?.[0] || null;
}

function isSearchRequest(texto) {
  return /\b(procure|procura|procurar|pesquise|pesquisa|pesquisar|encontre|encontra|encontrar|busque|busca|buscar|garimpe|garimpa|garimpar|varra|varre|varrer)\b/i.test(texto);
}

async function dispararPesquisaImediata(env, config, actor, chatId) {
  await supabase(config, 'automation_runs', {
    method: 'POST',
    prefer: 'return=minimal',
    body: {
      tipo: 'prospeccao_request',
      status: 'ok',
      resumo: 'Pesquisa imediata solicitada no chat do robo.',
      metricas: { autor: actor.email || null, chat_id: chatId || null, origem: 'chat' },
      finalizado_em: new Date().toISOString(),
    },
  });

  const token = firstEnvValue(env, ['HAGAV_GITHUB_ACTIONS_TOKEN']);
  if (!token) return { ok: false, motivo: 'token_ausente' };
  const response = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}/actions/workflows/${GITHUB_WORKFLOW}/dispatches`, {
    method: 'POST',
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'user-agent': 'HAGAV-prospeccao-chat',
      'x-github-api-version': '2022-11-28',
    },
    body: JSON.stringify({ ref: 'main', inputs: { forcar: 'true' } }),
  });
  if (!response.ok) return { ok: false, motivo: `github_dispatch_${response.status}` };
  return { ok: true };
}

// Numeros que o robo usa para responder: contagem por situacao, rascunhos e o que ele disse por ultimo.
async function contexto(config) {
  const [prospects, rascunhos, conversa] = await Promise.all([
    supabase(config, 'prospects?select=nome,status,fonte,score,updated_at&order=updated_at.desc&limit=500').catch(() => []),
    supabase(config, 'prospect_messages?select=id&status=eq.rascunho&limit=500').catch(() => []),
    supabase(config, `automation_runs?select=tipo,resumo,metricas,iniciado_em&tipo=in.(prospeccao,${TIPO_CHAT})&order=iniciado_em.desc&limit=12`).catch(() => []),
  ]);
  const porStatus = {};
  const porFonte = {};
  (prospects || []).forEach((p) => {
    porStatus[p.status] = (porStatus[p.status] || 0) + 1;
    const fonte = p.fonte || 'sem fonte';
    porFonte[fonte] = (porFonte[fonte] || 0) + 1;
  });
  const querem = (prospects || []).filter((p) => p.status === 'quer_conversar').map((p) => p.nome).slice(0, 8);
  const historico = (conversa || [])
    .reverse()
    .map((c) => `${c.metricas?.autor === 'equipe' ? 'Sócios' : 'Robô'}: ${limpar(c.resumo, 600)}`)
    .join('\n');
  const ultimaRodada = (conversa || []).find((c) => c.tipo === 'prospeccao') || null;
  return {
    texto: [
    `Prospects por situação: ${JSON.stringify(porStatus)}`,
    `Prospects por fonte: ${JSON.stringify(porFonte)}`,
    `Mensagens esperando aprovação: ${(rascunhos || []).length}`,
    `Querem conversar agora: ${querem.length ? querem.join(', ') : 'ninguém'}`,
    historico ? `Conversa recente:\n${historico}` : 'Sem conversa anterior.',
    ].join('\n'),
    ultimaRodada,
  };
}

function respostaSemIA(texto, atual) {
  const ultima = atual?.ultimaRodada;
  const resumo = ultima?.resumo ? `Última rodada registrada: ${limpar(ultima.resumo, 900)}` : 'Ainda não há uma rodada de busca registrada.';
  return `Recebi sua orientação agora. ${resumo}\nPosso analisar o estado registrado e guardar preferências para a operação de prospecção, mas não vou afirmar que uma fonte foi pesquisada sem retorno do executor.`;
}

export async function onRequestPost(context) {
  const { request, env } = context;

  const auth = await authenticateRequest(request, env, {
    requiredRoles: ['admin', 'comercial'],
    allowBearer: true,
    allowCookie: true,
  });
  if (!auth.ok) return json({ ok: false, error: auth.reason || 'unauthorized' }, auth.status || 401);

  const config = getSupabaseConfig(env);
  if (!config.url || !config.serviceRoleKey) return json({ ok: false, error: 'supabase_not_configured' }, 503);

  const limite = applyRateLimit({
    namespace: 'prospeccao-chat',
    key: auth.actor.id || auth.actor.email || 'anon',
    limit: 30,
    windowMs: 10 * 60 * 1000,
  });
  if (!limite.ok) {
    return rateLimitResponse({ ok: false, error: 'rate_limited', message: 'Muitas mensagens seguidas. Aguarde alguns minutos.' }, limite);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'invalid_json' }, 400);
  }
  const texto = limpar(body?.texto, MAX_TEXTO);
  if (!texto) return json({ ok: false, error: 'mensagem_vazia', message: 'Escreva uma mensagem.' }, 400);

  let recado;
  try {
    recado = await gravar(config, 'equipe', texto, { email: auth.actor.email || null });
  } catch {
    return json({ ok: false, error: 'nao_salvou', message: 'Não consegui guardar a mensagem agora. Tente de novo.' }, 502);
  }

  if (isSearchRequest(texto)) {
    let dispatch;
    try {
      dispatch = await dispararPesquisaImediata(env, config, auth.actor, recado?.id);
    } catch {
      dispatch = { ok: false, motivo: 'registro_ou_dispatch_falhou' };
    }
    const resposta = dispatch.ok
      ? 'Pesquisa iniciada agora. Vou consultar as fontes públicas do executor e registrar os perfis verificáveis em "Para aprovar" com mensagem em rascunho. Nenhuma mensagem será enviada automaticamente. O resumo e eventuais bloqueios aparecerão em Atividade quando a rodada terminar.'
      : `Guardei seu pedido, mas não consegui iniciar a pesquisa imediatamente (${dispatch.motivo}). Verifique o secret HAGAV_GITHUB_ACTIONS_TOKEN e a permissão Actions no Cloudflare. Nenhuma pesquisa foi executada e nenhuma mensagem foi enviada.`;
    const linha = await gravar(config, 'robo', resposta, {
      resposta_a: recado?.id || null,
      modo: dispatch.ok ? 'pesquisa_disparada' : 'pesquisa_nao_disparada',
    }).catch(() => null);
    return json({
      ok: true,
      mensagens: [recado, linha].filter(Boolean),
      resposta_agora: Boolean(linha),
      pesquisa_disparada: dispatch.ok,
    });
  }

  const apiKey = firstEnvValue(env, ['ANTHROPIC_API_KEY']);
  if (!apiKey) {
    const atual = await contexto(config).catch(() => ({ ultimaRodada: null }));
    const resposta = await gravar(config, 'robo', respostaSemIA(texto, atual), { resposta_a: recado?.id || null, modo: 'diagnostico_sem_ia' }).catch(() => null);
    return json({ ok: true, mensagens: [recado, resposta].filter(Boolean), resposta_agora: Boolean(resposta) });
  }

  try {
    const numeros = await contexto(config);
    const hoje = new Date().toLocaleString('pt-BR', { timeZone: 'America/Bahia' });
    const client = new Anthropic({ apiKey });
    const response = await client.beta.messages.create({
      model: MODELO,
      max_tokens: 4000,
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [
        { type: 'text', text: INSTRUCOES },
        { type: 'text', text: `Situação da prospecção em ${hoje}:\n${numeros.texto}` },
      ],
      messages: [{ role: 'user', content: texto }],
    });
    const resposta = response.stop_reason === 'refusal'
      ? 'Não consigo ajudar com isso. Me diga o que mudar na prospecção ou o que você quer saber dela.'
      : response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    const linha = resposta ? await gravar(config, 'robo', resposta, { resposta_a: recado?.id || null }) : null;
    return json({ ok: true, mensagens: [recado, linha].filter(Boolean), resposta_agora: Boolean(linha) });
  } catch {
    const atual = await contexto(config).catch(() => ({ ultimaRodada: null }));
    const resposta = await gravar(config, 'robo', respostaSemIA(texto, atual), { resposta_a: recado?.id || null, modo: 'diagnostico_fallback' }).catch(() => null);
    return json({ ok: true, mensagens: [recado, resposta].filter(Boolean), resposta_agora: Boolean(resposta) });
  }
}
