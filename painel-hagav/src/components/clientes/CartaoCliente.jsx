'use client';

import { ClipboardList, FolderOpen, Mail, MessageCircle, Palette, Receipt } from 'lucide-react';
import { FaixaCores } from '@/components/clientes/FichaCliente';
import { classNames, fmtBRL, fmtDate, fmtTelefone, whatsappLink } from '@/lib/utils';

function iniciais(nome) {
  const partes = String(nome || '?').trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] || '?') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
}

function textoPrazo(row) {
  const dias = row?.dias_para_vencimento;
  if (!Number.isFinite(dias)) return row?.vencimento_contrato ? `Até ${fmtDate(row.vencimento_contrato)}` : 'Sem data de fim';
  if (dias < 0) return `Contrato venceu há ${Math.abs(dias)} ${Math.abs(dias) === 1 ? 'dia' : 'dias'}`;
  if (dias === 0) return 'Contrato vence hoje';
  return `Contrato vence em ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
}

/** Cartao de um cliente na grade. Clique abre o pop-up com tudo dele. */
export function CartaoCliente({ row, badge, demandasAbertas = 0, arquivado = false, cores = [], onAbrir }) {
  const dias = row?.dias_para_vencimento;
  const alerta = Number.isFinite(dias) && dias <= 15;
  return (
    <button
      type="button"
      onClick={onAbrir}
      className={classNames(
        'hcard p-4 text-left flex flex-col gap-3 transition-colors hover:border-hagav-gold/40 focus-visible:border-hagav-gold/60',
        arquivado && 'opacity-70',
      )}
    >
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 shrink-0 rounded-full bg-hagav-gold/15 text-hagav-gold flex items-center justify-center text-sm font-bold" aria-hidden="true">
          {iniciais(row.nome)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-hagav-white truncate">{row.nome || 'Sem nome'}</p>
          <p className="text-xs text-hagav-gray truncate">{row.plano_servico || row.servico || 'Serviço não informado'}</p>
        </div>
        {badge}
      </div>
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="text-lg font-bold text-hagav-gold leading-none">{fmtBRL(row.valor_contrato || 0)}</p>
          <p className="mt-1 text-[11px] text-hagav-gray">{row.recorrente_contrato ? 'por mês' : 'valor do contrato'}</p>
        </div>
        {demandasAbertas > 0 && (
          <span className="inline-flex items-center gap-1 text-[11px] text-hagav-light">
            <ClipboardList size={12} aria-hidden="true" /> {demandasAbertas} {demandasAbertas === 1 ? 'demanda' : 'demandas'}
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className={classNames('text-[11px]', alerta ? 'text-amber-300' : 'text-hagav-gray')}>
          {arquivado ? 'Arquivado' : textoPrazo(row)}
        </p>
        <FaixaCores cores={cores} />
      </div>
    </button>
  );
}

/** Topo do pop-up: o essencial do cliente antes do contrato. */
export function ResumoCliente({ row, badge, email: emailContrato, demandas = [], financeiro, situacao, semNota = 0, onAba }) {
  const abertas = demandas.filter((d) => !['entregue', 'arquivado'].includes(d.status));
  const email = emailContrato || row?.email;
  return (
    <div className="rounded-xl border border-hagav-border bg-hagav-surface p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {badge}
        <span className="text-xs text-hagav-gray">{textoPrazo(row)}</span>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-wider text-hagav-gray">Contrato</p>
          <p className="text-sm font-semibold text-hagav-gold">{fmtBRL(row.valor_contrato || 0)}{row.recorrente_contrato ? '/mês' : ''}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-wider text-hagav-gray">Já pagou</p>
          <p className="text-sm font-semibold text-emerald-300">{fmtBRL(financeiro?.recebido || 0)}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-wider text-hagav-gray">Falta receber</p>
          <p className={classNames('text-sm font-semibold', (financeiro?.aReceber || 0) > 0 ? 'text-amber-300' : 'text-hagav-light')}>{fmtBRL(financeiro?.aReceber || 0)}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-wider text-hagav-gray">Demandas abertas</p>
          <p className="text-sm font-semibold text-hagav-white">{abertas.length}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {row.whatsapp && (
          <a href={whatsappLink(row.whatsapp)} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">
            <MessageCircle size={13} /> {fmtTelefone(row.whatsapp)}
          </a>
        )}
        {email && (
          <a href={`mailto:${email}`} className="btn-ghost btn-sm"><Mail size={13} /> {email}</a>
        )}
        {abertas.length > 0 && (
          <a href={`/admin/producao/?cliente=${encodeURIComponent(row.nome || '')}`} className="btn-ghost btn-sm">
            <ClipboardList size={13} /> Ver demandas
          </a>
        )}
      </div>
      {situacao && onAba && (
        <div className="flex flex-wrap gap-2 border-t border-hagav-border pt-3">
          <button
            type="button"
            onClick={() => onAba('idv')}
            className={classNames('btn-ghost btn-sm', !situacao.idvPreenchida && 'text-amber-200')}
          >
            <Palette size={12} /> {situacao.idvPreenchida ? 'Identidade visual' : 'Falta a identidade visual'}
          </button>
          <button
            type="button"
            onClick={() => onAba('notas')}
            className={classNames('btn-ghost btn-sm', semNota > 0 && 'text-amber-200')}
          >
            <Receipt size={12} />
            {semNota > 0
              ? `${semNota} ${semNota === 1 ? 'pagamento sem nota' : 'pagamentos sem nota'}`
              : `${situacao.notas} ${situacao.notas === 1 ? 'nota fiscal' : 'notas fiscais'}`}
          </button>
          <button type="button" onClick={() => onAba('arquivos')} className="btn-ghost btn-sm">
            <FolderOpen size={12} /> {situacao.arquivos ? `${situacao.arquivos} ${situacao.arquivos === 1 ? 'link' : 'links'}` : 'Arquivos'}
          </button>
        </div>
      )}
    </div>
  );
}
