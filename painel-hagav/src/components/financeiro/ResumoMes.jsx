'use client';

import { AlertTriangle, ArrowDownCircle, ArrowUpCircle, CheckCircle2, ClipboardCheck, PiggyBank, Target } from 'lucide-react';
import { classNames, fmtBRL } from '@/lib/utils';

const LISTRAS_OURO = 'repeating-linear-gradient(135deg, rgba(245,166,35,0.55) 0 4px, rgba(245,166,35,0.18) 4px 8px)';

function pct(valor, total) {
  if (!total || total <= 0) return 0;
  return Math.max(0, Math.min(100, (valor / total) * 100));
}

// Barra da meta: o recebido em ouro cheio, o que ainda vai entrar em listras.
function MetaDoMes({ metrics, meta, ticket, mesLabel, onEditarMeta }) {
  const recebido = metrics.received;
  const aReceber = metrics.pending;
  const falta = Math.max(0, meta - recebido);
  const faltaComPendentes = Math.max(0, meta - recebido - aReceber);
  const clientes = ticket > 0 ? Math.ceil(faltaComPendentes / ticket) : 0;
  const batida = recebido >= meta && meta > 0;

  let mensagem;
  if (batida) {
    mensagem = <><CheckCircle2 size={14} className="text-emerald-300 shrink-0" /> Meta batida! Passou {fmtBRL(recebido - meta)} do alvo.</>;
  } else if (faltaComPendentes <= 0) {
    mensagem = <><Target size={14} className="text-hagav-gold shrink-0" /> Faltam {fmtBRL(falta)}, e o que está para receber ({fmtBRL(aReceber)}) fecha a meta. Cobre os pendentes.</>;
  } else {
    mensagem = (
      <>
        <Target size={14} className="text-hagav-gold shrink-0" />
        Faltam {fmtBRL(faltaComPendentes)}{aReceber > 0 ? ' além do que já está para receber' : ''}: cerca de {clientes} {clientes === 1 ? 'cliente' : 'clientes'} de {fmtBRL(ticket)}.
      </>
    );
  }

  return (
    <div className="hcard p-4 sm:p-5 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-hagav-gray">Meta de {mesLabel}</p>
          <p className="mt-1 text-2xl sm:text-3xl font-bold text-hagav-white">
            {fmtBRL(recebido)}
            <span className="text-sm sm:text-base font-normal text-hagav-gray"> de {fmtBRL(meta)}</span>
          </p>
        </div>
        <button type="button" onClick={onEditarMeta} className="btn-ghost btn-sm shrink-0">Ajustar meta</button>
      </div>

      <div
        className="relative h-3 rounded-full bg-hagav-muted/40 overflow-hidden"
        role="img"
        aria-label={`Recebido ${fmtBRL(recebido)} e a receber ${fmtBRL(aReceber)} de uma meta de ${fmtBRL(meta)}`}
      >
        <div className="absolute inset-y-0 left-0" style={{ width: `${pct(recebido + aReceber, meta)}%`, background: LISTRAS_OURO }} />
        <div className="absolute inset-y-0 left-0 rounded-r-full bg-hagav-gold" style={{ width: `${pct(recebido, meta)}%` }} />
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-hagav-gray">
        <span className="flex items-center gap-1.5"><span className="inline-block w-3 h-3 rounded-[3px] bg-hagav-gold" />Recebido {Math.round(pct(recebido, meta))}%</span>
        {aReceber > 0 && (
          <span className="flex items-center gap-1.5"><span className="inline-block w-3 h-3 rounded-[3px]" style={{ background: LISTRAS_OURO }} />A receber {fmtBRL(aReceber)}</span>
        )}
      </div>

      <p className={classNames('flex items-start gap-2 text-sm leading-snug', batida ? 'text-emerald-200' : 'text-hagav-light')}>{mensagem}</p>
    </div>
  );
}

function Numero({ rotulo, valor, ajuda, icone: Icone, tom }) {
  return (
    <div className="hcard p-4 flex flex-col justify-between min-h-[104px]">
      <p className="text-[11px] uppercase tracking-wider text-hagav-gray flex items-center gap-1.5">
        <Icone size={13} className={tom} aria-hidden="true" /> {rotulo}
      </p>
      <p className={classNames('mt-2 text-xl sm:text-2xl font-bold', tom)}>{fmtBRL(valor)}</p>
      {ajuda && <p className="mt-1 text-[11px] text-hagav-gray">{ajuda}</p>}
    </div>
  );
}

/**
 * Resumo do mes em linguagem simples: quanto entrou, saiu e sobrou, a meta e o que pede atencao.
 * onAtalho(tipo) filtra a lista: 'receber', 'pagar' ou 'revisar'.
 */
export default function ResumoMes({ metrics, meta, ticket, mesLabel, revisarCount, onEditarMeta, onAtalho }) {
  const saidas = metrics.costsHagav + metrics.personalCosts;
  const avisos = [];
  if (metrics.overdue > 0) {
    avisos.push({ chave: 'receber', texto: `${fmtBRL(metrics.overdue)} a receber atrasado`, tom: 'border-red-500/40 text-red-200 bg-red-500/10', icone: AlertTriangle });
  }
  if (metrics.overduePayables > 0) {
    avisos.push({ chave: 'pagar', texto: `${fmtBRL(metrics.overduePayables)} em contas vencidas`, tom: 'border-red-500/40 text-red-200 bg-red-500/10', icone: AlertTriangle });
  }
  if (revisarCount > 0) {
    avisos.push({ chave: 'revisar', texto: `${revisarCount} ${revisarCount === 1 ? 'lançamento' : 'lançamentos'} para conferir`, tom: 'border-amber-500/40 text-amber-200 bg-amber-500/10', icone: ClipboardCheck });
  }

  return (
    <section className="space-y-3" aria-label={`Resumo de ${mesLabel}`}>
      <div className="grid grid-cols-1 2xl:grid-cols-[1.2fr_1fr] gap-3">
        <MetaDoMes metrics={metrics} meta={meta} ticket={ticket} mesLabel={mesLabel} onEditarMeta={onEditarMeta} />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Numero rotulo="Entrou" valor={metrics.received} ajuda="Dinheiro que caiu na conta" icone={ArrowDownCircle} tom="text-emerald-300" />
          <Numero
            rotulo="Saiu"
            valor={saidas}
            ajuda={metrics.personalCosts > 0 ? `Empresa ${fmtBRL(metrics.costsHagav)} · Pessoal ${fmtBRL(metrics.personalCosts)}` : 'Contas pagas e a pagar'}
            icone={ArrowUpCircle}
            tom="text-red-300"
          />
          <Numero
            rotulo={metrics.realSurplus >= 0 ? 'Sobrou' : 'Faltou'}
            valor={Math.abs(metrics.realSurplus)}
            ajuda="Entrou menos o que saiu"
            icone={PiggyBank}
            tom={metrics.realSurplus >= 0 ? 'text-emerald-300' : 'text-red-300'}
          />
        </div>
      </div>

      {avisos.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Pede atenção">
          {avisos.map(({ chave, texto, tom, icone: Icone }) => (
            <button
              key={chave}
              type="button"
              onClick={() => onAtalho?.(chave)}
              className={classNames('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium', tom)}
            >
              <Icone size={13} aria-hidden="true" /> {texto}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
