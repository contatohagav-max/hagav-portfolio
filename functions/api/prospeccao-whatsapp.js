// Envia uma mensagem de prospeccao aprovada pela equipe usando a WhatsApp Cloud API.
// O token fica somente nas variaveis do Cloudflare; nunca e devolvido ao painel.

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

function normalizarWhatsapp(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('55')) return digits.length >= 12 && digits.length <= 15 ? digits : '';
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return '';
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
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = new Error(`supabase_${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

async function marcarFalha(config, messageId, erro) {
  try {
    await supabase(config, `prospect_messages?id=eq.${encodeURIComponent(messageId)}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: { status: 'falhou', erro: stripDangerousText(erro, 500) || 'falha_no_envio_whatsapp' },
    });
  } catch {
    // O erro original do provedor e mais importante para a resposta; nao mascarar aqui.
  }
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
    namespace: 'prospeccao-whatsapp',
    key: auth.actor.id || auth.actor.email || 'anon',
    limit: 30,
    windowMs: 10 * 60 * 1000,
  });
  if (!rate.ok) return rateLimitResponse({ ok: false, error: 'rate_limited' }, rate);

  const config = getSupabaseConfig(env);
  const accessToken = firstEnvValue(env, [
    'WHATSAPP_ACCESS_TOKEN',
    'META_WHATSAPP_ACCESS_TOKEN',
    'WHATSAPP_CLOUD_API_TOKEN',
  ]);
  const phoneNumberId = firstEnvValue(env, [
    'WHATSAPP_PHONE_NUMBER_ID',
    'META_WHATSAPP_PHONE_NUMBER_ID',
  ]);
  const apiVersion = firstEnvValue(env, ['WHATSAPP_API_VERSION', 'META_GRAPH_API_VERSION']) || 'v25.0';

  if (!config.url || !config.serviceRoleKey) return json({ ok: false, error: 'supabase_not_configured' }, 503);
  if (!accessToken || !phoneNumberId) {
    return json({
      ok: false,
      error: 'whatsapp_not_configured',
      message: 'Integração WhatsApp não configurada. Adicione o token e o ID do número no Cloudflare.',
    }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'invalid_json' }, 400);
  }

  const prospectId = stripDangerousText(String(body?.prospect_id || ''), 120);
  const messageId = stripDangerousText(String(body?.message_id || ''), 120);
  if (!prospectId || !messageId) return json({ ok: false, error: 'dados_incompletos', message: 'Prospect e mensagem são obrigatórios.' }, 400);

  let prospect;
  let mensagem;
  try {
    const [prospects, mensagens] = await Promise.all([
      supabase(config, `prospects?id=eq.${encodeURIComponent(prospectId)}&select=id,nome,whatsapp,status,tentativas,respondeu_em,sinais&limit=1`),
      supabase(config, `prospect_messages?id=eq.${encodeURIComponent(messageId)}&select=id,prospect_id,canal,direcao,status,corpo,etapa&limit=1`),
    ]);
    prospect = prospects?.[0];
    mensagem = mensagens?.[0];
  } catch {
    return json({ ok: false, error: 'dados_indisponiveis', message: 'Não foi possível carregar a mensagem para envio.' }, 502);
  }

  if (!prospect) return json({ ok: false, error: 'prospect_nao_encontrado', message: 'Prospect não encontrado.' }, 404);
  if (!mensagem || mensagem.prospect_id !== prospect.id) return json({ ok: false, error: 'mensagem_nao_encontrada', message: 'Mensagem não encontrada para este prospect.' }, 404);
  if (mensagem.canal !== 'whatsapp' || mensagem.direcao !== 'saida') {
    return json({ ok: false, error: 'mensagem_nao_whatsapp', message: 'Esta mensagem não está configurada para WhatsApp.' }, 400);
  }
  if (mensagem.status !== 'rascunho') {
    return json({ ok: false, error: 'mensagem_ja_processada', message: 'Esta mensagem já foi processada ou não está aguardando aprovação.' }, 409);
  }

  const corpo = limparMensagem(typeof body?.corpo === 'string' ? body.corpo : mensagem.corpo);
  const to = normalizarWhatsapp(prospect.whatsapp);
  if (!to) return json({ ok: false, error: 'whatsapp_invalido', message: 'Este prospect não tem um WhatsApp válido para envio.' }, 400);
  if (!corpo) return json({ ok: false, error: 'mensagem_vazia', message: 'Escreva uma mensagem antes de enviar.' }, 400);

  const [entradasRecentes] = await Promise.all([
    supabase(config, `prospect_messages?prospect_id=eq.${encodeURIComponent(prospect.id)}&canal=eq.whatsapp&direcao=eq.entrada&status=eq.recebido&order=recebido_em.desc&limit=1`).catch(() => []),
  ]);
  const ultimaEntrada = entradasRecentes?.[0]?.recebido_em ? new Date(entradasRecentes[0].recebido_em).getTime() : 0;
  const janelaDeAtendimento = ultimaEntrada > 0 && (Date.now() - ultimaEntrada) < 24 * 60 * 60 * 1000;
  const optIn = Boolean(prospect.sinais?.whatsapp?.opt_in);
  if (!janelaDeAtendimento && !optIn) {
    return json({
      ok: false,
      error: 'whatsapp_opt_in_ausente',
      message: 'Envio bloqueado: registre o opt-in do WhatsApp ou aguarde a pessoa iniciar a conversa.',
    }, 403);
  }

  const templateName = firstEnvValue(env, ['WHATSAPP_TEMPLATE_NAME', 'META_WHATSAPP_TEMPLATE_NAME']);
  const templateLanguage = firstEnvValue(env, ['WHATSAPP_TEMPLATE_LANGUAGE', 'META_WHATSAPP_TEMPLATE_LANGUAGE']) || 'pt_BR';
  if (!janelaDeAtendimento && !templateName) {
    return json({
      ok: false,
      error: 'whatsapp_template_not_configured',
      message: 'Envio bloqueado: configure um template aprovado da Meta para mensagens iniciadas pela empresa.',
    }, 503);
  }

  // Reserva o rascunho antes do provedor para impedir duplo clique e concorrencia.
  let reservada;
  try {
    reservada = await supabase(config, `prospect_messages?id=eq.${encodeURIComponent(messageId)}&status=eq.rascunho`, {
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

  const endpoint = `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(phoneNumberId)}/messages`;
  let providerResponse;
  try {
    providerResponse = await fetch(endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(janelaDeAtendimento ? {
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { preview_url: false, body: corpo },
      } : {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: templateName,
          language: { code: templateLanguage },
        },
      }),
    });
  } catch {
    await marcarFalha(config, messageId, 'provedor_indisponivel');
    return json({ ok: false, error: 'whatsapp_indisponivel', message: 'Não foi possível conectar ao WhatsApp agora.' }, 502);
  }

  const responseText = await providerResponse.text();
  let responseData = null;
  try {
    responseData = responseText ? JSON.parse(responseText) : null;
  } catch {
    responseData = null;
  }
  if (!providerResponse.ok || !responseData?.messages?.[0]?.id) {
    const providerError = responseData?.error?.message || `whatsapp_http_${providerResponse.status}`;
    await marcarFalha(config, messageId, providerError);
    return json({ ok: false, error: 'whatsapp_recusou_envio', message: 'O WhatsApp não aceitou o envio. Verifique o número e a configuração da Meta.' }, 502);
  }

  const agora = new Date().toISOString();
  const providerMessageId = stripDangerousText(String(responseData.messages[0].id || ''), 240);
  try {
    const updated = await supabase(config, `prospect_messages?id=eq.${encodeURIComponent(messageId)}&status=eq.enviando`, {
      method: 'PATCH',
      prefer: 'return=representation',
      body: {
        status: 'enviado',
        corpo,
        enviado_em: agora,
        provider_message_id: providerMessageId,
        erro: null,
      },
    });
    if (!updated?.length) return json({
      ok: false,
      error: 'status_nao_atualizado',
      message: 'O WhatsApp enviou a mensagem, mas o painel não atualizou o status. Não clique novamente; verifique o registro.',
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
    return json({
      ok: true,
      mensagem: updated[0],
      prospect: updatedProspect?.[0] || null,
      modo_envio: janelaDeAtendimento ? 'janela_24h' : 'template_aprovado',
    });
  } catch {
    return json({
      ok: false,
      error: 'status_nao_atualizado',
      message: 'O WhatsApp enviou a mensagem, mas o painel não atualizou o status. Não clique novamente; verifique o registro.',
      provider_message_id: providerMessageId,
    }, 502);
  }
}
