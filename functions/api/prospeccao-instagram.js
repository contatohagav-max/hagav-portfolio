// Envia uma mensagem de prospeccao aprovada pela equipe usando a Instagram Messaging API.
// O envio so e permitido quando a pessoa iniciou a conversa e o webhook registrou o ID oficial.

import { authenticateRequest, firstEnvValue, getSupabaseConfig, json, stripDangerousText } from '../_utils/admin-auth.js';
import { applyRateLimit, rateLimitResponse } from '../_utils/rate-limit.js';

const MAX_MESSAGE_LENGTH = 4096;

function limparMensagem(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);
}

async function supabase(config, path, { method = 'GET', body, prefer } = {}) {
  const headers = {
    apikey: config.serviceRoleKey,
    authorization: `Bearer ${config.serviceRoleKey}`,
    'content-type': 'application/json; charset=utf-8',
  };
  if (prefer) headers.Prefer = prefer;
  const response = await fetch(`${config.url}/rest/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!response.ok) {
    const error = new Error(`supabase_${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

async function marcarFalha(config, messageId, erro) {
  await supabase(config, `prospect_messages?id=eq.${encodeURIComponent(messageId)}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: { status: 'falhou', erro: stripDangerousText(erro, 500) || 'falha_no_envio_instagram' },
  }).catch(() => null);
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env, {
    requiredRoles: ['admin', 'comercial'],
    allowBearer: true,
    allowCookie: true,
  });
  if (!auth.ok) return json({ ok: false, error: auth.reason || 'unauthorized' }, auth.status || 401);

  const rate = applyRateLimit({
    namespace: 'prospeccao-instagram',
    key: auth.actor.id || auth.actor.email || 'anon',
    limit: 30,
    windowMs: 10 * 60 * 1000,
  });
  if (!rate.ok) return rateLimitResponse({ ok: false, error: 'rate_limited' }, rate);

  const config = getSupabaseConfig(env);
  const accessToken = firstEnvValue(env, [
    'INSTAGRAM_ACCESS_TOKEN',
    'META_INSTAGRAM_ACCESS_TOKEN',
    'META_INSTAGRAM_USER_ACCESS_TOKEN',
  ]);
  const instagramAccountId = firstEnvValue(env, [
    'INSTAGRAM_BUSINESS_ACCOUNT_ID',
    'META_INSTAGRAM_BUSINESS_ACCOUNT_ID',
    'META_INSTAGRAM_USER_ID',
  ]);
  const apiVersion = firstEnvValue(env, ['INSTAGRAM_API_VERSION', 'META_GRAPH_API_VERSION']) || 'v25.0';
  const graphHost = firstEnvValue(env, ['INSTAGRAM_GRAPH_HOST']) || 'graph.instagram.com';

  if (!config.url || !config.serviceRoleKey) return json({ ok: false, error: 'supabase_not_configured' }, 503);
  if (!accessToken || !instagramAccountId) {
    return json({
      ok: false,
      error: 'instagram_not_configured',
      message: 'Integração Instagram não configurada. Adicione a conta profissional e o token oficial no Cloudflare.',
    }, 503);
  }

  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400); }

  const prospectId = stripDangerousText(String(body?.prospect_id || ''), 120);
  const messageId = stripDangerousText(String(body?.message_id || ''), 120);
  if (!prospectId || !messageId) return json({ ok: false, error: 'dados_incompletos', message: 'Prospect e mensagem são obrigatórios.' }, 400);

  let prospect;
  let mensagem;
  try {
    const [prospects, mensagens] = await Promise.all([
      supabase(config, `prospects?id=eq.${encodeURIComponent(prospectId)}&select=id,nome,status,tentativas,respondeu_em,sinais&limit=1`),
      supabase(config, `prospect_messages?id=eq.${encodeURIComponent(messageId)}&select=id,prospect_id,canal,direcao,status,corpo,etapa&limit=1`),
    ]);
    prospect = prospects?.[0];
    mensagem = mensagens?.[0];
  } catch {
    return json({ ok: false, error: 'dados_indisponiveis', message: 'Não foi possível carregar a mensagem para envio.' }, 502);
  }

  if (!prospect) return json({ ok: false, error: 'prospect_nao_encontrado', message: 'Prospect não encontrado.' }, 404);
  if (!mensagem || mensagem.prospect_id !== prospect.id) return json({ ok: false, error: 'mensagem_nao_encontrada', message: 'Mensagem não encontrada para este prospect.' }, 404);
  if (mensagem.canal !== 'instagram' || mensagem.direcao !== 'saida') {
    return json({ ok: false, error: 'mensagem_nao_instagram', message: 'Esta mensagem não está configurada para Instagram.' }, 400);
  }
  if (!['rascunho', 'agendado'].includes(mensagem.status)) {
    return json({ ok: false, error: 'mensagem_ja_processada', message: 'Esta mensagem já foi processada ou não está aguardando aprovação.' }, 409);
  }

  const recipientId = stripDangerousText(String(prospect.sinais?.meta_instagram_user_id || ''), 160);
  if (!recipientId) {
    return json({
      ok: false,
      error: 'instagram_conversa_nao_vinculada',
      message: 'Envio bloqueado: aguarde a pessoa iniciar a conversa pelo Instagram para vincular o chat oficial.',
    }, 403);
  }

  let entradasRecentes = [];
  try {
    entradasRecentes = await supabase(config, `prospect_messages?prospect_id=eq.${encodeURIComponent(prospect.id)}&canal=eq.instagram&direcao=eq.entrada&status=eq.recebido&order=recebido_em.desc&limit=1`);
  } catch {
    return json({ ok: false, error: 'historico_indisponivel', message: 'Não foi possível confirmar a janela de atendimento do Instagram.' }, 502);
  }
  const ultimaEntrada = entradasRecentes?.[0]?.recebido_em ? new Date(entradasRecentes[0].recebido_em).getTime() : 0;
  const janelaDeAtendimento = ultimaEntrada > 0 && (Date.now() - ultimaEntrada) < 24 * 60 * 60 * 1000;
  if (!janelaDeAtendimento) {
    return json({
      ok: false,
      error: 'instagram_janela_expirada',
      message: 'Envio bloqueado: a janela oficial de atendimento do Instagram expirou. Aguarde uma nova mensagem da pessoa.',
    }, 403);
  }

  const corpo = limparMensagem(typeof body?.corpo === 'string' ? body.corpo : mensagem.corpo);
  if (!corpo) return json({ ok: false, error: 'mensagem_vazia', message: 'Escreva uma mensagem antes de enviar.' }, 400);

  let reservada;
  try {
    reservada = await supabase(config, `prospect_messages?id=eq.${encodeURIComponent(messageId)}&status=in.(rascunho,agendado)`, {
      method: 'PATCH',
      prefer: 'return=representation',
      body: { status: 'enviando', corpo, erro: null },
    });
  } catch {
    return json({ ok: false, error: 'mensagem_nao_reservada', message: 'Não foi possível reservar esta mensagem para envio.' }, 409);
  }
  if (!reservada?.length) {
    return json({ ok: false, error: 'mensagem_ja_processada', message: 'Esta mensagem já está sendo processada ou não está aguardando aprovação.' }, 409);
  }

  const endpoint = `https://${graphHost}/${encodeURIComponent(apiVersion)}/${encodeURIComponent(instagramAccountId)}/messages`;
  let providerResponse;
  try {
    providerResponse = await fetch(endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        recipient: { id: recipientId },
        message: { text: corpo },
      }),
    });
  } catch {
    await marcarFalha(config, messageId, 'provedor_indisponivel');
    return json({ ok: false, error: 'instagram_indisponivel', message: 'Não foi possível conectar ao Instagram agora.' }, 502);
  }

  const responseText = await providerResponse.text();
  let responseData = null;
  try { responseData = responseText ? JSON.parse(responseText) : null; } catch { responseData = null; }
  const providerMessageId = stripDangerousText(String(responseData?.message_id || responseData?.messages?.[0]?.id || ''), 240);
  if (!providerResponse.ok || !providerMessageId) {
    const providerError = responseData?.error?.message || `instagram_http_${providerResponse.status}`;
    await marcarFalha(config, messageId, providerError);
    return json({ ok: false, error: 'instagram_recusou_envio', message: 'O Instagram não aceitou o envio. Verifique a conta profissional e as permissões da Meta.' }, 502);
  }

  const agora = new Date().toISOString();
  try {
    const updated = await supabase(config, `prospect_messages?id=eq.${encodeURIComponent(messageId)}&status=eq.enviando`, {
      method: 'PATCH',
      prefer: 'return=representation',
      body: { status: 'enviado', corpo, enviado_em: agora, provider_message_id: providerMessageId, erro: null },
    });
    if (!updated?.length) return json({
      ok: false,
      error: 'status_nao_atualizado',
      message: 'O Instagram enviou a mensagem, mas o painel não atualizou o status. Não clique novamente; verifique o registro.',
      provider_message_id: providerMessageId,
    }, 502);
    const updatedProspect = await supabase(config, `prospects?id=eq.${encodeURIComponent(prospect.id)}`, {
      method: 'PATCH',
      prefer: 'return=representation',
      body: {
        status: 'em_sequencia',
        ultimo_contato_em: agora,
        tentativas: Math.max(Number(prospect.tentativas || 0), Number(mensagem.etapa || 1)),
      },
    });
    return json({ ok: true, mensagem: updated[0], prospect: updatedProspect?.[0] || null, modo_envio: 'janela_24h' });
  } catch {
    return json({
      ok: false,
      error: 'status_nao_atualizado',
      message: 'O Instagram enviou a mensagem, mas o painel não atualizou o status. Não clique novamente; verifique o registro.',
      provider_message_id: providerMessageId,
    }, 502);
  }
}
