'use client';

import { ExternalLink, Search } from 'lucide-react';
import { rotuloFonte } from '@/lib/prospeccao-funil';
import { fmtDate } from '@/lib/utils';

// Chaves que o robo grava em prospects.sinais e como mostrar cada uma.
const ROTULOS_SINAIS = {
  produto: 'Produto',
  anuncios_ativos: 'Anúncios ativos',
  no_ar_desde: 'Anúncio no ar desde',
  alunos: 'Alunos',
  alunas: 'Alunas',
  posts: 'Posts',
  clientes_ativos: 'Clientes atendidos',
  coprodutor: 'É coprodutor',
  orcamento: 'Orçamento informado',
  prazo: 'Prazo pedido',
  publicado_em: 'Publicado em',
};
const SINAIS_ESCONDIDOS = new Set(['como_achei', 'busca', 'evidencia', 'linkedin', 'teste']);

function valorSinal(valor) {
  if (valor === true) return 'sim';
  if (valor === false) return 'não';
  if (Array.isArray(valor)) return valor.join(', ');
  if (valor && typeof valor === 'object') return Object.values(valor).join(', ');
  return String(valor);
}

/** De onde veio o prospect e por que o robo achou que tem chance. */
export default function ComoAchei({ prospect }) {
  const sinais = prospect?.sinais && typeof prospect.sinais === 'object' ? prospect.sinais : {};
  const extras = Object.entries(sinais).filter(([k, v]) => !SINAIS_ESCONDIDOS.has(k) && v !== null && v !== '' && v !== undefined);
  return (
    <section className="rounded-xl border border-hagav-border bg-hagav-surface p-4 space-y-3" aria-label="Como encontrei">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] uppercase tracking-wider text-hagav-gray flex items-center gap-1.5">
          <Search size={12} aria-hidden="true" /> Como encontrei
        </p>
        <p className="text-[11px] text-hagav-gray">
          {rotuloFonte(prospect?.fonte, prospect?.fonte_url)}
          {prospect?.created_at ? ` · em ${fmtDate(prospect.created_at)}` : ''}
        </p>
      </div>

      {sinais.como_achei && <p className="text-sm text-hagav-light">{sinais.como_achei}</p>}
      {sinais.busca && <p className="text-xs text-hagav-gray">Busca usada: “{sinais.busca}”</p>}
      {sinais.evidencia && (
        <blockquote className="border-l-2 border-hagav-gold/60 pl-3 text-sm text-hagav-white whitespace-pre-wrap">{sinais.evidencia}</blockquote>
      )}

      {extras.length > 0 && (
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
          {extras.map(([chave, valor]) => (
            <div key={chave} className="flex gap-2 text-xs">
              <dt className="text-hagav-gray">{ROTULOS_SINAIS[chave] || chave.replace(/_/g, ' ')}:</dt>
              <dd className="text-hagav-light">{valorSinal(valor)}</dd>
            </div>
          ))}
        </dl>
      )}

      {prospect?.fonte_url && (
        <a href={prospect.fonte_url} target="_blank" rel="noreferrer" className="btn-ghost btn-sm w-fit">
          <ExternalLink size={13} /> Abrir onde achei
        </a>
      )}
    </section>
  );
}
