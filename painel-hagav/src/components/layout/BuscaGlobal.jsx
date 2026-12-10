'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileText, Handshake, Landmark, Radar, Search, UserPlus } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { getSupabase } from '@/lib/supabase';
import { classNames, fmtBRL, fmtDate } from '@/lib/utils';

const ETAPA_LEAD = new Set(['novo', 'contatado', 'qualificado', 'descartado']);
const ETAPA_CLIENTE = new Set(['aprovado', 'fechado']);

function limparTermo(valor) {
  return String(valor || '').replace(/[%,()*]/g, ' ').trim();
}

// Busca em tudo ao mesmo tempo (negocios, prospects e lancamentos), respeitando o acesso de cada perfil.
async function buscarTudo(termo, can) {
  const client = getSupabase();
  if (!client) return [];
  const t = limparTermo(termo);
  if (t.length < 2) return [];
  const like = `%${t}%`;
  const tarefas = [];

  if (can('readLeads') || can('readOrcamentos') || can('readClientes')) {
    tarefas.push(
      client.from('deals')
        .select('id,nome,status,servico,whatsapp,codigo')
        .or(`nome.ilike.${like},whatsapp.ilike.${like},servico.ilike.${like},codigo.ilike.${like}`)
        .order('updated_at', { ascending: false })
        .limit(8)
        .then(({ data }) => (data || []).map((d) => {
          const status = String(d.status || '').toLowerCase();
          if (ETAPA_CLIENTE.has(status)) return { grupo: 'Clientes', icone: Handshake, titulo: d.nome, detalhe: d.servico || 'Contrato', href: `/clientes?search=${encodeURIComponent(d.nome)}` };
          if (ETAPA_LEAD.has(status)) return { grupo: 'Leads', icone: UserPlus, titulo: d.nome, detalhe: [d.servico, status].filter(Boolean).join(' · '), href: `/leads?search=${encodeURIComponent(d.nome)}` };
          return { grupo: 'Orçamentos', icone: FileText, titulo: d.nome, detalhe: [d.servico, status.replace(/_/g, ' ')].filter(Boolean).join(' · '), href: `/orcamentos?search=${encodeURIComponent(d.nome)}` };
        }))
        .catch(() => []),
    );
  }
  if (can('readProspeccao')) {
    tarefas.push(
      client.from('prospects')
        .select('id,nome,empresa,instagram,status')
        .or(`nome.ilike.${like},empresa.ilike.${like},instagram.ilike.${like},email.ilike.${like}`)
        .limit(5)
        .then(({ data }) => (data || []).map((p) => ({
          grupo: 'Prospecção', icone: Radar, titulo: p.nome, detalhe: [p.empresa, p.instagram ? `@${p.instagram}` : ''].filter(Boolean).join(' · '), href: `/prospeccao?id=${p.id}`,
        })))
        .catch(() => []),
    );
  }
  if (can('readFinanceiro')) {
    tarefas.push(
      client.from('financial_entries')
        .select('id,descricao,valor,tipo,vencimento,status')
        .neq('status', 'cancelado')
        .or(`descricao.ilike.${like},cliente_fornecedor.ilike.${like}`)
        .order('vencimento', { ascending: false, nullsFirst: false })
        .limit(5)
        .then(({ data }) => (data || []).map((e) => ({
          grupo: 'Financeiro', icone: Landmark, titulo: e.descricao, detalhe: `${e.tipo === 'receber' ? 'Entrada' : 'Saída'} de ${fmtBRL(e.valor)}${e.vencimento ? ` · ${fmtDate(e.vencimento)}` : ''}`, href: `/financeiro?search=${encodeURIComponent(e.descricao)}`,
        })))
        .catch(() => []),
    );
  }
  const partes = await Promise.all(tarefas);
  return partes.flat();
}

const ORDEM = ['Clientes', 'Orçamentos', 'Leads', 'Prospecção', 'Financeiro'];

export default function BuscaGlobal() {
  const router = useRouter();
  const { can } = useAuth();
  const [termo, setTermo] = useState('');
  const [resultados, setResultados] = useState([]);
  const [aberto, setAberto] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const [indice, setIndice] = useState(0);
  const caixaRef = useRef(null);

  useEffect(() => {
    const t = limparTermo(termo);
    if (t.length < 2) {
      setResultados([]);
      setBuscando(false);
      return undefined;
    }
    let vivo = true;
    setBuscando(true);
    const timer = setTimeout(() => {
      buscarTudo(t, can).then((lista) => {
        if (!vivo) return;
        setResultados(lista);
        setIndice(0);
        setBuscando(false);
      });
    }, 280);
    return () => { vivo = false; clearTimeout(timer); };
  }, [termo, can]);

  useEffect(() => {
    function fora(event) {
      if (caixaRef.current && !caixaRef.current.contains(event.target)) setAberto(false);
    }
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, []);

  const ordenados = useMemo(
    () => [...resultados].sort((a, b) => ORDEM.indexOf(a.grupo) - ORDEM.indexOf(b.grupo)),
    [resultados],
  );

  function ir(item) {
    if (!item) return;
    setAberto(false);
    setTermo('');
    router.push(item.href);
  }

  function teclado(event) {
    if (event.key === 'Escape') { setAberto(false); return; }
    if (!ordenados.length) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); setIndice((i) => Math.min(ordenados.length - 1, i + 1)); }
    if (event.key === 'ArrowUp') { event.preventDefault(); setIndice((i) => Math.max(0, i - 1)); }
    if (event.key === 'Enter') { event.preventDefault(); ir(ordenados[indice]); }
  }

  const mostrar = aberto && limparTermo(termo).length >= 2;
  let grupoAnterior = null;

  return (
    <div ref={caixaRef} className="flex-1 max-w-xl relative">
      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-hagav-gray pointer-events-none" aria-hidden="true" />
      <input
        type="search"
        placeholder="Buscar em tudo: clientes, leads, orçamentos..."
        value={termo}
        onChange={(e) => { setTermo(e.target.value); setAberto(true); }}
        onFocus={() => setAberto(true)}
        onKeyDown={teclado}
        className="hinput w-full pl-8 text-sm"
        role="combobox"
        aria-expanded={mostrar}
        aria-controls="busca-global-resultados"
        aria-autocomplete="list"
        aria-label="Buscar em todo o painel"
      />
      {mostrar && (
        <div
          id="busca-global-resultados"
          role="listbox"
          className="absolute left-0 right-0 top-12 z-50 max-h-[70vh] overflow-y-auto rounded-xl border border-hagav-border bg-hagav-dark shadow-modal animate-fade-in"
        >
          {buscando && !ordenados.length ? (
            <p className="px-4 py-3 text-xs text-hagav-gray">Buscando...</p>
          ) : !ordenados.length ? (
            <p className="px-4 py-3 text-xs text-hagav-gray">Nada encontrado para “{termo}”.</p>
          ) : (
            ordenados.map((item, i) => {
              const novoGrupo = item.grupo !== grupoAnterior;
              grupoAnterior = item.grupo;
              const Icone = item.icone;
              return (
                <div key={`${item.href}-${i}`}>
                  {novoGrupo && <p className="px-4 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-hagav-gray/80">{item.grupo}</p>}
                  <button
                    type="button"
                    role="option"
                    aria-selected={i === indice}
                    onMouseEnter={() => setIndice(i)}
                    onClick={() => ir(item)}
                    className={classNames('w-full flex items-start gap-3 px-4 py-2 text-left', i === indice ? 'bg-hagav-muted/40' : 'hover:bg-hagav-muted/25')}
                  >
                    <Icone size={14} className="mt-0.5 text-hagav-gold shrink-0" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block text-sm text-hagav-white truncate">{item.titulo}</span>
                      {item.detalhe && <span className="block text-[11px] text-hagav-gray truncate">{item.detalhe}</span>}
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
