'use client';

import { useEffect, useMemo, useState } from 'react';
import { ClipboardList, ExternalLink, FolderPlus, Link2, RefreshCw } from 'lucide-react';
import { ligarClienteClickUp, linkDaLista, siglaSugerida } from '@/lib/clickup';

const CRIAR = '__criar__';

/** Bloco "ClickUp" no Resumo da ficha: pasta ligada, sigla e atalhos; ou ligar/criar a pasta. */
export default function ClickUpCliente({ row, estado, demandas = [], onLigado }) {
  const pastas = useMemo(() => (estado?.pastas || []).filter((p) => !p.solta), [estado]);
  const pastaLigada = useMemo(() => pastas.find((p) => p.id === String(row?.clickup_folder_id || '')), [pastas, row]);
  const livres = useMemo(() => pastas.filter((p) => !p.deal_id || p.deal_id === row?.id), [pastas, row]);
  const [escolha, setEscolha] = useState(CRIAR);
  const [sigla, setSigla] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const [erro, setErro] = useState('');
  const [recemLigado, setRecemLigado] = useState(false);

  // Zera o formulario so quando troca de cliente: a sigla nova que chega depois de ligar nao apaga o aviso.
  const clienteId = row?.id;
  useEffect(() => {
    setEscolha(CRIAR);
    setSigla(row?.sigla || siglaSugerida(row?.nome));
    setMensagem('');
    setErro('');
    setRecemLigado(false);
  }, [clienteId]); // eslint-disable-line react-hooks/exhaustive-deps

  const doClickUp = demandas.filter((d) => d.origem === 'clickup' && !d.apoio);
  const abertas = doClickUp.filter((d) => !['entregue', 'arquivado'].includes(d.status)).length;
  const entregues = doClickUp.filter((d) => d.status === 'entregue').length;

  async function ligar() {
    setSalvando(true);
    setErro('');
    setMensagem('');
    try {
      const criar = escolha === CRIAR;
      const r = await ligarClienteClickUp({ dealId: row.id, pastaId: criar ? '' : escolha, sigla, criar });
      setMensagem(criar
        ? `Pasta criada no ClickUp com a lista Demandas e as tarefas de briefing e brutos. Sigla ${r.sigla}.`
        : `Pasta ligada. As demandas dela aparecem com a sigla ${r.sigla}.`);
      setRecemLigado(true);
      onLigado?.({ clickup_folder_id: r.pasta, sigla: r.sigla });
    } catch (err) {
      setErro(err.message);
    } finally {
      setSalvando(false);
    }
  }

  if (!estado) return null;

  return (
    <section className="rounded-xl border border-hagav-border bg-hagav-surface p-4 space-y-3" aria-label="ClickUp">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-hagav-white">ClickUp</p>
        {row?.sigla && pastaLigada && <span className="font-mono text-xs font-semibold text-hagav-gold" title="Sigla usada nos códigos das demandas">{row.sigla}</span>}
      </div>

      {!estado.configurado ? (
        <p className="text-xs text-hagav-gray">O ClickUp ainda não está ligado ao painel. Em Demandas está o passo a passo.</p>
      ) : pastaLigada ? (
        <>
          <p className="text-xs text-hagav-light">
            Pasta <span className="text-hagav-white">{pastaLigada.nome}</span> · {abertas} {abertas === 1 ? 'demanda aberta' : 'demandas abertas'} · {entregues} {entregues === 1 ? 'entregue' : 'entregues'}
          </p>
          <div className="flex flex-wrap gap-2">
            <a href={`/admin/producao/?cliente=${encodeURIComponent(row.nome || '')}`} className="btn-ghost btn-sm">
              <ClipboardList size={13} /> Ver demandas
            </a>
            {pastaLigada.listas?.[0] && estado.team_id && (
              <a href={linkDaLista(estado.team_id, pastaLigada.listas[0])} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">
                <ExternalLink size={13} /> Abrir no ClickUp
              </a>
            )}
          </div>
        </>
      ) : recemLigado ? (
        <p className="text-xs text-hagav-gray flex items-center gap-1.5"><RefreshCw size={12} className="animate-spin" /> Atualizando com o ClickUp…</p>
      ) : (
        <>
          <p className="text-xs text-hagav-light">Este cliente ainda não tem pasta no ClickUp. Ligue uma que já existe ou crie uma nova com a lista Demandas.</p>
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_96px_auto] gap-2 items-end">
            <label className="text-xs text-hagav-gray">
              Pasta
              <select value={escolha} onChange={(e) => setEscolha(e.target.value)} className="hselect w-full mt-1.5">
                <option value={CRIAR}>Criar pasta nova: {row?.nome}</option>
                {livres.map((p) => <option key={p.id} value={p.id}>Ligar a: {p.nome}</option>)}
              </select>
            </label>
            <label className="text-xs text-hagav-gray">
              Sigla
              <input
                value={sigla}
                onChange={(e) => setSigla(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4))}
                className="hinput w-full mt-1.5 font-mono uppercase"
                aria-describedby="sigla-ajuda"
              />
            </label>
            <button type="button" onClick={ligar} disabled={salvando || sigla.length < 2} className="btn-gold">
              {salvando ? <RefreshCw size={13} className="animate-spin" /> : escolha === CRIAR ? <FolderPlus size={13} /> : <Link2 size={13} />}
              {escolha === CRIAR ? 'Criar no ClickUp' : 'Ligar pasta'}
            </button>
          </div>
          <p id="sigla-ajuda" className="text-[11px] text-hagav-gray">A sigla abre o código de cada demanda (ex.: {sigla || 'AL'}-01) e se repete no Drive, no Premiere e no Financeiro.</p>
        </>
      )}

      {mensagem && <p role="status" className="text-xs text-emerald-300">{mensagem}</p>}
      {erro && <p role="alert" className="text-xs text-red-300">{erro}</p>}
    </section>
  );
}
