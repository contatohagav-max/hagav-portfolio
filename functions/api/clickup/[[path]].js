// HAGAV - rotas do espelho do ClickUp.
//
// GET  /api/clickup/estado                 -> se esta ligado, ultima sincronizacao, pastas e status das listas
// POST /api/clickup/sincronizar            -> puxa todas as tarefas do espaco Clientes
// POST /api/clickup/tarefas/:id/status     -> muda o status da tarefa no ClickUp e atualiza a demanda
// POST /api/clickup/clientes               -> liga um cliente a uma pasta, ou cria pasta + lista Demandas
// POST /api/clickup/webhook/ativar         -> pede ao ClickUp para avisar a cada mudanca
// POST /api/clickup/webhook                -> recebe os avisos do ClickUp (assinados)
//
// A logica fica em functions/_utils/clickup.js.

import { authenticateRequest, getClientIp, getSupabaseConfig, json } from '../../_utils/admin-auth.js';
import { applyRateLimit, rateLimitResponse } from '../../_utils/rate-limit.js';
import {
  ClickUpErro,
  ativarWebhook,
  criarBanco,
  estadoPublico,
  lerEstado,
  ligarCliente,
  mudarStatus,
  receberWebhook,
  sincronizarTudo,
} from '../../_utils/clickup.js';

const LEITURA = [];
const OPERACAO = ['admin', 'comercial', 'operacao'];
const GESTAO = ['admin', 'comercial'];

const MENSAGENS = {
  unauthenticated: 'Sua sessão expirou. Entre de novo no painel.',
  forbidden: 'Seu perfil não pode fazer isso.',
  clickup_nao_configurado: 'Falta o token do ClickUp nas variáveis do Cloudflare (CLICKUP_API_TOKEN).',
  clickup_token_invalido: 'O ClickUp recusou o token. Gere um novo e troque no Cloudflare.',
  clickup_limite: 'O ClickUp pediu uma pausa. Tente de novo em um minuto.',
  clickup_sem_resposta: 'O ClickUp não respondeu. Tente de novo.',
  clickup_sem_espaco_clientes: 'Não achei o espaço "Clientes" no ClickUp.',
  clickup_nao_encontrado: 'Não achei isso no ClickUp.',
  clickup_erro: 'O ClickUp devolveu um erro.',
  clickup_webhook_sem_segredo: 'O ClickUp não confirmou o aviso automático.',
  migracao_pendente: 'Falta rodar a migração 20261210_clickup_espelho.sql no Supabase.',
  banco_erro: 'Não foi possível gravar no banco.',
  supabase_not_configured: 'O Supabase não está configurado nesta função.',
  status_invalido: 'Esse status não existe nessa lista do ClickUp.',
  demanda_nao_encontrada: 'Demanda não encontrada.',
  cliente_nao_encontrado: 'Cliente não encontrado.',
  cliente_ja_ligado: 'Esse cliente já tem pasta no ClickUp.',
  pasta_obrigatoria: 'Escolha uma pasta do ClickUp ou peça para criar uma.',
  sigla_em_uso: 'Essa sigla já é de outro cliente.',
  dados_invalidos: 'Dados inválidos.',
  rate_limited: 'Muitas tentativas seguidas. Aguarde um pouco.',
  rota_nao_encontrada: 'Rota não encontrada.',
};

function erro(code, status, extra = {}) {
  return json({ ok: false, error: code, message: MENSAGENS[code] || 'Não foi possível concluir.', ...extra }, status);
}

async function lerJson(request) {
  const texto = await request.text();
  if (texto.length > 20000) throw new ClickUpErro(413, 'dados_invalidos');
  try {
    return texto ? JSON.parse(texto) : {};
  } catch {
    throw new ClickUpErro(400, 'dados_invalidos');
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_CLICKUP = /^[A-Za-z0-9_-]{1,40}$/;

export async function onRequest(context) {
  const { request, env, params } = context;
  const url = new URL(request.url);
  const metodo = request.method.toUpperCase();
  const partes = (Array.isArray(params?.path) ? params.path : [params?.path]).filter(Boolean).map(String);
  const rota = partes.join('/');

  const config = getSupabaseConfig(env);
  if (!config.url || !config.serviceRoleKey) return erro('supabase_not_configured', 503);
  const sb = criarBanco(config);

  try {
    // Aviso do ClickUp: sem sessao, so assinatura.
    if (rota === 'webhook' && metodo === 'POST') {
      const limite = applyRateLimit({ namespace: 'clickup-webhook', key: getClientIp(request) || 'x', limit: 240, windowMs: 60000 });
      if (!limite.ok) return rateLimitResponse({ ok: false, error: 'rate_limited' }, limite);
      const corpo = await request.text();
      if (corpo.length > 200000) return erro('dados_invalidos', 413);
      return json(await receberWebhook({ env, sb, corpo, assinatura: request.headers.get('x-signature') }));
    }

    const precisa = rota === 'estado' ? LEITURA : rota === 'clientes' || rota === 'webhook/ativar' ? GESTAO : OPERACAO;
    const auth = await authenticateRequest(request, env, { requiredRoles: precisa });
    if (!auth.ok) return erro(auth.reason === 'forbidden' ? 'forbidden' : 'unauthenticated', auth.status || 401);

    if (rota === 'estado' && metodo === 'GET') {
      return json({ ok: true, ...estadoPublico(await lerEstado(sb).catch((e) => {
        if (e instanceof ClickUpErro && e.code === 'migracao_pendente') throw e;
        return {};
      }), env) });
    }

    if (metodo !== 'POST') return erro('rota_nao_encontrada', 404);

    const limite = applyRateLimit({ namespace: 'clickup', key: auth.actor?.id || getClientIp(request) || 'x', limit: 20, windowMs: 60000 });
    if (!limite.ok) return rateLimitResponse({ ok: false, error: 'rate_limited', message: MENSAGENS.rate_limited }, limite);

    if (rota === 'sincronizar') {
      return json({ ok: true, ...(await sincronizarTudo({ env, sb })) });
    }

    const mudanca = rota.match(/^tarefas\/([^/]+)\/status$/);
    if (mudanca) {
      const taskId = decodeURIComponent(mudanca[1]);
      const corpo = await lerJson(request);
      const status = String(corpo.status || '').trim().slice(0, 60);
      if (!ID_CLICKUP.test(taskId) || !status) return erro('dados_invalidos', 400);
      return json(await mudarStatus({ env, sb, taskId, status }));
    }

    if (rota === 'clientes') {
      const corpo = await lerJson(request);
      const dealId = String(corpo.deal_id || '');
      const pastaId = corpo.pasta_id ? String(corpo.pasta_id) : '';
      if (!UUID.test(dealId) || (pastaId && !ID_CLICKUP.test(pastaId))) return erro('dados_invalidos', 400);
      return json(await ligarCliente({ env, sb, dealId, pastaId, sigla: corpo.sigla, criar: corpo.criar === true }));
    }

    if (rota === 'webhook/ativar') {
      return json(await ativarWebhook({ env, sb, origem: url.origin }));
    }

    return erro('rota_nao_encontrada', 404);
  } catch (falha) {
    if (falha instanceof ClickUpErro) return erro(falha.code, falha.status, falha.details ? { details: falha.details } : {});
    console.error('[HAGAV][ClickUp]', falha);
    return erro('clickup_erro', 500);
  }
}
