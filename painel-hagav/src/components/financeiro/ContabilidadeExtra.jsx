'use client';

import { useEffect, useMemo, useState } from 'react';
import { Bot, ChevronDown, Landmark } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import ChatView from '@/components/contabilidade/ChatView';
import LimiteMei from '@/components/financeiro/LimiteMei';
import { fetchFinancialEntries } from '@/lib/supabase';
import { fetchCompanyGoalsBundle } from '@/lib/goals-repository';
import { formatarCompacto, montarContabilidade, resumoParaChat } from '@/lib/contabilidade';
import { classNames } from '@/lib/utils';

// O que sobrou da antiga aba Contabilidade: limite do MEI e o chat para tirar duvidas.
export default function ContabilidadeExtra({ versao = 0 }) {
  const [base, setBase] = useState(null);
  const [aberto, setAberto] = useState(false);
  const [chat, setChat] = useState(false);

  useEffect(() => {
    let ativo = true;
    Promise.all([
      fetchFinancialEntries({ limit: 5000 }),
      fetchCompanyGoalsBundle().catch(() => ({ goals: [], contributions: [], settings: {} })),
    ]).then(([entries, bundle]) => {
      if (!ativo) return;
      setBase({
        entries: entries || [],
        goals: bundle.goals || [],
        contributions: bundle.contributions || [],
        jobs: [],
        config: bundle.settings?.contabilidade || {},
      });
    }).catch(() => { if (ativo) setBase(null); });
    return () => { ativo = false; };
  }, [versao]);

  const dados = useMemo(() => (base ? montarContabilidade({ ...base, periodo: '3m' }) : null), [base]);
  if (!dados) return null;
  const mei = dados.mei;

  return (
    <section className="grid grid-cols-1 lg:grid-cols-[1fr_auto] gap-3 items-start">
      {mei ? (
        <div className="hcard">
          <button
            type="button"
            onClick={() => setAberto((v) => !v)}
            aria-expanded={aberto}
            className="w-full flex items-center justify-between gap-3 p-4 text-left"
          >
            <span className="flex items-center gap-2 text-sm text-hagav-light">
              <Landmark size={15} className="text-hagav-gold" aria-hidden="true" />
              Limite do MEI em {mei.ano}:
              <span className="text-hagav-white font-semibold">{formatarCompacto(mei.registrado)}</span>
              <span className="text-hagav-gray">de {formatarCompacto(mei.limite)}</span>
            </span>
            <ChevronDown size={15} className={classNames('text-hagav-gray transition-transform', aberto && 'rotate-180')} aria-hidden="true" />
          </button>
          {aberto && <div className="px-4 pb-4"><LimiteMei mei={mei} /></div>}
        </div>
      ) : <div />}
      <button type="button" onClick={() => setChat(true)} className="btn-ghost justify-center lg:h-full">
        <Bot size={15} /> Perguntar à contabilidade
      </button>

      <Modal open={chat} onClose={() => setChat(false)} title="Contabilidade HAGAV" width="max-w-2xl">
        <ChatView resumo={resumoParaChat(dados)} />
      </Modal>
    </section>
  );
}
