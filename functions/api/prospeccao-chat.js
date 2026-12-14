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

const INSTRUCOES = `Você é o robô de prospecção da HAGAV, estúdio brasileiro que funciona como operação audiovisual terceirizada (edição recorrente de Reels, criativos para anúncio, aulas e VSL; contratos a partir de R$ 3.000/mês). Você conversa com os dois sócios dentro do painel.

O que você faz a cada 3 horas: procura pessoas com chance de contratar edição de vídeo (anunciantes ativos na Biblioteca de anúncios da Meta, posts no Threads e LinkedIn de quem procura editor, projetos no Workana e 99Freelas, experts, coprodutores, agências e gestores de tráfego), escreve a primeira mensagem como rascunho e avisa quando alguém quer conversar. Nada é enviado sem a aprovação dos sócios. Emails aprovados podem entrar na sequência; Instagram e WhatsApp só enviam pela API oficial quando a pessoa iniciou a conversa, a janela de atendimento está aberta e um sócio clicar explicitamente no botão do painel.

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
  const pedidoDeBusca = /\b(procur|pesquis|oportun|encontr|fonte|onde)\w*/i.test(texto);
  const ultima = atual?.ultimaRodada;
  const resumo = ultima?.resumo ? `Última rodada registrada: ${limpar(ultima.resumo, 900)}` : 'Ainda não há uma rodada de busca registrada.';
  if (pedidoDeBusca) {
    return `Recebi seu pedido agora. Não executei uma busca nova nesta mensagem porque o executor externo de pesquisa ainda não está conectado ao chat. ${resumo}\nO painel continua mostrando apenas prospects já registrados; quando o executor estiver conectado, ele deverá informar explicitamente as fontes acessíveis e as bloqueadas.`;
  }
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
