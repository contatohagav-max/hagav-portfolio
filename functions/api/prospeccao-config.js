// Configuracao segura da cadencia do executor de prospeccao.
// A preferencia fica em automation_runs para nao exigir uma migration nova nesta etapa.

import { authenticateRequest, getSupabaseConfig, json } from '../_utils/admin-auth.js';

const CADENCIAS_VALIDAS = [30, 120, 180];
const CADENCIA_PADRAO = 180;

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
  if (!response.ok) throw new Error(`supabase_${response.status}`);
  return data;
}

async function authenticate(context) {
  const auth = await authenticateRequest(context.request, context.env, {
    requiredRoles: ['admin', 'comercial'],
    allowBearer: true,
    allowCookie: true,
  });
  if (!auth.ok) return { response: json({ ok: false, error: auth.reason || 'unauthorized' }, auth.status || 401) };
  const config = getSupabaseConfig(context.env);
  if (!config.url || !config.serviceRoleKey) return { response: json({ ok: false, error: 'supabase_not_configured' }, 503) };
  return { auth, config };
}

async function latest(config, tipo) {
  const rows = await supabase(config, `automation_runs?select=metricas,iniciado_em&tipo=eq.${tipo}&order=iniciado_em.desc&limit=1`);
  return rows?.[0] || null;
}

export async function onRequestGet(context) {
  const result = await authenticate(context);
  if (result.response) return result.response;
  try {
    const row = await latest(result.config, 'prospeccao_config');
    const cadence = CADENCIAS_VALIDAS.includes(Number(row?.metricas?.cadencia_minutos))
      ? Number(row.metricas.cadencia_minutos)
      : CADENCIA_PADRAO;
    return json({ ok: true, cadencia_minutos: cadence, atualizado_em: row?.iniciado_em || null });
  } catch {
    return json({ ok: false, error: 'nao foi possivel ler a cadencia' }, 502);
  }
}

export async function onRequestPost(context) {
  const result = await authenticate(context);
  if (result.response) return result.response;

  let body;
  try {
    body = await context.request.json();
  } catch {
    return json({ ok: false, error: 'invalid_json' }, 400);
  }

  const cadence = Number(body?.cadencia_minutos);
  if (!CADENCIAS_VALIDAS.includes(cadence)) {
    return json({ ok: false, error: 'cadencia_invalida', permitidas: CADENCIAS_VALIDAS }, 400);
  }

  try {
    await supabase(result.config, 'automation_runs', {
      method: 'POST',
      prefer: 'return=minimal',
      body: {
        tipo: 'prospeccao_config',
        status: 'ok',
        resumo: `Cadencia do executor definida para ${cadence} minutos.`,
        metricas: { cadencia_minutos: cadence, autor: result.auth.actor.email || null },
        finalizado_em: new Date().toISOString(),
      },
    });

    let solicitadaAgora = false;
    if (body?.executar_agora === true) {
      await supabase(result.config, 'automation_runs', {
        method: 'POST',
        prefer: 'return=minimal',
        body: {
          tipo: 'prospeccao_request',
          status: 'ok',
          resumo: 'Pesquisa solicitada pelo painel.',
          metricas: { autor: result.auth.actor.email || null },
          finalizado_em: new Date().toISOString(),
        },
      });
      solicitadaAgora = true;
    }
    return json({ ok: true, cadencia_minutos: cadence, solicitada_agora: solicitadaAgora });
  } catch {
    return json({ ok: false, error: 'nao foi possivel salvar a cadencia' }, 502);
  }
}
