'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, CalendarClock, ClipboardList, RefreshCw, Search } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { fetchProductionJobs, updateProductionJob } from '@/lib/supabase';
import { MATERIAL_STATUS_LABELS, PRODUCTION_STAGES } from '@/lib/operations';
import { classNames, fmtDate } from '@/lib/utils';

// Quatro colunas simples. Cada uma junta as etapas detalhadas que ja existem no banco.
const COLUNAS = [
  { id: 'fazer', titulo: 'A fazer', etapas: ['aguardando_materiais', 'pronto_preparar', 'bloqueado'], entrada: 'pronto_preparar' },
  { id: 'editando', titulo: 'Editando', etapas: ['em_edicao', 'ajustes', 'renderizando'], entrada: 'em_edicao' },
  { id: 'revisao', titulo: 'Em revisão', etapas: ['revisao_interna', 'revisao_cliente', 'aprovado'], entrada: 'revisao_cliente' },
  { id: 'pronto', titulo: 'Pronto e entregue', etapas: ['pronto_entrega', 'entregue'], entrada: 'entregue' },
];
const COLUNA_DA_ETAPA = Object.fromEntries(COLUNAS.flatMap((c, i) => c.etapas.map((e) => [e, i])));
const ROTULO_ETAPA = Object.fromEntries(PRODUCTION_STAGES.map((s) => [s.id, s.label]));
const DIAS_ENTREGUES_VISIVEIS = 30;

function normalizar(valor) {
  return String(valor || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

function paraDataLocal(valor) {
  if (!valor) return '';
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return '';
  return new Date(data.getTime() - data.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function atrasada(job) {
  if (!job.prazo_em || ['entregue', 'arquivado', 'pronto_entrega'].includes(job.status)) return false;
  const prazo = new Date(job.prazo_em).getTime();
  return Number.isFinite(prazo) && prazo < Date.now();
}

function EditorDemanda({ job, onClose, onSaved }) {
  const [form, setForm] = useState({});
  const [detalhes, setDetalhes] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    setForm({
      status: job?.status || 'aguardando_materiais',
      prioridade: job?.prioridade || 'media',
      materiais_status: job?.materiais_status || 'pendente',
      responsavel: job?.responsavel || '',
      proxima_acao: job?.proxima_acao || '',
      prazo_em: paraDataLocal(job?.prazo_em),
      horas_estimadas: String(job?.horas_estimadas || 0),
      horas_realizadas: String(job?.horas_realizadas || 0),
      clickup_url: job?.clickup_url || '',
      pasta_materiais: job?.pasta_materiais || '',
      pasta_entrega: job?.pasta_entrega || '',
      projeto_premiere: job?.projeto_premiere || '',
      motivo_bloqueio: job?.motivo_bloqueio || '',
      observacoes: job?.observacoes || '',
    });
    setErro('');
    setDetalhes(false);
  }, [job]);

  const campo = (nome, valor) => setForm((f) => ({ ...f, [nome]: valor }));
  const limpo = (v) => String(v || '').trim() || null;

  async function salvar() {
    setSalvando(true);
    setErro('');
    try {
      const atualizado = await updateProductionJob(job.id, {
        ...form,
        clickup_url: limpo(form.clickup_url),
        pasta_materiais: limpo(form.pasta_materiais),
        pasta_entrega: limpo(form.pasta_entrega),
        projeto_premiere: limpo(form.projeto_premiere),
        prazo_em: form.prazo_em ? new Date(form.prazo_em).toISOString() : null,
        horas_estimadas: Math.max(0, Number(form.horas_estimadas || 0)),
        horas_realizadas: Math.max(0, Number(form.horas_realizadas || 0)),
        motivo_bloqueio: form.status === 'bloqueado' ? form.motivo_bloqueio : null,
      });
      onSaved?.(atualizado);
      onClose?.();
    } catch (err) {
      console.error('[Demandas][Salvar]', err);
      setErro('Não foi possível salvar a demanda.');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Modal open={Boolean(job)} onClose={onClose} title={job?.cliente_nome || 'Demanda'} width="max-w-2xl">
      <div className="space-y-4">
        <div>
          <p className="text-sm text-hagav-white">{job?.titulo}</p>
          <p className="text-xs text-hagav-gray">{job?.servico || 'Serviço não informado'}</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="text-xs text-hagav-gray">
            Etapa
            <select value={form.status || ''} onChange={(e) => campo('status', e.target.value)} className="hselect w-full mt-1.5">
              {COLUNAS.map((col) => (
                <optgroup key={col.id} label={col.titulo}>
                  {col.etapas.map((id) => <option key={id} value={id}>{id === 'bloqueado' ? 'Travada (falta algo)' : ROTULO_ETAPA[id]}</option>)}
                </optgroup>
              ))}
              <option value="arquivado">Arquivada</option>
            </select>
          </label>
          <label className="text-xs text-hagav-gray">
            Prazo
            <input type="datetime-local" value={form.prazo_em || ''} onChange={(e) => campo('prazo_em', e.target.value)} className="hinput w-full mt-1.5" />
          </label>
          <label className="text-xs text-hagav-gray md:col-span-2">
            Próximo passo
            <input value={form.proxima_acao || ''} onChange={(e) => campo('proxima_acao', e.target.value)} className="hinput w-full mt-1.5" placeholder="Ex.: pedir os vídeos brutos ao cliente" />
          </label>
          {form.status === 'bloqueado' && (
            <label className="text-xs text-red-300 md:col-span-2">
              O que está faltando
              <input value={form.motivo_bloqueio || ''} onChange={(e) => campo('motivo_bloqueio', e.target.value)} className="hinput w-full mt-1.5 border-red-500/30" />
            </label>
          )}
          <label className="text-xs text-hagav-gray">
            Quem cuida
            <input value={form.responsavel || ''} onChange={(e) => campo('responsavel', e.target.value)} className="hinput w-full mt-1.5" />
          </label>
          <label className="text-xs text-hagav-gray">
            Prioridade
            <select value={form.prioridade || ''} onChange={(e) => campo('prioridade', e.target.value)} className="hselect w-full mt-1.5">
              <option value="baixa">Baixa</option>
              <option value="media">Média</option>
              <option value="alta">Alta</option>
            </select>
          </label>
          <label className="text-xs text-hagav-gray md:col-span-2">
            Observações
            <textarea rows={3} value={form.observacoes || ''} onChange={(e) => campo('observacoes', e.target.value)} className="hinput w-full mt-1.5 resize-none" />
          </label>
        </div>

        <button type="button" onClick={() => setDetalhes((v) => !v)} aria-expanded={detalhes} className="text-xs text-hagav-gold hover:underline">
          {detalhes ? 'Esconder detalhes de edição' : 'Mais detalhes (materiais, pastas, horas)'}
        </button>
        {detalhes && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="text-xs text-hagav-gray">
              Materiais do cliente
              <select value={form.materiais_status || ''} onChange={(e) => campo('materiais_status', e.target.value)} className="hselect w-full mt-1.5">
                {Object.entries(MATERIAL_STATUS_LABELS).map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-hagav-gray">
                Horas previstas
                <input type="number" min="0" step="0.25" value={form.horas_estimadas || '0'} onChange={(e) => campo('horas_estimadas', e.target.value)} className="hinput w-full mt-1.5" />
              </label>
              <label className="text-xs text-hagav-gray">
                Horas feitas
                <input type="number" min="0" step="0.25" value={form.horas_realizadas || '0'} onChange={(e) => campo('horas_realizadas', e.target.value)} className="hinput w-full mt-1.5" />
              </label>
            </div>
            <label className="text-xs text-hagav-gray">
              Pasta de materiais
              <input value={form.pasta_materiais || ''} onChange={(e) => campo('pasta_materiais', e.target.value)} className="hinput w-full mt-1.5" />
            </label>
            <label className="text-xs text-hagav-gray">
              Pasta de entrega
              <input value={form.pasta_entrega || ''} onChange={(e) => campo('pasta_entrega', e.target.value)} className="hinput w-full mt-1.5" />
            </label>
            <label className="text-xs text-hagav-gray">
              Projeto Premiere
              <input value={form.projeto_premiere || ''} onChange={(e) => campo('projeto_premiere', e.target.value)} className="hinput w-full mt-1.5" />
            </label>
            <label className="text-xs text-hagav-gray">
              Link da tarefa (ClickUp)
              <input value={form.clickup_url || ''} onChange={(e) => campo('clickup_url', e.target.value)} placeholder="https://app.clickup.com/t/..." className="hinput w-full mt-1.5" />
            </label>
          </div>
        )}

        {erro && <p className="text-xs text-red-300">{erro}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-ghost">Cancelar</button>
          <button type="button" onClick={salvar} disabled={salvando} className="btn-gold">
            {salvando && <RefreshCw size={13} className="animate-spin" />}
            Salvar
          </button>
        </div>
      </div>
    </Modal>
  );
}

function CartaoDemanda({ job, coluna, onAbrir, onMover }) {
  const tarde = atrasada(job);
  const travada = job.status === 'bloqueado';
  return (
    <li className={classNames('rounded-xl border bg-hagav-card p-3 space-y-2', tarde || travada ? 'border-red-500/40' : 'border-hagav-border')}>
      <button type="button" onClick={() => onAbrir(job)} className="w-full text-left space-y-1">
        <p className="text-sm font-semibold text-hagav-white leading-snug">{job.cliente_nome}</p>
        <p className="text-xs text-hagav-light leading-snug line-clamp-2">{job.servico || job.titulo}</p>
        {job.proxima_acao && <p className="text-[11px] text-hagav-gray line-clamp-2">Próximo: {job.proxima_acao}</p>}
      </button>
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="badge bg-hagav-muted/40 text-hagav-light border-hagav-border">{travada ? 'Travada' : ROTULO_ETAPA[job.status] || job.status}</span>
        {job.prazo_em && (
          <span className={classNames('inline-flex items-center gap-1', tarde ? 'text-red-300' : 'text-hagav-gray')}>
            <CalendarClock size={11} aria-hidden="true" /> {tarde ? 'Atrasada: ' : ''}{fmtDate(job.prazo_em)}
          </span>
        )}
        {job.prioridade === 'alta' && <span className="text-amber-300">Prioridade alta</span>}
      </div>
      <div className="flex justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => onMover(job, coluna - 1)}
          disabled={coluna === 0}
          className="btn-ghost btn-sm px-2 disabled:opacity-30"
          aria-label={`Voltar ${job.cliente_nome} para ${COLUNAS[coluna - 1]?.titulo || ''}`}
          title="Voltar uma etapa"
        >
          <ArrowLeft size={13} />
        </button>
        {coluna < COLUNAS.length - 1 ? (
          <button type="button" onClick={() => onMover(job, coluna + 1)} className="btn-ghost btn-sm">
            {COLUNAS[coluna + 1].titulo} <ArrowRight size={13} />
          </button>
        ) : job.status !== 'entregue' ? (
          <button type="button" onClick={() => onMover(job, coluna, 'entregue')} className="btn-ghost btn-sm">Marcar entregue</button>
        ) : (
          <span className="text-[11px] text-emerald-300 self-center">Entregue</span>
        )}
      </div>
    </li>
  );
}

export default function DemandasPage() {
  const searchParams = useSearchParams();
  const [jobs, setJobs] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [busca, setBusca] = useState(searchParams.get('search') || '');
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');
  const [editando, setEditando] = useState(null);

  useEffect(() => {
    const vindo = searchParams.get('search');
    if (vindo) setBusca(vindo);
  }, [searchParams]);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro('');
    try {
      setJobs(await fetchProductionJobs());
    } catch (err) {
      console.error('[Demandas]', err);
      setErro('Não foi possível carregar as demandas.');
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  const visiveis = useMemo(() => {
    const termo = normalizar(busca);
    const limiteEntregue = Date.now() - DIAS_ENTREGUES_VISIVEIS * 86400000;
    return jobs.filter((job) => {
      if (job.status === 'arquivado') return false;
      if (job.status === 'entregue') {
        const quando = new Date(job.entregue_em || job.updated_at || 0).getTime();
        if (quando && quando < limiteEntregue) return false;
      }
      if (!termo) return true;
      return normalizar([job.cliente_nome, job.titulo, job.servico, job.responsavel, job.proxima_acao].join(' ')).includes(termo);
    });
  }, [jobs, busca]);

  const numeros = useMemo(() => {
    const abertas = jobs.filter((j) => !['entregue', 'arquivado'].includes(j.status));
    return {
      abertas: abertas.length,
      atrasadas: abertas.filter(atrasada).length,
      travadas: abertas.filter((j) => j.status === 'bloqueado').length,
    };
  }, [jobs]);

  async function mover(job, destino, statusFixo) {
    const coluna = COLUNAS[destino];
    if (!coluna) return;
    const status = statusFixo || coluna.entrada;
    const antes = jobs;
    setJobs((atual) => atual.map((j) => (j.id === job.id ? { ...j, status } : j)));
    try {
      const atualizado = await updateProductionJob(job.id, { status });
      setJobs((atual) => atual.map((j) => (j.id === atualizado.id ? atualizado : j)));
      setAviso(`${job.cliente_nome}: ${status === 'entregue' ? 'entregue' : `agora em ${coluna.titulo}`}.`);
      setTimeout(() => setAviso(''), 2500);
    } catch (err) {
      console.error('[Demandas][Mover]', err);
      setJobs(antes);
      setAviso('Não foi possível mover a demanda.');
    }
  }

  function salvarLocal(atualizado) {
    setJobs((atual) => atual.map((j) => (j.id === atualizado.id ? atualizado : j)));
    setAviso('Demanda salva.');
    setTimeout(() => setAviso(''), 2200);
  }

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Demandas</h1>
          <p className="page-subtitle">
            O que cada cliente pediu e em que etapa está. Orçamento aprovado vira demanda aqui sozinho.
          </p>
        </div>
        <button type="button" onClick={carregar} disabled={carregando} className="btn-ghost btn-sm" aria-label="Atualizar" title="Atualizar">
          <RefreshCw size={13} className={carregando ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-hagav-gray" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente, serviço ou próximo passo..." className="hinput w-full pl-8" />
        </div>
        <p className="self-center text-xs text-hagav-light whitespace-nowrap">
          {numeros.abertas} {numeros.abertas === 1 ? 'aberta' : 'abertas'}
          {numeros.atrasadas > 0 && <span className="text-red-300"> · {numeros.atrasadas} {numeros.atrasadas === 1 ? 'atrasada' : 'atrasadas'}</span>}
          {numeros.travadas > 0 && <span className="text-amber-300"> · {numeros.travadas} {numeros.travadas === 1 ? 'travada' : 'travadas'}</span>}
        </p>
      </div>

      {erro && <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{erro}</p>}
      {aviso && (
        <p role="status" className="fixed bottom-5 right-5 z-50 text-xs text-hagav-white bg-hagav-card border border-hagav-gold/40 rounded-lg px-3 py-2 shadow-lg">{aviso}</p>
      )}

      {carregando ? (
        <div className="py-20 flex justify-center"><RefreshCw className="animate-spin text-hagav-gold" /></div>
      ) : jobs.length === 0 ? (
        <div className="hcard p-10 text-center space-y-2">
          <ClipboardList size={22} className="mx-auto text-hagav-gray" />
          <p className="text-sm text-hagav-light">Nenhuma demanda ainda</p>
          <p className="text-xs text-hagav-gray">Quando um orçamento for aprovado, a demanda aparece aqui.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-3 items-start">
          {COLUNAS.map((coluna, indice) => {
            const itens = visiveis
              .filter((j) => (COLUNA_DA_ETAPA[j.status] ?? 0) === indice)
              .sort((a, b) => (atrasada(b) - atrasada(a)) || String(a.prazo_em || '9').localeCompare(String(b.prazo_em || '9')));
            return (
              <section key={coluna.id} className="hcard p-3 space-y-3" aria-label={coluna.titulo}>
                <h2 className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-hagav-light">
                  {coluna.titulo}
                  <span className="text-hagav-gray font-normal">{itens.length}</span>
                </h2>
                {itens.length ? (
                  <ul className="space-y-2">
                    {itens.map((job) => (
                      <CartaoDemanda key={job.id} job={job} coluna={indice} onAbrir={setEditando} onMover={mover} />
                    ))}
                  </ul>
                ) : (
                  <p className="text-[11px] text-hagav-gray py-4 text-center">Nada aqui</p>
                )}
                {indice === 0 && numeros.travadas > 0 && (
                  <p className="flex items-center gap-1.5 text-[11px] text-amber-300"><AlertTriangle size={12} /> Travadas ficam aqui até chegar o que falta.</p>
                )}
              </section>
            );
          })}
        </div>
      )}

      {editando && <EditorDemanda job={editando} onClose={() => setEditando(null)} onSaved={salvarLocal} />}
    </div>
  );
}
