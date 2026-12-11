// Espelho do ClickUp: chamadas para /api/clickup e regras de exibicao das demandas.

export const MINUTOS_ENTRE_SYNCS = 10;

async function chamar(caminho, { method = 'GET', body } = {}) {
  let resposta;
  try {
    resposta = await fetch(`/api/clickup/${caminho}`, {
      method,
      credentials: 'include',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    const erro = new Error('Sem conexão com o servidor. Tente de novo.');
    erro.code = 'sem_conexao';
    throw erro;
  }
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok || !dados.ok) {
    const erro = new Error(dados.message || 'Não foi possível falar com o ClickUp.');
    erro.code = dados.error || `http_${resposta.status}`;
    erro.status = resposta.status;
    throw erro;
  }
  return dados;
}

export const lerEstadoClickUp = () => chamar('estado');
export const sincronizarClickUp = () => chamar('sincronizar', { method: 'POST' });
export const mudarStatusClickUp = (taskId, status) => chamar(`tarefas/${encodeURIComponent(taskId)}/status`, { method: 'POST', body: { status } });
export const ativarAvisosClickUp = () => chamar('webhook/ativar', { method: 'POST' });
export const ligarClienteClickUp = ({ dealId, pastaId, sigla, criar = false }) => chamar('clientes', {
  method: 'POST',
  body: { deal_id: dealId, pasta_id: pastaId || undefined, sigla: sigla || undefined, criar },
});

export function syncVencida(estado, agora = Date.now()) {
  if (!estado?.configurado) return false;
  const ultima = new Date(estado.ultima_sync || 0).getTime();
  return !Number.isFinite(ultima) || agora - ultima > MINUTOS_ENTRE_SYNCS * 60000;
}

export function linkDaLista(teamId, listId) {
  if (!teamId || !listId) return '';
  return `https://app.clickup.com/${encodeURIComponent(teamId)}/v/li/${encodeURIComponent(listId)}`;
}

export function haQuanto(iso, agora = Date.now()) {
  const quando = new Date(iso || 0).getTime();
  if (!Number.isFinite(quando) || quando <= 0) return 'nunca';
  const minutos = Math.max(0, Math.round((agora - quando) / 60000));
  if (minutos < 1) return 'agora';
  if (minutos < 60) return `há ${minutos} min`;
  const horas = Math.round(minutos / 60);
  if (horas < 24) return `há ${horas} h`;
  const dias = Math.round(horas / 24);
  return `há ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
}

// Mesma regra da function: "Mateus Pontalti" -> MP, "Aldênia" -> AL.
export function siglaSugerida(nome) {
  const palavras = String(nome || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ').split(' ')
    .filter((p) => p && !['de', 'da', 'do', 'dos', 'das', 'e'].includes(p));
  if (!palavras.length) return '';
  if (palavras.length === 1) return palavras[0].slice(0, 2).toUpperCase();
  return (palavras[0][0] + palavras[1][0]).toUpperCase();
}

// "Vinícius Pereira, HIlla Bispo" -> "Vinícius, Hilla"
export function primeirosNomes(texto) {
  return String(texto || '')
    .split(',')
    .map((nome) => nome.trim().split(/\s+/)[0] || '')
    .filter(Boolean)
    .map((nome) => nome.charAt(0).toLocaleUpperCase('pt-BR') + nome.slice(1).toLocaleLowerCase('pt-BR'))
    .join(', ');
}

export function textoQuantidade(job) {
  const n = Number(job?.quantidade);
  if (!Number.isFinite(n) || n <= 0) return '';
  const titulo = String(job?.titulo || '').toLowerCase();
  if (/vers/.test(titulo)) return `${n} ${n === 1 ? 'versão' : 'versões'}`;
  if (/corte/.test(titulo)) return `${n} ${n === 1 ? 'corte' : 'cortes'}`;
  return `${n} ${n === 1 ? 'vídeo' : 'vídeos'}`;
}

export function linksDoJob(job) {
  return Array.isArray(job?.links) ? job.links.filter((l) => l && /^https?:\/\//i.test(String(l.url || ''))) : [];
}

// Clientes que ja tem demandas vindas do ClickUp: a demanda "do contrato" deles sai do quadro,
// porque o trabalho de verdade aparece tarefa por tarefa.
export function demandasDoQuadro(jobs) {
  const comClickUp = new Set(
    (jobs || []).filter((j) => j.origem === 'clickup' && j.deal_id).map((j) => j.deal_id),
  );
  return (jobs || []).filter((j) => {
    if (j.apoio || j.status === 'arquivado') return false;
    if (j.origem === 'contrato' && j.deal_id && comClickUp.has(j.deal_id)) return false;
    return true;
  });
}

// Descricao do ClickUp em texto simples (sem ** e com links mostrando so o texto).
export function descricaoLimpa(texto) {
  return String(texto || '')
    .replace(/\\_/g, '_')
    .replace(/\[([^\]]*)\]\((https?:[^)]+)\)/g, (_, rotulo, url) => (rotulo && !/^https?:/.test(rotulo) ? rotulo : url))
    .replace(/\*\*/g, '')
    .replace(/^\s*\*\s+/gm, '• ')
    .trim();
}
