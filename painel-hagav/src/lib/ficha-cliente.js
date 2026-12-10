// Ficha do cliente: tudo que a equipe precisa saber de um cliente ativo,
// guardado em deals.detalhes.ficha (sem tabela nova).
//
// Secoes:
//   sobre          pessoa de contato, Instagram, site, area e observacoes
//   idv            identidade visual: cores, fontes, logo, pasta da marca, estilo de edicao
//   notas_fiscais  notas emitidas, ligadas (ou nao) a um pagamento recebido
//   arquivos       links importantes (pastas do Drive, briefing, brutos, entregas)
//
// Cada secao e salva sozinha por salvarSecaoFicha, que le a ficha atual do banco
// antes de gravar. Assim duas pessoas editando secoes diferentes nao se atropelam,
// e o salvar do contrato (updateDeal) preserva a ficha do banco.

import { getSupabase } from '@/lib/supabase';

export const SECOES_FICHA = ['sobre', 'idv', 'notas_fiscais', 'arquivos'];

export const TIPOS_ARQUIVO = [
  { id: 'pasta', label: 'Pasta do Drive' },
  { id: 'briefing', label: 'Briefing' },
  { id: 'brutos', label: 'Material bruto' },
  { id: 'entregas', label: 'Entregas' },
  { id: 'contrato', label: 'Contrato assinado' },
  { id: 'outro', label: 'Outro' },
];

function objeto(valor) {
  if (!valor) return {};
  if (typeof valor === 'object' && !Array.isArray(valor)) return valor;
  if (typeof valor === 'string') {
    try {
      const lido = JSON.parse(valor);
      return lido && typeof lido === 'object' && !Array.isArray(lido) ? lido : {};
    } catch {
      return {};
    }
  }
  return {};
}

function texto(valor, max = 2000) {
  return String(valor ?? '').trim().slice(0, max);
}

function lista(valor) {
  return Array.isArray(valor) ? valor : [];
}

export function novoId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function hexValido(valor) {
  return HEX.test(String(valor || '').trim());
}

/** Aceita "f5a623", "#F5A623" ou "#fa3" e devolve "#f5a623"; vazio se nao for cor. */
export function normalizarHex(valor) {
  let v = String(valor || '').trim().toLowerCase();
  if (!v) return '';
  if (!v.startsWith('#')) v = `#${v}`;
  if (!HEX.test(v)) return '';
  if (v.length === 4) v = `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return v;
}

/** Garante "https://" num link digitado sem protocolo. Vazio se nao parecer link. */
export function normalizarLink(valor) {
  const v = texto(valor, 1000);
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(v)) return `https://${v}`;
  return '';
}

/** "@perfil", "perfil" ou o link do perfil viram o link do Instagram. */
export function linkInstagram(valor) {
  const v = texto(valor, 200);
  if (!v) return '';
  if (/instagram\.com\//i.test(v)) return normalizarLink(v);
  const usuario = v.replace(/^@/, '').replace(/[^\w.]/g, '');
  return usuario ? `https://www.instagram.com/${usuario}/` : '';
}

export function normalizarFicha(bruta) {
  const f = objeto(bruta);
  const sobre = objeto(f.sobre);
  const idv = objeto(f.idv);
  return {
    sobre: {
      contato_nome: texto(sobre.contato_nome, 160),
      contato_cargo: texto(sobre.contato_cargo, 120),
      instagram: texto(sobre.instagram, 200),
      site: texto(sobre.site, 300),
      area: texto(sobre.area, 160),
      observacoes: texto(sobre.observacoes, 3000),
    },
    idv: {
      cores: lista(idv.cores)
        .map((c) => ({ hex: normalizarHex(c?.hex ?? c), nome: texto(c?.nome, 60) }))
        .filter((c) => c.hex)
        .slice(0, 12),
      fontes: texto(idv.fontes, 400),
      logo_url: texto(idv.logo_url, 1000),
      pasta_marca: texto(idv.pasta_marca, 1000),
      tom_de_voz: texto(idv.tom_de_voz, 1500),
      estilo_edicao: texto(idv.estilo_edicao, 2000),
      referencias: texto(idv.referencias, 2000),
      evitar: texto(idv.evitar, 1500),
    },
    notas_fiscais: lista(f.notas_fiscais)
      .map((n) => ({
        id: texto(n?.id, 40) || novoId(),
        numero: texto(n?.numero, 60),
        emitida_em: texto(n?.emitida_em, 10),
        valor: Number(n?.valor) > 0 ? Math.round(Number(n.valor) * 100) / 100 : 0,
        link: texto(n?.link, 1000),
        entrada_id: texto(n?.entrada_id, 60),
        obs: texto(n?.obs, 500),
      }))
      .filter((n) => n.numero || n.link || n.valor)
      .sort((a, b) => String(b.emitida_em).localeCompare(String(a.emitida_em))),
    arquivos: lista(f.arquivos)
      .map((a) => ({
        id: texto(a?.id, 40) || novoId(),
        nome: texto(a?.nome, 160),
        url: texto(a?.url, 1000),
        tipo: TIPOS_ARQUIVO.some((t) => t.id === a?.tipo) ? a.tipo : 'outro',
      }))
      .filter((a) => a.url),
    atualizado_em: texto(f.atualizado_em, 40),
  };
}

export function lerFicha(row) {
  return normalizarFicha(objeto(row?.detalhes).ficha);
}

/** Quanto da ficha ja foi preenchido, para os avisos do resumo. */
export function situacaoFicha(ficha) {
  const idv = ficha?.idv || {};
  const idvPreenchida = Boolean(
    (idv.cores || []).length || idv.fontes || idv.logo_url || idv.pasta_marca || idv.estilo_edicao,
  );
  const sobre = ficha?.sobre || {};
  const sobrePreenchido = Boolean(sobre.contato_nome || sobre.instagram || sobre.site || sobre.area || sobre.observacoes);
  return {
    idvPreenchida,
    sobrePreenchido,
    notas: (ficha?.notas_fiscais || []).length,
    arquivos: (ficha?.arquivos || []).length,
  };
}

/** Valor que de fato entrou numa conta a receber. */
export function valorRecebido(entrada) {
  if (!entrada || entrada.status === 'cancelado') return 0;
  if (entrada.status === 'pago') return Number(entrada.valor_pago || entrada.valor || 0);
  return Number(entrada.valor_pago || 0);
}

/**
 * Pagamentos recebidos de um cliente, cada um com a nota que o cobre (se houver).
 * Liga primeiro pelo vinculo explicito (entrada_id); notas sem vinculo nao sao
 * adivinhadas, para nao marcar pagamento como coberto por engano.
 */
export function pagamentosComNota(entradas, notas) {
  const porEntrada = new Map();
  (notas || []).forEach((n) => {
    if (n.entrada_id) porEntrada.set(n.entrada_id, n);
  });
  return (entradas || [])
    .filter((e) => valorRecebido(e) > 0)
    .map((e) => ({ entrada: e, valor: valorRecebido(e), nota: porEntrada.get(e.id) || null }))
    .sort((a, b) => String(b.entrada.pago_em || b.entrada.vencimento || '').localeCompare(String(a.entrada.pago_em || a.entrada.vencimento || '')));
}

export async function salvarSecaoFicha(dealId, secao, valor) {
  if (!dealId) throw new Error('Cliente sem identificação.');
  if (!SECOES_FICHA.includes(secao)) throw new Error('Parte da ficha desconhecida.');
  const client = getSupabase();
  if (!client) throw new Error('Supabase não configurado');

  const { data: atual, error: erroLeitura } = await client
    .from('deals')
    .select('detalhes')
    .eq('id', dealId)
    .single();
  if (erroLeitura) throw erroLeitura;

  const detalhes = objeto(atual?.detalhes);
  const fichaAtual = objeto(detalhes.ficha);
  const fichaNova = normalizarFicha({ ...fichaAtual, [secao]: valor, atualizado_em: new Date().toISOString() });

  const { error } = await client
    .from('deals')
    .update({ detalhes: { ...detalhes, ficha: fichaNova } })
    .eq('id', dealId);
  if (error) throw error;
  return fichaNova;
}
