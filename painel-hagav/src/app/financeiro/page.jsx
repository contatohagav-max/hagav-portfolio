'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Building2,
  CircleDollarSign,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  SlidersHorizontal,
  UserRound,
} from 'lucide-react';
import Modal from '@/components/ui/Modal';
import EmptyState from '@/components/ui/EmptyState';
import GastosPanel from '@/components/financeiro/GastosPanel';
import ResumoMes from '@/components/financeiro/ResumoMes';
import ContabilidadeExtra from '@/components/financeiro/ContabilidadeExtra';
import { fetchCompanyGoalsBundle, saveCompanyGoalSetting } from '@/lib/goals-repository';
import {
  createFinancialEntry,
  deleteFinancialEntry,
  fetchFinancialEntries,
  fetchFinancialEntriesByRecurrenceOrigin,
  updateFinancialEntry,
} from '@/lib/supabase';
import {
  effectiveFinancialStatus,
  FINANCIAL_STATUS_LABELS,
} from '@/lib/operations';
import { classNames, fmtBRL, fmtDate } from '@/lib/utils';

const STATUS_COLORS = {
  pendente: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  parcial: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  pago: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  atrasado: 'bg-red-500/15 text-red-300 border-red-500/30',
  cancelado: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30',
};

const FINANCEIRO_META_START = '[HAGAV_FINANCEIRO_META]';
const FINANCEIRO_META_END = '[/HAGAV_FINANCEIRO_META]';
const FINANCEIRO_META_REGEX = /\[HAGAV_FINANCEIRO_META\][\s\S]*?\[\/HAGAV_FINANCEIRO_META\]/g;
const NATUREZA_OPTIONS = ['Empresa', 'Pessoal'];
const FORMA_PAGAMENTO_OPTIONS = ['Pix', 'Cartão de crédito', 'Cartão de débito', 'Dinheiro', 'Boleto', 'Transferência', 'Outro'];
const DEFAULT_META_MENSAL = 10000;
const DEFAULT_TICKET_MEDIO_CLIENTE = 1500;
const META_MENSAL_STORAGE_KEY = 'hagav_financeiro_meta_mensal';
const TICKET_MEDIO_STORAGE_KEY = 'hagav_financeiro_ticket_medio';

function normalizeNatureza(value) {
  return String(value || '').trim().toLowerCase() === 'pessoal' ? 'Pessoal' : 'Empresa';
}

function parseBooleanMeta(value) {
  return ['true', '1', 'sim', 'yes'].includes(String(value || '').trim().toLowerCase());
}

function readFinancialMetadata(observacoes) {
  const raw = String(observacoes || '');
  const match = raw.match(FINANCEIRO_META_REGEX);
  const meta = {
    natureza: 'Empresa',
    recorrente_mensal: false,
    recorrencia_origem_id: '',
    recorrencia_mes: '',
    recorrencia_origem: false,
    gerado_por_recorrencia: false,
    origem: '',
    deal_id: '',
    contrato: false,
    contrato_mes: '',
    hasMeta: Boolean(match?.[0]),
  };
  if (!match?.[0]) return meta;

  match[0]
    .replace(FINANCEIRO_META_START, '')
    .replace(FINANCEIRO_META_END, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      const [key, ...rest] = line.split('=');
      const value = rest.join('=').trim();
      if (key === 'natureza') meta.natureza = normalizeNatureza(value);
      if (key === 'recorrente_mensal') meta.recorrente_mensal = parseBooleanMeta(value);
      if (key === 'recorrencia_origem_id') meta.recorrencia_origem_id = value;
      if (key === 'recorrencia_mes') meta.recorrencia_mes = value;
      if (key === 'recorrencia_origem') meta.recorrencia_origem = parseBooleanMeta(value);
      if (key === 'gerado_por_recorrencia') meta.gerado_por_recorrencia = parseBooleanMeta(value);
      if (key === 'origem') meta.origem = value;
      if (key === 'deal_id') meta.deal_id = value;
      if (key === 'contrato') meta.contrato = parseBooleanMeta(value);
      if (key === 'contrato_mes') meta.contrato_mes = value;
    });

  return meta;
}

function stripFinancialMetadata(observacoes) {
  return String(observacoes || '')
    .replace(FINANCEIRO_META_REGEX, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Todas as linhas chave=valor do bloco de metadados, na ordem original.
function readRawMetadataPairs(observacoes) {
  const match = String(observacoes || '').match(FINANCEIRO_META_REGEX);
  if (!match?.[0]) return [];
  return match[0]
    .replace(FINANCEIRO_META_START, '')
    .replace(FINANCEIRO_META_END, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.includes('='))
    .map((line) => {
      const [key, ...rest] = line.split('=');
      return [key.trim(), rest.join('=').trim()];
    });
}

function buildFinancialMetadataBlock(meta) {
  const lines = [
    FINANCEIRO_META_START,
    `natureza=${normalizeNatureza(meta?.natureza)}`,
    `recorrente_mensal=${Boolean(meta?.recorrente_mensal) ? 'true' : 'false'}`,
  ];
  if (meta?.recorrencia_origem_id) lines.push(`recorrencia_origem_id=${String(meta.recorrencia_origem_id).trim()}`);
  if (meta?.recorrencia_mes) lines.push(`recorrencia_mes=${String(meta.recorrencia_mes).trim()}`);
  if (meta?.recorrencia_origem) lines.push('recorrencia_origem=true');
  if (meta?.gerado_por_recorrencia) lines.push('gerado_por_recorrencia=true');
  // Preserva as demais marcacoes que vieram de outros fluxos (ex.: contrato de cliente ativo).
  const written = new Set(lines.map((line) => line.split('=')[0]));
  (meta?.rawPairs || []).forEach(([key, value]) => {
    if (!key || written.has(key)) return;
    written.add(key);
    lines.push(`${key}=${value}`);
  });
  lines.push(FINANCEIRO_META_END);
  return lines.join('\n');
}

function updateFinancialObservacoes(observacaoLivre, meta) {
  const cleanText = stripFinancialMetadata(observacaoLivre);
  const block = buildFinancialMetadataBlock(meta);
  return cleanText ? `${block}\n\n${cleanText}` : block;
}

function parseCurrencyValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const raw = String(value || '').replace(/[^\d,.-]/g, '').trim();
  if (!raw) return 0;
  const normalized = raw.includes(',')
    ? raw.replace(/\./g, '').replace(',', '.')
    : raw.replace(/\./g, '');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatCurrencyInput(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? fmtBRL(value) : '';
  const raw = String(value || '').trim();
  if (!raw) return '';
  return fmtBRL(parseCurrencyValue(raw));
}

function normalizePaymentKey(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function normalizeFinancialMetricKey(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveFormaPagamento(value) {
  const current = String(value || '').trim();
  const normalized = normalizePaymentKey(current);
  const knownOption = FORMA_PAGAMENTO_OPTIONS.find((option) => normalizePaymentKey(option) === normalized);
  if (knownOption) {
    return { forma_pagamento: knownOption, forma_pagamento_outro: '' };
  }
  if (!current || FORMA_PAGAMENTO_OPTIONS.includes(current)) {
    return { forma_pagamento: current, forma_pagamento_outro: '' };
  }
  return { forma_pagamento: 'Outro', forma_pagamento_outro: current };
}

function emptyForm() {
  return {
    tipo: 'receber',
    natureza: 'Empresa',
    recorrente_mensal: false,
    categoria: 'projeto',
    descricao: '',
    cliente_fornecedor: '',
    valor: '',
    valor_pago: '',
    status: 'pendente',
    vencimento: '',
    forma_pagamento: '',
    forma_pagamento_outro: '',
    observacoes: '',
  };
}

function getEntryMeta(entry) {
  return readFinancialMetadata(entry?.observacoes);
}

function parseDateSafe(value) {
  if (!value) return null;
  const text = String(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? new Date(`${text}T00:00:00`)
    : new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

function padDatePart(value) {
  return String(value).padStart(2, '0');
}

function formatInputDate(date) {
  return `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}-${padDatePart(date.getDate())}`;
}

function formatMonthKey(date) {
  return `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}`;
}

function buildMonthlyDate(year, monthIndex, day) {
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  return new Date(year, monthIndex, Math.min(day, lastDay));
}

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addMonths(date, amount) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function formatMonthLabel(date) {
  const label = new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
  }).format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function isSameMonth(date, referenceDate) {
  return Boolean(date)
    && date.getMonth() === referenceDate.getMonth()
    && date.getFullYear() === referenceDate.getFullYear();
}

// Conta vencida antes do mes de referencia que continua em aberto (nao pode sumir na virada do mes).
function isCarriedOverdue(entry, referenceDate, today = new Date()) {
  if (isCancelled(entry) || isPaid(entry)) return false;
  const dueDate = getDueDate(entry);
  if (!dueDate) return false;
  return dueDate < startOfMonth(referenceDate) && isBeforeToday(dueDate, today);
}

function isBeforeToday(date, referenceDate) {
  if (!date) return false;
  const today = new Date(referenceDate);
  today.setHours(0, 0, 0, 0);
  const compare = new Date(date);
  compare.setHours(0, 0, 0, 0);
  return compare.getTime() < today.getTime();
}

function getDueDate(entry) {
  return parseDateSafe(entry?.vencimento);
}

// Mes em que o lancamento conta: o que ja foi pago entra no mes em que o dinheiro caiu/saiu (igual ao extrato do banco);
// o que esta em aberto fica no mes do vencimento.
function getMonthDate(entry) {
  if (isPaid(entry)) {
    const pago = parseDateSafe(entry?.pago_em);
    if (pago && pago.getFullYear() >= 2000 && pago.getFullYear() <= 2100) return pago;
  }
  return getDueDate(entry);
}

// Pago: mostra o dia em que o dinheiro entrou/saiu (o vencimento fica embaixo, se for diferente).
function textoDataLancamento(entry) {
  const vencimento = getDueDate(entry);
  const pago = isPaid(entry) ? parseDateSafe(entry?.pago_em) : null;
  if (pago) return `Pago em ${fmtDate(entry.pago_em)}`;
  return vencimento ? fmtDate(entry.vencimento) : 'Sem data';
}

function DataLancamento({ entry }) {
  const vencimento = getDueDate(entry);
  const vencimentoValido = vencimento && vencimento.getFullYear() >= 2000 && vencimento.getFullYear() <= 2100;
  const pago = isPaid(entry) ? parseDateSafe(entry?.pago_em) : null;
  if (pago) {
    const mesmoDia = vencimentoValido && fmtDate(entry.vencimento) === fmtDate(entry.pago_em);
    return (
      <>
        <span className="block">{fmtDate(entry.pago_em)}</span>
        {!mesmoDia && <span className="block text-[11px] text-hagav-gray">{vencimentoValido ? `venc. ${fmtDate(entry.vencimento)}` : 'pago (sem vencimento)'}</span>}
      </>
    );
  }
  return vencimentoValido ? fmtDate(entry.vencimento) : <span className="text-amber-300">Sem data</span>;
}

function getNatureza(entry) {
  return getEntryMeta(entry).natureza;
}

function isEmpresa(entry) {
  return getNatureza(entry) === 'Empresa';
}

function isPessoal(entry) {
  return getNatureza(entry) === 'Pessoal';
}

function isReceber(entry) {
  return entry?.tipo === 'receber';
}

function isPagar(entry) {
  return entry?.tipo === 'pagar';
}

function getFinancialTypeRank(entry) {
  const tipo = String(entry?.tipo || '').toLowerCase();
  if (tipo === 'receber' || tipo === 'entrada') return 0;
  if (tipo === 'pagar' || tipo === 'saida') return 1;
  return 2;
}

function compareFinancialEntries(a, b) {
  // Atrasados (a receber ou a pagar) sempre no topo
  const lateDiff = Number(effectiveFinancialStatus(b) === 'atrasado') - Number(effectiveFinancialStatus(a) === 'atrasado');
  if (lateDiff !== 0) return lateDiff;
  const typeDiff = getFinancialTypeRank(a) - getFinancialTypeRank(b);
  if (typeDiff !== 0) return typeDiff;

  const dateA = getDueDate(a)?.getTime() ?? Number.MAX_SAFE_INTEGER;
  const dateB = getDueDate(b)?.getTime() ?? Number.MAX_SAFE_INTEGER;
  if (dateA !== dateB) return dateA - dateB;

  return String(a?.descricao || '').localeCompare(String(b?.descricao || ''), 'pt-BR');
}

function isCancelled(entry) {
  return String(effectiveFinancialStatus(entry) || '').trim().toLowerCase() === 'cancelado';
}

function isPaid(entry) {
  return String(effectiveFinancialStatus(entry) || '').trim().toLowerCase() === 'pago';
}

function isPartial(entry) {
  return String(effectiveFinancialStatus(entry) || '').trim().toLowerCase() === 'parcial';
}

function getEntryValue(entry) {
  const value = Number(entry?.valor || 0);
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function getRawPaidValue(entry) {
  const paid = Number(entry?.valor_pago || 0);
  return Number.isFinite(paid) ? Math.max(0, paid) : 0;
}

function getPaidAmount(entry) {
  const value = getEntryValue(entry);
  const paid = getRawPaidValue(entry);
  return isPaid(entry) ? (paid > 0 ? paid : value) : paid;
}

function getValidPaidAmount(entry) {
  const value = getEntryValue(entry);
  const paid = Math.min(getRawPaidValue(entry), value);
  if (isPaid(entry)) return paid > 0 ? paid : value;
  if (isPartial(entry)) return paid;
  return 0;
}

function getReceivedAmount(entry) {
  return isReceber(entry) ? getValidPaidAmount(entry) : 0;
}

function getOpenAmount(entry) {
  return Math.max(0, getEntryValue(entry) - getValidPaidAmount(entry));
}

function getCostAmount(entry) {
  return isPaid(entry) ? getPaidAmount(entry) : getOpenAmount(entry);
}

// Ja existe lancamento equivalente (mesmo tipo, descricao e valor) no mes? Evita duplicar recorrencias.
function hasEquivalentEntry(entries, payload, monthKey, ignoreId) {
  const descricao = normalizeFinancialMetricKey(payload?.descricao);
  const valor = Number(payload?.valor || 0).toFixed(2);
  return (entries || []).some((entry) => {
    if (!entry || entry.id === ignoreId || isCancelled(entry)) return false;
    const due = getDueDate(entry);
    if (!due || formatMonthKey(due) !== monthKey) return false;
    return entry.tipo === payload?.tipo
      && normalizeFinancialMetricKey(entry.descricao) === descricao
      && getEntryValue(entry).toFixed(2) === valor;
  });
}

function getMetricDuplicateKey(entry) {
  const effective = String(effectiveFinancialStatus(entry) || '').trim().toLowerCase();
  if (effective === 'cancelado') return '';

  const meta = getEntryMeta(entry);
  const hasSafeOrigin = Boolean(
    meta.gerado_por_recorrencia
    || meta.recorrencia_origem_id
    || meta.recorrencia_origem
    || meta.deal_id
    || meta.contrato
    || meta.contrato_mes
    || ['cliente_ativo', 'cliente_ativado'].includes(String(meta.origem || '').trim())
  );
  if (!hasSafeOrigin) return '';

  const source = meta.recorrencia_origem_id
    || meta.deal_id
    || normalizeFinancialMetricKey(`${entry?.descricao || ''}|${entry?.cliente_fornecedor || ''}`);
  const month = meta.recorrencia_mes || meta.contrato_mes || formatMonthKey(getDueDate(entry) || new Date(0));
  const value = getEntryValue(entry).toFixed(2);
  const date = String(entry?.vencimento || '').slice(0, 10);
  const description = normalizeFinancialMetricKey(entry?.descricao);
  return [
    entry?.tipo || '',
    source,
    month,
    date,
    value,
    description,
  ].join('|');
}

function dedupeEntriesForMetrics(entries) {
  const grouped = new Map();
  const looseEntries = [];
  entries.forEach((entry) => {
    const duplicateKey = getMetricDuplicateKey(entry);
    if (!duplicateKey) {
      looseEntries.push(entry);
      return;
    }
    const current = grouped.get(duplicateKey) || [];
    current.push(entry);
    grouped.set(duplicateKey, current);
  });

  const statusPriority = (entry) => {
    const effective = String(effectiveFinancialStatus(entry) || '').trim().toLowerCase();
    if (effective === 'parcial') return 0;
    if (effective === 'pendente' || effective === 'atrasado') return 1;
    if (effective === 'pago') return 2;
    return 3;
  };

  const selectedEntries = Array.from(grouped.values()).map((group) => (
    [...group].sort((a, b) => statusPriority(a) - statusPriority(b))[0]
  ));

  return [...looseEntries, ...selectedEntries];
}

function FinancialEditor({ entry, createMode, onClose, onSaved, onDeleted, existentes = [] }) {
  const [form, setForm] = useState(emptyForm());
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!entry) {
      setForm(emptyForm());
      setError('');
      return;
    }

    const meta = readFinancialMetadata(entry.observacoes);
    const payment = resolveFormaPagamento(entry.forma_pagamento);
    setForm({
      tipo: entry.tipo || 'receber',
      natureza: meta.natureza,
      recorrente_mensal: meta.recorrente_mensal,
      categoria: entry.categoria || 'projeto',
      descricao: entry.descricao || '',
      cliente_fornecedor: entry.cliente_fornecedor || '',
      valor: formatCurrencyInput(entry.valor),
      valor_pago: formatCurrencyInput(entry.valor_pago),
      status: effectiveFinancialStatus(entry),
      vencimento: entry.vencimento || '',
      forma_pagamento: payment.forma_pagamento,
      forma_pagamento_outro: payment.forma_pagamento_outro,
      observacoes: stripFinancialMetadata(entry.observacoes),
    });
    setError('');
  }, [entry, createMode]);

  function field(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function setPaidPercent(percent) {
    const valor = Math.max(0, parseCurrencyValue(form.valor));
    field('valor_pago', formatCurrencyInput(valor * percent));
  }

  function markAsPaid() {
    setForm((current) => ({
      ...current,
      status: 'pago',
      valor_pago: formatCurrencyInput(current.valor),
    }));
  }

  async function save() {
    if (!String(form.descricao || '').trim()) {
      setError('Informe uma descrição.');
      return;
    }
    const valor = Math.max(0, parseCurrencyValue(form.valor));
    const valorPago = form.status === 'pago'
      ? valor
      : (form.status === 'parcial' ? Math.max(0, parseCurrencyValue(form.valor_pago)) : 0);
    if (form.status === 'parcial' && valorPago <= 0) {
      setError('Valor pago deve ser maior que zero.');
      return;
    }
    if (form.status === 'parcial' && valorPago >= valor) {
      setError('Valor pago não pode ser maior ou igual ao valor total. Use status Pago.');
      return;
    }
    // Sem data o lancamento some do mes certo e acaba sendo cadastrado de novo: a data passa a ser obrigatoria.
    if (!form.vencimento) {
      setError(form.status === 'pago' ? 'Informe a data (dia do vencimento ou do pagamento).' : 'Informe a data de vencimento.');
      return;
    }
    const ano = Number(String(form.vencimento).slice(0, 4));
    if (!Number.isFinite(ano) || ano < 2000 || ano > 2100) {
      setError('Data de vencimento inválida. Confira o ano.');
      return;
    }
    if (createMode) {
      // Evita cadastrar duas vezes a mesma conta (mesmo tipo, nome e valor, mesma data ou sem data)
      const nome = normalizeFinancialMetricKey(form.descricao);
      const repetido = existentes.find((e) => !isCancelled(e)
        && e.tipo === form.tipo
        && normalizeFinancialMetricKey(e.descricao) === nome
        && Math.abs(Number(e.valor || 0) - valor) < 0.01
        && (!e.vencimento || String(e.vencimento).slice(0, 10) === form.vencimento));
      if (repetido) {
        const quando = repetido.vencimento ? `com vencimento em ${fmtDate(repetido.vencimento)}` : 'sem data';
        const seguir = window.confirm(`Já existe "${repetido.descricao}" de ${fmtBRL(repetido.valor)} ${quando}. Cadastrar outro mesmo assim?`);
        if (!seguir) return;
      }
    }
    const formaPagamento = form.forma_pagamento === 'Outro'
      ? String(form.forma_pagamento_outro || 'Outro').trim()
      : String(form.forma_pagamento || '').trim();
    setSaving(true);
    setError('');
    try {
      const payload = {
        tipo: form.tipo,
        categoria: String(form.categoria || 'projeto').trim() || 'projeto',
        descricao: String(form.descricao || '').trim(),
        cliente_fornecedor: String(form.cliente_fornecedor || '').trim(),
        valor,
        valor_pago: valorPago,
        status: form.status,
        vencimento: form.vencimento || null,
        // Mantem a data real do pagamento ao editar algo que ja estava pago (ex.: Pix importado do banco).
        pago_em: form.status === 'pago'
          ? (!createMode && entry?.status === 'pago' && entry?.pago_em ? entry.pago_em : new Date().toISOString())
          : null,
        forma_pagamento: formaPagamento,
        // Ao editar, preserva as marcacoes de recorrencia (origem, mes, gerado). Sem isso, um lancamento
        // gerado virava "origem" de uma nova cadeia e duplicava os meses seguintes.
        observacoes: updateFinancialObservacoes(form.observacoes, {
          ...(createMode ? {} : { ...getEntryMeta(entry), rawPairs: readRawMetadataPairs(entry?.observacoes) }),
          natureza: form.natureza,
          recorrente_mensal: form.recorrente_mensal,
        }),
      };
      const saved = createMode
        ? await createFinancialEntry(payload)
        // Salvar pelo formulario conta como conferido: tira a marca "Revisar" da importacao.
        : await updateFinancialEntry(entry.id, { ...payload, ...(entry?.revisar ? { revisar: false } : {}) });
      await onSaved?.(saved);
      onClose?.();
    } catch (err) {
      console.error('[Financeiro][Salvar]', err);
      setError('Não foi possível salvar o lançamento.');
    } finally {
      setSaving(false);
    }
  }

  async function removeEntry() {
    if (!entry?.id || createMode) return;
    const confirmed = window.confirm('Tem certeza que deseja apagar este lançamento? Essa ação não pode ser desfeita.');
    if (!confirmed) return;

    setDeleting(true);
    setError('');
    try {
      await deleteFinancialEntry(entry.id);
      onDeleted?.(entry.id);
      onClose?.();
    } catch (err) {
      console.error('[Financeiro][Apagar]', err);
      setError('Não foi possível apagar o lançamento.');
    } finally {
      setDeleting(false);
    }
  }

  const totalValue = Math.max(0, parseCurrencyValue(form.valor));
  const paidValue = Math.max(0, parseCurrencyValue(form.valor_pago));
  const remainingValue = Math.max(0, totalValue - paidValue);

  return (
    <Modal
      open={Boolean(createMode || entry)}
      onClose={onClose}
      title={createMode ? 'Novo lançamento' : 'Editar lançamento'}
      width="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="text-xs text-hagav-gray">
            Tipo
            <select value={form.tipo} onChange={(e) => field('tipo', e.target.value)} className="hselect w-full mt-1.5">
              <option value="receber">Entrada</option>
              <option value="pagar">Saída</option>
            </select>
          </label>
          <label className="text-xs text-hagav-gray">
            Natureza
            <select value={form.natureza} onChange={(e) => field('natureza', e.target.value)} className="hselect w-full mt-1.5">
              {NATUREZA_OPTIONS.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-hagav-gray">
            Status
            <select value={form.status} onChange={(e) => field('status', e.target.value)} className="hselect w-full mt-1.5">
              {Object.entries(FINANCIAL_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-hagav-gray flex items-center gap-2 mt-6">
            <input
              type="checkbox"
              checked={Boolean(form.recorrente_mensal)}
              onChange={(e) => field('recorrente_mensal', e.target.checked)}
              className="accent-hagav-gold"
            />
            Recorrente mensal
          </label>
          <label className="text-xs text-hagav-gray md:col-span-2">
            Nome do lançamento
            <input value={form.descricao} onChange={(e) => field('descricao', e.target.value)} className="hinput w-full mt-1.5" placeholder="Ex.: ChatGPT Plus" />
          </label>
          <label className="text-xs text-hagav-gray">
            Cliente ou fornecedor
            <input value={form.cliente_fornecedor} onChange={(e) => field('cliente_fornecedor', e.target.value)} className="hinput w-full mt-1.5" />
          </label>
          <label className="text-xs text-hagav-gray">
            Categoria
            <input value={form.categoria} onChange={(e) => field('categoria', e.target.value)} className="hinput w-full mt-1.5" />
          </label>
          <label className="text-xs text-hagav-gray">
            Valor
            <input
              type="text"
              inputMode="decimal"
              value={form.valor}
              onChange={(e) => field('valor', e.target.value)}
              onBlur={(e) => field('valor', formatCurrencyInput(e.target.value))}
              className="hinput w-full mt-1.5"
              placeholder="R$ 99,00"
            />
          </label>
          {form.status === 'parcial' && (
            <div className="text-xs text-hagav-gray">
              <label>
                Valor pago
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.valor_pago}
                  onChange={(e) => field('valor_pago', e.target.value)}
                  onBlur={(e) => field('valor_pago', formatCurrencyInput(e.target.value))}
                  className="hinput w-full mt-1.5"
                  placeholder="R$ 0,00"
                />
              </label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button type="button" onClick={() => setPaidPercent(0.5)} className="btn-ghost btn-sm px-2 py-1 text-[11px]">50%</button>
                <button type="button" onClick={() => setPaidPercent(0.3)} className="btn-ghost btn-sm px-2 py-1 text-[11px]">30%</button>
                <button type="button" onClick={() => setPaidPercent(0.7)} className="btn-ghost btn-sm px-2 py-1 text-[11px]">70%</button>
                <button type="button" onClick={() => field('valor_pago', formatCurrencyInput(0))} className="btn-ghost btn-sm px-2 py-1 text-[11px]">Zerar</button>
              </div>
              <div className="mt-2 rounded-lg border border-hagav-border bg-hagav-dark/40 px-3 py-2">
                <p className="text-[10px] uppercase tracking-wider text-hagav-gray">Restante</p>
                <p className="text-sm font-semibold text-hagav-light">{fmtBRL(remainingValue)}</p>
              </div>
            </div>
          )}
          <label className="text-xs text-hagav-gray">
            Data (vencimento ou pagamento) *
            <input type="date" value={form.vencimento} onChange={(e) => field('vencimento', e.target.value)} className="hinput w-full mt-1.5" />
          </label>
          <label className="text-xs text-hagav-gray">
            Forma de pagamento
            <select value={form.forma_pagamento} onChange={(e) => field('forma_pagamento', e.target.value)} className="hselect w-full mt-1.5">
              <option value="">Selecione...</option>
              {FORMA_PAGAMENTO_OPTIONS.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>
          {form.forma_pagamento === 'Outro' && (
            <label className="text-xs text-hagav-gray">
              Outra forma de pagamento
              <input value={form.forma_pagamento_outro} onChange={(e) => field('forma_pagamento_outro', e.target.value)} className="hinput w-full mt-1.5" />
            </label>
          )}
          <label className="text-xs text-hagav-gray md:col-span-2">
            Observações
            <textarea rows={3} value={form.observacoes} onChange={(e) => field('observacoes', e.target.value)} className="hinput w-full mt-1.5 resize-none" />
          </label>
        </div>

        {error && <p className="text-xs text-red-300">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            {!createMode && entry?.id && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={removeEntry}
                  disabled={saving || deleting}
                  className="btn-ghost text-red-300 border-red-500/25 hover:bg-red-500/10 hover:text-red-200"
                >
                  {deleting && <RefreshCw size={13} className="animate-spin" />}
                  Apagar lançamento
                </button>
                {form.status !== 'pago' && (
                  <button type="button" onClick={markAsPaid} disabled={saving || deleting} className="btn-ghost">
                    Marcar como pago
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={saving || deleting} className="btn-ghost">Cancelar</button>
            <button type="button" onClick={save} disabled={saving || deleting} className="btn-gold">
              {saving && <RefreshCw size={13} className="animate-spin" />}
              Salvar lançamento
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default function FinanceiroPage() {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState('');
  const searchParams = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('search') || '');
  // A busca do topo abre esta pagina ja filtrada (?search=...)
  useEffect(() => {
    const vindo = searchParams.get('search');
    if (vindo) setSearch(vindo);
  }, [searchParams]);
  const [tipo, setTipo] = useState('');
  const [status, setStatus] = useState('');
  const [naturezaFilter, setNaturezaFilter] = useState('');
  const [revisarOnly, setRevisarOnly] = useState(false);
  const [todosMeses, setTodosMeses] = useState(false);
  const [mostrarGastos, setMostrarGastos] = useState(false);
  const [maisFiltros, setMaisFiltros] = useState(false);
  const [versao, setVersao] = useState(0);

  // Lembra se o painel de gastos estava ligado (so neste navegador)
  useEffect(() => {
    try {
      setMostrarGastos(window.localStorage.getItem('hagav-financeiro-gastos') === '1');
    } catch {
      // sem armazenamento local: comeca desligado
    }
  }, []);

  function alternarGastos() {
    setMostrarGastos((atual) => {
      const proximo = !atual;
      try {
        window.localStorage.setItem('hagav-financeiro-gastos', proximo ? '1' : '0');
      } catch {
        // ignora
      }
      return proximo;
    });
  }
  const [selectedMonth, setSelectedMonth] = useState(() => startOfMonth(new Date()));
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);
  const [monthlyGoal, setMonthlyGoal] = useState(DEFAULT_META_MENSAL);
  const [averageTicket, setAverageTicket] = useState(DEFAULT_TICKET_MEDIO_CLIENTE);
  const [goalEditorOpen, setGoalEditorOpen] = useState(false);
  const [goalForm, setGoalForm] = useState({
    monthlyGoal: formatCurrencyInput(DEFAULT_META_MENSAL),
    averageTicket: formatCurrencyInput(DEFAULT_TICKET_MEDIO_CLIENTE),
  });
  const [goalError, setGoalError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      setEntries(await fetchFinancialEntries({
        tipo: tipo || undefined,
        status: status || undefined,
        search: search || undefined,
      }));
    } catch (err) {
      console.error('[Financeiro]', err);
      setLoadError('Não foi possível carregar o financeiro. A migração do banco pode estar pendente.');
    } finally {
      setLoading(false);
    }
  }, [search, status, tipo]);

  useEffect(() => {
    const timer = setTimeout(load, 220);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const savedGoal = parseCurrencyValue(window.localStorage.getItem(META_MENSAL_STORAGE_KEY));
    const savedTicket = parseCurrencyValue(window.localStorage.getItem(TICKET_MEDIO_STORAGE_KEY));
    if (savedGoal > 0) setMonthlyGoal(savedGoal);
    if (savedTicket > 0) setAverageTicket(savedTicket);
    // A meta salva no banco vale para os dois socios e vence a do navegador.
    fetchCompanyGoalsBundle()
      .then((bundle) => {
        const salvo = bundle?.settings?.financeiro || {};
        if (Number(salvo.meta_mensal) > 0) setMonthlyGoal(Number(salvo.meta_mensal));
        if (Number(salvo.ticket_medio) > 0) setAverageTicket(Number(salvo.ticket_medio));
      })
      .catch(() => {});
  }, []);

  const metrics = useMemo(() => {
    const referenceDate = selectedMonth;
    const today = new Date();
    let received = 0;
    let pending = 0;
    let overdue = 0;
    let carriedOverdue = 0;
    let overduePayables = 0;
    let costsHagav = 0;
    let personalCosts = 0;

    dedupeEntriesForMetrics(entries).forEach((entry) => {
      if (isCancelled(entry)) return;

      const dueDate = getDueDate(entry);
      const paidDate = parseDateSafe(entry?.pago_em);
      const monthDate = getMonthDate(entry);
      const openAmount = getOpenAmount(entry);
      const receivedAmount = getReceivedAmount(entry);

      if (isReceber(entry)) {
        // Recebido conta no mes em que o dinheiro entrou (bate com o extrato)
        if (receivedAmount > 0 && isSameMonth(paidDate || dueDate, referenceDate)) {
          received += receivedAmount;
        }
        if (!isPaid(entry) && isSameMonth(dueDate, referenceDate)) {
          pending += openAmount;
        }
        if (!isPaid(entry) && isSameMonth(dueDate, referenceDate) && isBeforeToday(dueDate, today)) {
          overdue += openAmount;
        }
        if (isCarriedOverdue(entry, referenceDate, today)) {
          overdue += openAmount;
          carriedOverdue += openAmount;
        }
      }

      if (isPagar(entry) && !isPaid(entry) && dueDate && isBeforeToday(dueDate, today)
        && (isSameMonth(dueDate, referenceDate) || isCarriedOverdue(entry, referenceDate, today))) {
        overduePayables += openAmount;
      }

      if (isPagar(entry) && isSameMonth(monthDate, referenceDate)) {
        if (isEmpresa(entry)) costsHagav += getCostAmount(entry);
        if (isPessoal(entry)) personalCosts += getCostAmount(entry);
      }
    });

    const margin = received - costsHagav;
    const realSurplus = received - costsHagav - personalCosts;
    const projectedResult = received + pending - costsHagav - personalCosts;
    const projectedRevenue = received + pending;
    const targetGap = Math.max(0, monthlyGoal - projectedRevenue);
    const targetSurplus = Math.max(0, projectedRevenue - monthlyGoal);
    const neededClients = targetGap <= 0 ? 0 : Math.ceil(targetGap / averageTicket);

    return {
      received,
      pending,
      overdue,
      carriedOverdue,
      overduePayables,
      costsHagav,
      personalCosts,
      margin,
      realSurplus,
      projectedResult,
      projectedRevenue,
      targetGap,
      targetSurplus,
      neededClients,
    };
  }, [averageTicket, entries, monthlyGoal, selectedMonth]);

  function applyEntriesLocal(items) {
    const cleanItems = (Array.isArray(items) ? items : [items]).filter((item) => item?.id);
    setEntries((current) => {
      const byId = new Map(current.map((entry) => [entry.id, entry]));
      cleanItems.forEach((item) => byId.set(item.id, item));
      const currentIds = new Set(current.map((entry) => entry.id));
      const newItems = cleanItems.filter((item) => !currentIds.has(item.id));
      return [
        ...newItems,
        ...current.map((entry) => byId.get(entry.id) || entry),
      ];
    });
  }

  async function syncMonthlyRecurrences(saved) {
    const meta = getEntryMeta(saved);
    const dueDate = getDueDate(saved);
    const value = getEntryValue(saved);

    if (!meta.recorrente_mensal || meta.gerado_por_recorrencia || !saved?.id || !dueDate || value <= 0) {
      return {
        entries: [saved],
        feedback: 'Lan\u00e7amento salvo.',
      };
    }

    const originId = saved.id;
    const freeObservation = stripFinancialMetadata(saved.observacoes);
    const originObservacoes = updateFinancialObservacoes(freeObservation, {
      ...meta,
      recorrente_mensal: true,
      recorrencia_origem_id: originId,
      recorrencia_origem: true,
      recorrencia_mes: '',
      gerado_por_recorrencia: false,
    });
    const normalizedOrigin = originObservacoes === saved.observacoes
      ? saved
      : await updateFinancialEntry(originId, {
        observacoes: originObservacoes,
        status: saved.status,
        pago_em: saved.pago_em || null,
      });

    const related = await fetchFinancialEntriesByRecurrenceOrigin(originId);
    const generatedByMonth = new Map();
    related.forEach((entry) => {
      const entryMeta = getEntryMeta(entry);
      if (
        entry.id !== originId
        && entryMeta.gerado_por_recorrencia
        && entryMeta.recorrencia_origem_id === originId
        && entryMeta.recorrencia_mes
      ) {
        generatedByMonth.set(entryMeta.recorrencia_mes, entry);
      }
    });

    const changedEntries = [normalizedOrigin];
    let createdCount = 0;
    let updatedCount = 0;
    const year = dueDate.getFullYear();
    const day = dueDate.getDate();

    for (let monthIndex = dueDate.getMonth() + 1; monthIndex <= 11; monthIndex += 1) {
      const recurrenceDate = buildMonthlyDate(year, monthIndex, day);
      const recurrenceMonth = formatMonthKey(recurrenceDate);
      const recurrencePayload = {
        tipo: normalizedOrigin.tipo === 'pagar' ? 'pagar' : 'receber',
        categoria: String(normalizedOrigin.categoria || 'projeto').trim() || 'projeto',
        descricao: String(normalizedOrigin.descricao || '').trim(),
        cliente_fornecedor: String(normalizedOrigin.cliente_fornecedor || '').trim(),
        valor: value,
        valor_pago: 0,
        status: 'pendente',
        vencimento: formatInputDate(recurrenceDate),
        pago_em: null,
        forma_pagamento: String(normalizedOrigin.forma_pagamento || '').trim(),
        observacoes: updateFinancialObservacoes(freeObservation, {
          natureza: meta.natureza,
          recorrente_mensal: true,
          recorrencia_origem_id: originId,
          recorrencia_mes: recurrenceMonth,
          gerado_por_recorrencia: true,
        }),
      };

      const existing = generatedByMonth.get(recurrenceMonth);
      if (!existing && hasEquivalentEntry(entries, recurrencePayload, recurrenceMonth, originId)) {
        continue; // ja existe lancamento igual nesse mes (ex.: de outra cadeia): nao duplica
      }
      if (!existing) {
        const created = await createFinancialEntry(recurrencePayload);
        changedEntries.push(created);
        createdCount += 1;
        continue;
      }

      if (existing.status === 'pendente') {
        const updated = await updateFinancialEntry(existing.id, recurrencePayload);
        changedEntries.push(updated);
        updatedCount += 1;
      }
    }

    return {
      entries: changedEntries,
      feedback: createdCount > 0 || updatedCount > 0
        ? 'Lan\u00e7amento salvo e recorr\u00eancias geradas at\u00e9 dezembro.'
        : 'Lan\u00e7amento salvo. Recorr\u00eancias futuras j\u00e1 estavam atualizadas.',
    };
  }

  async function saveLocal(saved) {
    const recurrenceResult = await syncMonthlyRecurrences(saved);
    applyEntriesLocal(recurrenceResult.entries);
    setFeedback(recurrenceResult.feedback);
    setTimeout(() => setFeedback(''), 2200);
  }

  function deleteLocal(id) {
    setEntries((current) => current.filter((entry) => entry.id !== id));
    setFeedback('Lançamento apagado.');
    setTimeout(() => setFeedback(''), 2200);
  }

  function clearFilters() {
    setSearch('');
    setTipo('');
    setStatus('');
    setNaturezaFilter('');
    setRevisarOnly(false);
  }

  function goToPreviousMonth() {
    setSelectedMonth((current) => addMonths(current, -1));
  }

  function goToNextMonth() {
    setSelectedMonth((current) => addMonths(current, 1));
  }

  function goToCurrentMonth() {
    setSelectedMonth(startOfMonth(new Date()));
  }

  function openGoalEditor() {
    setGoalForm({
      monthlyGoal: formatCurrencyInput(monthlyGoal),
      averageTicket: formatCurrencyInput(averageTicket),
    });
    setGoalError('');
    setGoalEditorOpen(true);
  }

  function saveGoalEditor() {
    const nextGoal = parseCurrencyValue(goalForm.monthlyGoal);
    const nextTicket = parseCurrencyValue(goalForm.averageTicket);
    if (nextGoal <= 0) {
      setGoalError('Informe uma meta mensal maior que zero.');
      return;
    }
    if (nextTicket <= 0) {
      setGoalError('Informe um ticket médio maior que zero.');
      return;
    }

    setMonthlyGoal(nextGoal);
    setAverageTicket(nextTicket);
    try {
      window.localStorage.setItem(META_MENSAL_STORAGE_KEY, String(nextGoal));
      window.localStorage.setItem(TICKET_MEDIO_STORAGE_KEY, String(nextTicket));
    } catch {
      // sem armazenamento local
    }
    saveCompanyGoalSetting('financeiro', { meta_mensal: nextGoal, ticket_medio: nextTicket }).catch(() => {});
    setGoalEditorOpen(false);
    setGoalError('');
    setFeedback('Meta mensal salva.');
    setTimeout(() => setFeedback(''), 2200);
  }

  // Atalhos dos avisos do resumo: filtram a lista abaixo.
  function aplicarAtalho(chave) {
    if (chave === 'revisar') {
      setRevisarOnly(true);
      return;
    }
    setRevisarOnly(false);
    setTipo(chave);
    setTodosMeses(false);
  }

  const visibleEntries = useMemo(() => (
    entries.filter((entry) => {
      const dueDate = getDueDate(entry);
      const monthDate = getMonthDate(entry);
      const viewingCurrentMonth = isSameMonth(new Date(), selectedMonth);
      const carried = viewingCurrentMonth && isCarriedOverdue(entry, selectedMonth);
      // Sem data valida: aparece no mes atual para nao ficar invisivel.
      const semData = viewingCurrentMonth && !monthDate && (!dueDate || dueDate.getFullYear() > 2100 || dueDate.getFullYear() < 2000);
      // O filtro "Revisar" mostra tudo que precisa de conferencia, de qualquer mes.
      if (!revisarOnly && !todosMeses && !isSameMonth(monthDate, selectedMonth) && !carried && !semData) return false;
      if (naturezaFilter && getEntryMeta(entry).natureza !== naturezaFilter) return false;
      if (revisarOnly && !entry.revisar) return false;
      return true;
    }).sort(compareFinancialEntries)
  ), [entries, naturezaFilter, revisarOnly, selectedMonth, todosMeses]);

  // Soma do que esta na lista (respeita busca, filtros e periodo)
  const somaLista = useMemo(() => {
    const soma = { qtd: 0, entradas: 0, entradasRecebidas: 0, saidas: 0, saidasPagas: 0 };
    visibleEntries.forEach((entry) => {
      if (isCancelled(entry)) return;
      soma.qtd += 1;
      const realizado = getValidPaidAmount(entry);
      const total = realizado + getOpenAmount(entry);
      if (isReceber(entry)) {
        soma.entradas += total;
        soma.entradasRecebidas += realizado;
      } else {
        soma.saidas += total;
        soma.saidasPagas += realizado;
      }
    });
    return soma;
  }, [visibleEntries]);

  // Atrasados de outros meses aparecem na lista do mes atual para nao serem esquecidos.
  const deOutrosMeses = useMemo(
    () => visibleEntries.filter((e) => getMonthDate(e) && !isSameMonth(getMonthDate(e), selectedMonth)).length,
    [visibleEntries, selectedMonth],
  );

  const saidasVisiveis = useMemo(() => visibleEntries.filter((e) => isPagar(e) && !isCancelled(e)), [visibleEntries]);
  const historicoSaidas = useMemo(
    () => entries.filter((e) => isPagar(e) && !isCancelled(e) && (!naturezaFilter || getEntryMeta(e).natureza === naturezaFilter)),
    [entries, naturezaFilter],
  );

  const revisarCount = useMemo(() => entries.filter((entry) => entry.revisar).length, [entries]);

  const selectedMonthLabel = formatMonthLabel(selectedMonth);

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Financeiro</h1>
          <p className="page-subtitle">Quanto entrou, saiu e sobrou no mês, e quanto falta para a meta.</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div className="hcard px-2 py-1.5 flex items-center gap-1.5">
            <button type="button" onClick={goToPreviousMonth} className="btn-ghost btn-sm px-2" aria-label="Mês anterior">
              ←
            </button>
            <span className="min-w-[128px] text-center text-sm font-semibold text-hagav-white">
              {selectedMonthLabel}
            </span>
            <button type="button" onClick={goToNextMonth} className="btn-ghost btn-sm px-2" aria-label="Próximo mês">
              →
            </button>
            <button type="button" onClick={goToCurrentMonth} className="btn-ghost btn-sm">
              Hoje
            </button>
          </div>
          <button type="button" onClick={() => { load(); setVersao((v) => v + 1); }} disabled={loading} className="btn-ghost btn-sm" aria-label="Atualizar" title="Atualizar">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          </button>
          <button type="button" onClick={() => setCreating(true)} className="btn-gold btn-sm">
            <Plus size={13} /> Novo lançamento
          </button>
        </div>
      </div>

      <ResumoMes
        metrics={metrics}
        meta={monthlyGoal}
        ticket={averageTicket}
        mesLabel={selectedMonthLabel}
        revisarCount={revisarCount}
        onEditarMeta={openGoalEditor}
        onAtalho={aplicarAtalho}
      />

      <div className="hcard p-3 space-y-2">
        <div className="flex flex-col md:flex-row gap-2">
          <div className="inline-flex shrink-0 rounded-xl border border-hagav-border bg-hagav-surface p-0.5" role="tablist" aria-label="Tipo de lançamento">
            {[['', 'Tudo'], ['receber', 'Entradas'], ['pagar', 'Saídas']].map(([valor, label]) => (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={tipo === valor}
                onClick={() => setTipo(valor)}
                className={classNames('flex-1 md:flex-none px-3 py-1.5 rounded-[10px] text-xs whitespace-nowrap', tipo === valor ? 'bg-hagav-gold/15 text-hagav-gold' : 'text-hagav-light hover:text-hagav-white')}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative flex-1">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-hagav-gray" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar nome, cliente ou categoria..." className="hinput w-full pl-8" />
          </div>
          <div className="flex flex-wrap gap-2">
            {revisarCount > 0 && (
              <button
                type="button"
                onClick={() => setRevisarOnly((value) => !value)}
                aria-pressed={revisarOnly}
                className={classNames('btn-ghost btn-sm justify-center', revisarOnly && 'border-amber-500/50 text-amber-300')}
                title="Lançamentos importados do banco que precisam de conferência"
              >
                Conferir ({revisarCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => setMaisFiltros((v) => !v)}
              aria-expanded={maisFiltros}
              className={classNames('btn-ghost btn-sm justify-center', (status || naturezaFilter) && 'border-hagav-gold/40 text-hagav-gold')}
            >
              <SlidersHorizontal size={13} /> {maisFiltros ? 'Menos filtros' : 'Mais filtros'}{(status || naturezaFilter) ? ` (${[status, naturezaFilter].filter(Boolean).length})` : ''}
            </button>
            {(search || tipo || status || naturezaFilter || revisarOnly) && (
              <button type="button" onClick={clearFilters} className="btn-ghost btn-sm justify-center">
                Limpar
              </button>
            )}
          </div>
        </div>
        {maisFiltros && (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-[200px_200px] gap-2">
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="hselect" aria-label="Situação">
              <option value="">Qualquer situação</option>
              {Object.entries(FINANCIAL_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <select value={naturezaFilter} onChange={(e) => setNaturezaFilter(e.target.value)} className="hselect" aria-label="Empresa ou pessoal">
              <option value="">Empresa e pessoal</option>
              {NATUREZA_OPTIONS.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {loadError && <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{loadError}</p>}
      {feedback && <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-2">{feedback}</p>}

      {(
        <div className="hcard p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5 text-sm">
            <span className="text-hagav-light">
              <span className="text-hagav-white font-semibold">{somaLista.qtd}</span> {somaLista.qtd === 1 ? 'lançamento' : 'lançamentos'}
              {search ? <> com “<span className="text-hagav-white">{search}</span>”</> : null}
              <span className="text-hagav-gray"> · {todosMeses ? 'todos os meses' : selectedMonthLabel}</span>
              {!todosMeses && deOutrosMeses > 0 && (
                <span className="block text-[11px] text-amber-300/90">
                  Inclui {deOutrosMeses} {deOutrosMeses === 1 ? 'conta atrasada' : 'contas atrasadas'} de meses anteriores (não entram no resumo do mês)
                </span>
              )}
            </span>
            {somaLista.saidas > 0 && (
              <span className="text-hagav-light" title={`Pago: ${fmtBRL(somaLista.saidasPagas)} · A pagar: ${fmtBRL(somaLista.saidas - somaLista.saidasPagas)}`}>
                Saídas <span className="text-red-300 font-semibold">{fmtBRL(somaLista.saidas)}</span>
                {somaLista.saidas - somaLista.saidasPagas > 0.005 && (
                  <span className="text-hagav-gray text-xs"> ({fmtBRL(somaLista.saidas - somaLista.saidasPagas)} a pagar)</span>
                )}
              </span>
            )}
            {somaLista.entradas > 0 && (
              <span className="text-hagav-light" title={`Recebido: ${fmtBRL(somaLista.entradasRecebidas)} · A receber: ${fmtBRL(somaLista.entradas - somaLista.entradasRecebidas)}`}>
                Entradas <span className="text-emerald-300 font-semibold">{fmtBRL(somaLista.entradas)}</span>
                {somaLista.entradas - somaLista.entradasRecebidas > 0.005 && (
                  <span className="text-hagav-gray text-xs"> ({fmtBRL(somaLista.entradas - somaLista.entradasRecebidas)} a receber)</span>
                )}
              </span>
            )}
            {somaLista.saidas > 0 && somaLista.entradas > 0 && (
              <span className="text-hagav-light">
                Saldo <span className={classNames('font-semibold', somaLista.entradas - somaLista.saidas >= 0 ? 'text-emerald-300' : 'text-red-300')}>{fmtBRL(somaLista.entradas - somaLista.saidas)}</span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-hagav-border bg-hagav-surface p-0.5" role="tablist" aria-label="Período da lista">
              {[[false, 'Este mês'], [true, 'Todos os meses']].map(([valor, label]) => (
                <button
                  key={label}
                  type="button"
                  role="tab"
                  aria-selected={todosMeses === valor}
                  onClick={() => setTodosMeses(valor)}
                  className={classNames('px-3 py-1.5 rounded-[10px] text-xs whitespace-nowrap', todosMeses === valor ? 'bg-hagav-gold/15 text-hagav-gold' : 'text-hagav-light hover:text-hagav-white')}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={alternarGastos}
              aria-pressed={mostrarGastos}
              className={classNames('btn-ghost btn-sm', mostrarGastos && 'border-hagav-gold/40 text-hagav-gold')}
            >
              <BarChart3 size={13} /> {mostrarGastos ? 'Esconder gastos' : 'Ver gastos'}
            </button>
          </div>
        </div>
      )}

      {mostrarGastos && (
        <GastosPanel
          saidas={saidasVisiveis}
          historico={historicoSaidas}
          mesRef={todosMeses ? null : selectedMonth}
          valorDe={getCostAmount}
          dataDe={getMonthDate}
          onEscolher={(rotulo) => setSearch(rotulo)}
        />
      )}

      {loading ? (
        <div className="py-20 flex justify-center"><RefreshCw className="animate-spin text-hagav-gold" /></div>
      ) : visibleEntries.length === 0 ? (
        <EmptyState icon={CircleDollarSign} title="Nenhum lançamento encontrado" description="Aprovações criarão contas a receber automaticamente. Custos podem ser adicionados manualmente." />
      ) : (
        <div className="hcard overflow-hidden">
          {/* Celular: cartoes com o essencial (nome, valor, data e status) */}
          <ul className="md:hidden divide-y divide-hagav-border/70">
            {visibleEntries.map((entry) => {
              const effective = effectiveFinancialStatus(entry);
              const meta = getEntryMeta(entry);
              const semData = !getMonthDate(entry) || getMonthDate(entry).getFullYear() > 2100;
              return (
                <li key={entry.id}>
                  <button type="button" onClick={() => setSelected(entry)} className="w-full text-left px-3 py-3 active:bg-hagav-muted/20">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-medium text-hagav-white leading-snug min-w-0">{entry.descricao}</p>
                      <p className={classNames('text-sm font-semibold whitespace-nowrap', entry.tipo === 'receber' ? 'text-emerald-300' : 'text-red-300')}>
                        {entry.tipo === 'receber' ? '+' : '−'} {fmtBRL(entry.valor)}
                      </p>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-hagav-gray">
                      <span className={classNames('badge', STATUS_COLORS[effective] || STATUS_COLORS.pendente)}>{FINANCIAL_STATUS_LABELS[effective] || effective}</span>
                      <span className={semData ? 'text-amber-300' : ''}>{semData ? 'Sem data' : textoDataLancamento(entry)}</span>
                      {entry.categoria && <span>· {entry.categoria}</span>}
                      {meta.natureza === 'Pessoal' && <span>· Pessoal</span>}
                      {meta.recorrente_mensal && <span>· Mensal</span>}
                      {entry.revisar && <span className="badge bg-amber-500/15 text-amber-300 border-amber-500/30">Revisar</span>}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="hidden md:block max-h-[62vh] overflow-auto">
            <table className="w-full text-sm min-w-[900px]">
              <thead>
                <tr className="sticky top-0 z-10 border-b border-hagav-border bg-hagav-surface text-left text-[10px] uppercase tracking-wider text-hagav-gray">
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3">Nome do lançamento</th>
                  <th className="px-4 py-3">Categoria</th>
                  <th className="px-4 py-3">Data</th>
                  <th className="px-4 py-3">Valor</th>
                  <th className="px-4 py-3">Pago</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody>
              {visibleEntries.map((entry) => {
                const effective = effectiveFinancialStatus(entry);
                const meta = getEntryMeta(entry);
                const observation = stripFinancialMetadata(entry.observacoes);
                const NaturezaIcon = meta.natureza === 'Pessoal' ? UserRound : Building2;
                const paidValue = Number(entry.valor_pago || 0);
                const displayPaid = effective === 'pago'
                  ? fmtBRL(paidValue || entry.valor)
                  : (paidValue > 0 ? fmtBRL(paidValue) : '—');
                return (
                  <tr
                    key={entry.id}
                    onClick={() => setSelected(entry)}
                    className="border-b border-hagav-border/70 hover:bg-hagav-muted/20 cursor-pointer"
                  >
                    <td className="px-4 py-3">
                      <span className={classNames('block text-sm', entry.tipo === 'receber' ? 'text-emerald-300' : 'text-red-300')}>
                        {entry.tipo === 'receber' ? 'Entrada' : 'Saída'}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="badge bg-hagav-muted/40 text-hagav-light border-hagav-border">
                          <NaturezaIcon size={11} />
                          {meta.natureza}
                        </span>
                        {meta.recorrente_mensal && (
                          <span className="badge bg-blue-500/15 text-blue-300 border-blue-500/30">
                            <Repeat size={11} />
                            Mensal
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-hagav-white font-medium">
                        {entry.descricao}
                        {entry.revisar && (
                          <span className="badge ml-2 align-middle bg-amber-500/15 text-amber-300 border-amber-500/30">Revisar</span>
                        )}
                        {String(entry.fonte || '').startsWith('c6') && (
                          <span className="badge ml-1.5 align-middle bg-hagav-muted/40 text-hagav-gray border-hagav-border">C6</span>
                        )}
                      </p>
                      {observation && <p className="text-[11px] text-hagav-gray mt-1 line-clamp-1">{observation}</p>}
                    </td>
                    <td className="px-4 py-3 text-hagav-light">{entry.categoria || '-'}</td>
                    <td className="px-4 py-3 text-hagav-light">
                      <DataLancamento entry={entry} />
                    </td>
                    <td className={classNames('px-4 py-3 font-semibold', entry.tipo === 'receber' ? 'text-emerald-300' : 'text-red-300')}>{fmtBRL(entry.valor)}</td>
                    <td className="px-4 py-3 text-hagav-light">{displayPaid}</td>
                    <td className="px-4 py-3">
                      <span className={classNames('badge', STATUS_COLORS[effective] || STATUS_COLORS.pendente)}>
                        {FINANCIAL_STATUS_LABELS[effective] || effective}
                      </span>
                    </td>
                  </tr>
                );
              })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hagav-border px-4 py-3 text-xs text-hagav-gray">
            <span>Mostrando {visibleEntries.length} de {entries.length} lançamentos</span>
          </div>
        </div>
      )}

      <ContabilidadeExtra versao={versao} />

      <FinancialEditor
        entry={selected}
        createMode={creating}
        existentes={entries}
        onClose={() => { setSelected(null); setCreating(false); }}
        onSaved={saveLocal}
        onDeleted={deleteLocal}
      />

      <Modal
        open={goalEditorOpen}
        onClose={() => setGoalEditorOpen(false)}
        title="Meta do mês"
        width="max-w-md"
      >
        <div className="space-y-4">
          <label className="text-xs text-hagav-gray block">
            Meta mensal
            <input
              type="text"
              inputMode="decimal"
              value={goalForm.monthlyGoal}
              onChange={(event) => setGoalForm((current) => ({ ...current, monthlyGoal: event.target.value }))}
              onBlur={(event) => setGoalForm((current) => ({ ...current, monthlyGoal: formatCurrencyInput(event.target.value) }))}
              className="hinput w-full mt-1.5"
              placeholder="R$ 10.000,00"
            />
          </label>
          <label className="text-xs text-hagav-gray block">
            Quanto um cliente paga, em média (para calcular quantos faltam)
            <input
              type="text"
              inputMode="decimal"
              value={goalForm.averageTicket}
              onChange={(event) => setGoalForm((current) => ({ ...current, averageTicket: event.target.value }))}
              onBlur={(event) => setGoalForm((current) => ({ ...current, averageTicket: formatCurrencyInput(event.target.value) }))}
              className="hinput w-full mt-1.5"
              placeholder="R$ 1.500,00"
            />
          </label>
          {goalError && <p className="text-xs text-red-300">{goalError}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setGoalEditorOpen(false)} className="btn-ghost">Cancelar</button>
            <button type="button" onClick={saveGoalEditor} className="btn-gold">Salvar meta</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
