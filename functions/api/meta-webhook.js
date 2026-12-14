// Recebe mensagens de entrada da Meta (WhatsApp Cloud API e Instagram Messaging API).
// O endpoint nao envia mensagens: apenas registra a resposta, para a equipe assumir.

import { firstEnvValue, getSupabaseConfig, json } from '../_utils/admin-auth.js';

const MAX_BODY = 8000;
const OPT_OUT = /\b(sair|stop|pare|parar|remover|nao quero|não quero|descadastrar|descadastro)\b/i;

function clean(value, max = MAX_BODY) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function digits(value) {
  return String(value || '').replace(/\D/g, '');
}

function phoneVariants(value) {
  const normalized = digits(value);
  if (!normalized) return [];
  const values = new Set([normalized]);
  if (normalized.startsWith('55')) values.add(normalized.slice(2));
  else values.add(`55${normalized}`);
  return [...values].filter((item) => item.length >= 10);
}

function headerSignature(request) {
  return String(request.headers.get('x-hub-signature-256') || '').trim();
}

async function hmacHex(secret, body) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function signatureMatches(request, env, body) {
  const secret = firstEnvValue(env, ['META_APP_SECRET', 'META_WEBHOOK_APP_SECRET']);
  const received = headerSignature(request);
  if (!secret || !received.startsWith('sha256=')) return false;
  const expected = `sha256=${await hmacHex(secret, body)}`;
  return received.length === expected.length && received === expected;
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
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  if (!response.ok) throw new Error(`supabase_${response.status}`);
  return data;
}

function textFromMessage(message) {
  if (message?.text?.body) return clean(message.text.body);
  if (message?.button?.text) return clean(message.button.text);
  if (message?.interactive?.button_reply?.title) return clean(message.interactive.button_reply.title);
  if (message?.interactive?.list_reply?.title) return clean(message.interactive.list_reply.title);
  return 'Mensagem recebida pelo canal conectado.';
}

function isOptOut(value) {
  return OPT_OUT.test(String(value || '').normalize('NFKC'));
}

function metaSignals(prospect, channel, providerId) {
  const current = prospect?.sinais && typeof prospect.sinais === 'object' ? prospect.sinais : {};
  const key = channel === 'instagram' ? 'meta_instagram_user_id' : 'meta_whatsapp_user_id';
  return { ...current, [key]: providerId, [`${channel}_ultimo_webhook_em`]: new Date().toISOString() };
}

async function findByPhone(config, value) {
  const variants = phoneVariants(value);
  if (!variants.length) return null;
  const filter = variants.map((item) => `whatsapp.eq.${item}`).join(',');
  const rows = await supabase(config, `prospects?select=*&or=${encodeURIComponent(`(${filter})`)}&limit=1`);
  return rows?.[0] || null;
}

async function findByInstagramId(config, value) {
  const id = clean(value, 120);
  if (!id) return null;
  const rows = await supabase(config, `prospects?select=*&sinais->>meta_instagram_user_id=eq.${encodeURIComponent(id)}&limit=1`);
  return rows?.[0] || null;
}

async function createUnknownProspect(config, channel, providerId, contact = {}) {
  const phone = channel === 'whatsapp' ? digits(contact.phone || providerId) : '';
  const instagramId = channel === 'instagram' ? clean(providerId, 120) : '';
  const nome = clean(contact.name || (channel === 'instagram' ? 'Contato do Instagram' : 'Contato do WhatsApp'), 160);
  const sinais = channel === 'instagram'
    ? { meta_instagram_user_id: instagramId, primeiro_contato_via: 'meta_webhook' }
    : { meta_whatsapp_user_id: phone, primeiro_contato_via: 'meta_webhook' };
  const row = {
    dedupe_key: channel === 'instagram' ? `ig-meta:${instagramId}` : `wa-meta:${phone}`,
    status: 'quer_conversar',
    nome,
    empresa: null,
    perfil: null,
    nicho: null,
    instagram: null,
    email: null,
    whatsapp: phone || null,
    site: null,
    fonte: channel,
    fonte_url: null,
    score: 0,
    score_motivos: 'Contato recebido pelo canal oficial da Meta.',
    momento: 'sem_sinal',
    sinais,
    resumo: 'Contato recebido pelo webhook oficial da Meta; completar dados no painel.',
    canal: channel,
    responsavel: null,
    respondeu_em: new Date().toISOString(),
  };
  const rows = await supabase(config, 'prospects', { method: 'POST', prefer: 'return=representation', body: row });
  return rows?.[0] || row;
}

async function locateProspect(config, channel, providerId, contact) {
  const found = channel === 'instagram'
    ? await findByInstagramId(config, providerId)
    : await findByPhone(config, contact.phone || providerId);
  return found || createUnknownProspect(config, channel, providerId, contact);
}

async function alreadyRecorded(config, providerMessageId) {
  if (!providerMessageId) return false;
  const rows = await supabase(config, `prospect_messages?select=id&provider_message_id=eq.${encodeURIComponent(providerMessageId)}&limit=1`);
  return Boolean(rows?.length);
}

async function cancelPending(config, prospectId) {
  await supabase(config, `prospect_messages?prospect_id=eq.${encodeURIComponent(prospectId)}&direcao=eq.saida&status=in.(agendado,rascunho)`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: { status: 'cancelado', erro: 'cancelado por resposta recebida via Meta' },
  }).catch(() => null);
}

async function addSuppression(config, values) {
  const rows = values.filter(Boolean).map((valor) => ({ valor, motivo: 'descadastro_meta' }));
  if (!rows.length) return;
  await supabase(config, 'outreach_suppression', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: rows }).catch(() => null);
}

async function notify(config, prospect, channel, body) {
  await supabase(config, 'admin_notifications', {
    method: 'POST',
    prefer: 'return=minimal',
    body: {
      tipo: 'quer_conversar',
      titulo: `Nova resposta no ${channel === 'instagram' ? 'Instagram' : 'WhatsApp'}`,
      corpo: `${prospect.nome}: ${body}`,
      link: `/admin/prospeccao/?id=${encodeURIComponent(prospect.id)}`,
      prospect_id: prospect.id,
    },
  }).catch(() => null);
}

async function registerInbound(config, { channel, providerMessageId, providerUserId, threadId, body, contact }) {
  if (!providerUserId || !providerMessageId || !body) return { ignored: true, reason: 'evento_incompleto' };
  if (await alreadyRecorded(config, providerMessageId)) return { ignored: true, reason: 'evento_duplicado' };

  const prospect = await locateProspect(config, channel, providerUserId, contact);
  const receivedAt = new Date().toISOString();
  const optOut = isOptOut(body);
  const sinais = metaSignals(prospect, channel, providerUserId);
  const status = optOut ? 'descadastrado' : (prospect.status === 'convertido' ? prospect.status : 'quer_conversar');
  const messageRows = await supabase(config, 'prospect_messages', {
    method: 'POST',
    prefer: 'return=representation,resolution=ignore-duplicates',
    body: {
      prospect_id: prospect.id,
      canal: channel,
      direcao: 'entrada',
      etapa: 0,
      corpo: body,
      status: 'recebido',
      recebido_em: receivedAt,
      provider_message_id: providerMessageId,
      thread_id: threadId || providerUserId,
      classificacao: optOut ? 'descadastro' : 'interessado',
      resumo: optOut ? 'Descadastro recebido automaticamente.' : 'Resposta recebida pelo canal oficial da Meta.',
    },
  });

  await supabase(config, `prospects?id=eq.${encodeURIComponent(prospect.id)}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: {
      status,
      respondeu_em: receivedAt,
      ultima_resposta: body,
      resumo_resposta: optOut ? 'Pediu para não receber mensagens' : 'Quer conversar',
      sinais,
    },
  });
  await cancelPending(config, prospect.id);
  if (optOut) {
    await addSuppression(config, [
      channel === 'whatsapp' ? digits(prospect.whatsapp || providerUserId) : '',
      channel === 'instagram' && prospect.instagram ? `@${String(prospect.instagram).toLowerCase()}` : '',
    ]);
  } else {
    await notify(config, prospect, channel, body);
  }
  return { prospect_id: prospect.id, message_id: messageRows?.[0]?.id || null, opt_out: optOut };
}

function whatsappEvents(payload) {
  const events = [];
  for (const entry of payload?.entry || []) {
    for (const change of entry?.changes || []) {
      const value = change?.value || {};
      for (const message of value.messages || []) {
        const contact = (value.contacts || []).find((item) => item.wa_id === message.from) || {};
        events.push({
          channel: 'whatsapp',
          providerMessageId: message.id,
          providerUserId: message.from,
          threadId: value.metadata?.phone_number_id || message.from,
          body: textFromMessage(message),
          contact: { phone: message.from, name: contact.profile?.name || '' },
        });
      }
    }
  }
  return events;
}

function instagramEvents(payload) {
  const events = [];
  for (const entry of payload?.entry || []) {
    for (const item of entry?.messaging || []) {
      if (!item?.message || item?.message?.is_echo) continue;
      events.push({
        channel: 'instagram',
        providerMessageId: item.message.mid,
        providerUserId: item.sender?.id,
        threadId: item.sender?.id,
        body: textFromMessage(item.message),
        contact: { name: '' },
      });
    }
    for (const change of entry?.changes || []) {
      if (change?.field !== 'messages') continue;
      for (const message of change?.value?.messages || []) {
        events.push({
          channel: 'instagram',
          providerMessageId: message.mid || message.id,
          providerUserId: message.from?.id || change.value?.sender?.id,
          threadId: message.thread_id || message.from?.id,
          body: textFromMessage(message),
          contact: { name: '' },
        });
      }
    }
  }
  return events;
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge');
  const expected = firstEnvValue(env, ['META_WEBHOOK_VERIFY_TOKEN']);
  if (mode === 'subscribe' && expected && token === expected && challenge) {
    return new Response(challenge, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
  return json({ ok: false, error: 'webhook_verification_failed' }, 403);
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const raw = await request.text();
  if (raw.length > 300000) return json({ ok: false, error: 'payload_too_large' }, 413);
  if (!(await signatureMatches(request, env, raw))) return json({ ok: false, error: 'invalid_signature' }, 403);

  const config = getSupabaseConfig(env);
  if (!config.url || !config.serviceRoleKey) return json({ ok: false, error: 'supabase_not_configured' }, 503);
  let payload;
  try { payload = raw ? JSON.parse(raw) : {}; } catch { return json({ ok: false, error: 'invalid_json' }, 400); }

  const events = payload.object === 'whatsapp_business_account'
    ? whatsappEvents(payload)
    : instagramEvents(payload);
  const resultados = [];
  for (const event of events) {
    try { resultados.push(await registerInbound(config, event)); } catch (error) {
      console.error('[meta-webhook] inbound_failed', error?.message || error);
    }
  }
  return json({ ok: true, processados: resultados.length, resultados });
}
