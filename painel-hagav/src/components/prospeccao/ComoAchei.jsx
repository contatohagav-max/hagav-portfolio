'use client';

import { ExternalLink, Instagram, Linkedin, Mail, MapPin, Search, Youtube } from 'lucide-react';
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
const SINAIS_ESCONDIDOS = new Set(['como_achei', 'busca', 'evidencia', 'linkedin', 'teste', 'qualificacao', 'canais_publicos', 'oportunidade', 'pesquisa']);

const ROTULOS_FATORES = {
  capacidade_financeira: 'Potencial financeiro',
  necessidade_de_posicionamento: 'Necessidade de posicionamento',
  potencial_recorrente: 'Potencial recorrente',
  presenca_digital: 'Presença digital',
  contactabilidade: 'Contactabilidade',
};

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
  const qualificacao = sinais.qualificacao && typeof sinais.qualificacao === 'object' ? sinais.qualificacao : null;
  const fatores = qualificacao?.fatores && typeof qualificacao.fatores === 'object' ? qualificacao.fatores : {};
  const canais = sinais.canais_publicos && typeof sinais.canais_publicos === 'object' ? sinais.canais_publicos : {};
  const oportunidade = sinais.oportunidade && typeof sinais.oportunidade === 'object' ? sinais.oportunidade : null;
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

      {qualificacao && (
        <div className="rounded-lg border border-hagav-border bg-hagav-black/30 p-3 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-semibold text-hagav-white">Qualificação comercial</p>
            <span className="text-xs font-semibold text-hagav-gold">{qualificacao.pontuacao ?? prospect.score}/100 · {qualificacao.faixa || 'em avaliação'}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
            {Object.entries(fatores).map(([key, value]) => (
              <div key={key} className="flex justify-between gap-3 text-xs">
                <span className="text-hagav-gray">{ROTULOS_FATORES[key] || key.replace(/_/g, ' ')}</span>
                <span className="text-hagav-light tabular-nums">{value}/{key === 'capacidade_financeira' || key === 'necessidade_de_posicionamento' ? 25 : key === 'potencial_recorrente' ? 20 : key === 'presenca_digital' ? 15 : 15}</span>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-hagav-gray">{qualificacao.observacao || 'Sinais públicos indicam potencial, não comprovam orçamento ou intenção de compra.'}</p>
        </div>
      )}

      {oportunidade && (
        <div className="space-y-1 text-xs">
          {oportunidade.servico_recomendado && <p className="text-hagav-light"><span className="text-hagav-gray">Serviço recomendado:</span> {oportunidade.servico_recomendado}</p>}
          {oportunidade.proxima_acao && <p className="text-hagav-light"><span className="text-hagav-gray">Próximo passo:</span> {oportunidade.proxima_acao}</p>}
        </div>
      )}

      {(canais.instagram || canais.linkedin || canais.youtube || canais.site || canais.email || canais.cidade) && (
        <div className="flex flex-wrap gap-2">
          {canais.instagram && <a className="btn-ghost btn-sm" href={canais.instagram} target="_blank" rel="noreferrer"><Instagram size={12} /> Instagram</a>}
          {canais.linkedin && <a className="btn-ghost btn-sm" href={canais.linkedin} target="_blank" rel="noreferrer"><Linkedin size={12} /> LinkedIn</a>}
          {canais.youtube && <a className="btn-ghost btn-sm" href={canais.youtube} target="_blank" rel="noreferrer"><Youtube size={12} /> YouTube</a>}
          {canais.site && <a className="btn-ghost btn-sm" href={canais.site} target="_blank" rel="noreferrer"><ExternalLink size={12} /> Site</a>}
          {canais.email && <a className="btn-ghost btn-sm" href={`mailto:${canais.email}`}><Mail size={12} /> E-mail público</a>}
          {canais.cidade && <span className="inline-flex items-center gap-1 text-xs text-hagav-gray px-2"><MapPin size={12} /> {canais.cidade}</span>}
        </div>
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
