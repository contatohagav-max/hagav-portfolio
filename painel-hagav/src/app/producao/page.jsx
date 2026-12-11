'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowLeft, ArrowRight, CalendarClock, ClipboardList, ExternalLink, FolderOpen,
  PackageCheck, RefreshCw, Search, Users, Zap,
} from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { fetchProductionJobs, updateProductionJob } from '@/lib/supabase';
import { MATERIAL_STATUS_LABELS, PRODUCTION_STAGES } from '@/lib/operations';
import {
  ativarAvisosClickUp, demandasDoQuadro, descricaoLimpa, haQuanto, lerEstadoClickUp, linksDoJob,
  mudarStatusClickUp, primeirosNomes, sincronizarClickUp, syncVencida, textoQuantidade,
} from '@/lib/clickup';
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
const ENTREGUES_RESUMIDAS = 6;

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

const doClickUp = (job) => job?.origem === 'clickup' && job?.clickup_task_id;

function PontoStatus({ cor }) {
  return <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full shrink-0" style={{ background: cor || '#8d8d8d' }} />;
}

function LinkPequeno({ href, icone: Icone, children }) {
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-hagav-border px-1.5 py-0.5 text-[11px] text-hagav-light hover:border-hagav-gold/50 hover:text-hagav-gold-light transition-colors">
      <Icone size={11} aria-hidden="true" /> {children}
    </a>
  );
}

function EditorDemanda({ job, onClose, onSaved }) {
  const [form, setForm] = useState({});
  const [detalhes, setDetalhes] = useState(false);
  const [verDescricao, setVerDescricao] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const espelho = doClickUp(job);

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
    setVerDescricao(false);
  }, [job]);

  const campo = (nome, valor) => setForm((f) => ({ ...f, [nome]: valor }));
  const limpo = (v) => String(v || '').trim() || null;

  async function salvar() {
    setSalvando(true);
    setErro('');
    try {
      // Demanda do ClickUp: status, prazo, responsavel e links vem de la. Aqui so o que e do painel.
      const patch = espelho
        ? {
          proxima_acao: form.proxima_acao,
          projeto_premiere: limpo(form.projeto_premiere),
          observacoes: form.observacoes,
          horas_estimadas: Math.max(0, Number(form.horas_estimadas || 0)),
          horas_realizadas: Math.max(0, Number(form.horas_realizadas || 0)),
        }
        : {
          ...form,
          clickup_url: limpo(form.clickup_url),
          pasta_materiais: limpo(form.pasta_materiais),
          pasta_entrega: limpo(form.pasta_entrega),
          projeto_premiere: limpo(form.projeto_premiere),
          prazo_em: form.prazo_em ? new Date(form.prazo_em).toISOString() : null,
          horas_estimadas: Math.max(0, Number(form.horas_estimadas || 0)),
          horas_realizadas: Math.max(0, Number(form.horas_realizadas || 0)),
          motivo_bloqueio: form.status === 'bloqueado' ? form.motivo_bloqueio : null,
        };
      const atualizado = await updateProductionJob(job.id, patch);
      onSaved?.(atualizado);
      onClose?.();
    } catch (err) {
      console.error('[Demandas][Salvar]', err);
      setErro('Não foi possível salvar a demanda.');
    } finally {
      setSalvando(false);
    }
  }

  const links = linksDoJob(job);
  const descricao = descricaoLimpa(job?.descricao);

  return (
    <Modal open={Boolean(job)} onClose={onClose} title={espelho ? `${job?.codigo ? `${job.codigo} · ` : ''}${job?.cliente_nome || 'Demanda'}` : job?.cliente_nome || 'Demanda'} width="max-w-2xl">
      <div className="space-y-4">
        <div className="space-y-1">
          <p className="text-sm text-hagav-white">{job?.titulo}</p>
          {espelho ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-hagav-gray">
              <span className="inline-flex items-center gap-1.5 text-hagav-light"><PontoStatus cor={job.clickup_status_cor} /> {job.clickup_status}</span>
              {textoQuantidade(job) && <span>{textoQuantidade(job)}</span>}
              {job.prazo_em && <span className={atrasada(job) ? 'text-red-300' : ''}>Prazo {fmtDate(job.prazo_em)}</span>}
              {job.responsavel && <span>{primeirosNomes(job.responsavel)}</span>}
              {job.clickup_list_nome && <span>Lista: {job.clickup_list_nome}</span>}
            </p>
          ) : (
            <p className="text-xs text-hagav-gray">{job?.servico || 'Serviço não informado'}</p>
          )}
        </div>

        {espelho && (
          <div className="rounded-xl border border-hagav-border bg-hagav-surface p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-hagav-light">Status, prazo, responsável e links vêm do ClickUp.</p>
              <a href={job.clickup_url} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">
                <ExternalLink size={13} /> Abrir no ClickUp
              </a>
            </div>
            {links.length > 0 ? (
              <ul className="space-y-1.5">
                {links.map((link) => (
                  <li key={link.url} className="flex items-center justify-between gap-3 text-xs">
                    <span className="min-w-0 truncate text-hagav-light">{link.rotulo}</span>
                    <a href={link.url} target="_blank" rel="noreferrer" className="shrink-0 text-hagav-gold hover:underline">Abrir</a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-hagav-gray">A tarefa não tem links do Drive na descrição.</p>
            )}
            {descricao && (
              <div>
                <button type="button" onClick={() => setVerDescricao((v) => !v)} aria-expanded={verDescricao} className="text-xs text-hagav-gold hover:underline">
                  {verDescricao ? 'Esconder a descrição' : 'Ver a descrição da tarefa'}
                </button>
                {verDescricao && <p className="mt-2 whitespace-pre-wrap break-words text-xs text-hagav-light max-h-64 overflow-y-auto">{descricao}</p>}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {!espelho && (
            <>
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
            </>
          )}
          <label className="text-xs text-hagav-gray md:col-span-2">
            Próximo passo
            <input value={form.proxima_acao || ''} onChange={(e) => campo('proxima_acao', e.target.value)} className="hinput w-full mt-1.5" placeholder="Ex.: pedir os vídeos brutos ao cliente" />
          </label>
          {!espelho && form.status === 'bloqueado' && (
            <label className="text-xs text-red-300 md:col-span-2">
              O que está faltando
              <input value={form.motivo_bloqueio || ''} onChange={(e) => campo('motivo_bloqueio', e.target.value)} className="hinput w-full mt-1.5 border-red-500/30" />
            </label>
          )}
          {!espelho && (
            <>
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
            </>
          )}
          {espelho && (
            <label className="text-xs text-hagav-gray md:col-span-2">
              Projeto do Premiere
              <input value={form.projeto_premiere || ''} onChange={(e) => campo('projeto_premiere', e.target.value)} className="hinput w-full mt-1.5" placeholder={job?.codigo ? `Ex.: ${job.codigo}.prproj` : 'Caminho do projeto'} />
            </label>
          )}
          <label className="text-xs text-hagav-gray md:col-span-2">
            Observações
            <textarea rows={3} value={form.observacoes || ''} onChange={(e) => campo('observacoes', e.target.value)} className="hinput w-full mt-1.5 resize-none" />
          </label>
        </div>

        <button type="button" onClick={() => setDetalhes((v) => !v)} aria-expanded={detalhes} className="text-xs text-hagav-gold hover:underline">
          {detalhes ? 'Esconder detalhes de edição' : espelho ? 'Horas de edição' : 'Mais detalhes (materiais, pastas, horas)'}
        </button>
        {detalhes && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {!espelho && (
              <label className="text-xs text-hagav-gray">
                Materiais do cliente
                <select value={form.materiais_status || ''} onChange={(e) => campo('materiais_status', e.target.value)} className="hselect w-full mt-1.5">
                  {Object.entries(MATERIAL_STATUS_LABELS).map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
                </select>
              </label>
            )}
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
            {!espelho && (
              <>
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
              </>
            )}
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

function CartaoDemanda({ job, coluna, statusDaLista, mudando, onAbrir, onMover, onStatusClickUp }) {
  const tarde = atrasada(job);
  const travada = job.status === 'bloqueado';
  const espelho = doClickUp(job);
  const quantidade = textoQuantidade(job);
  return (
    <li className={classNames('rounded-xl border bg-hagav-card p-3 space-y-2', tarde || travada ? 'border-red-500/40' : 'border-hagav-border')}>
      {espelho && (
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-mono font-semibold text-hagav-gold">{job.codigo || 'ClickUp'}</span>
          <span className="inline-flex min-w-0 items-center gap-1.5 text-hagav-light">
            <PontoStatus cor={job.clickup_status_cor} /> <span className="truncate">{job.clickup_status}</span>
          </span>
        </div>
      )}
      <button type="button" onClick={() => onAbrir(job)} className="w-full text-left space-y-1">
        {espelho ? (
          <>
            <p className="text-sm font-semibold text-hagav-white leading-snug line-clamp-2">{job.titulo}</p>
            <p className="text-xs text-hagav-light leading-snug">{job.cliente_nome}{quantidade ? ` · ${quantidade}` : ''}</p>
          </>
        ) : (
          <>
            <p className="text-sm font-semibold text-hagav-white leading-snug">{job.cliente_nome}</p>
            <p className="text-xs text-hagav-light leading-snug line-clamp-2">{job.servico || job.titulo}</p>
          </>
        )}
        {job.proxima_acao && <p className="text-[11px] text-hagav-gray line-clamp-2">Próximo: {job.proxima_acao}</p>}
      </button>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
        {!espelho && <span className="badge bg-hagav-muted/40 text-hagav-light border-hagav-border">{travada ? 'Travada' : ROTULO_ETAPA[job.status] || job.status}</span>}
        {job.prazo_em && (
          <span className={classNames('inline-flex items-center gap-1', tarde ? 'text-red-300' : 'text-hagav-gray')}>
            <CalendarClock size={11} aria-hidden="true" /> {tarde ? 'Atrasada: ' : ''}{fmtDate(job.prazo_em)}
          </span>
        )}
        {espelho && job.responsavel && (
          <span className="inline-flex items-center gap-1 text-hagav-gray"><Users size={11} aria-hidden="true" /> {primeirosNomes(job.responsavel)}</span>
        )}
        {job.prioridade === 'alta' && job.status !== 'entregue' && <span className="text-amber-300">Prioridade alta</span>}
      </div>
      {espelho && (job.pasta_materiais || job.pasta_entrega || job.clickup_url) && (
        <div className="flex flex-wrap gap-1.5">
          <LinkPequeno href={job.pasta_materiais} icone={FolderOpen}>Brutos</LinkPequeno>
          <LinkPequeno href={job.pasta_entrega} icone={PackageCheck}>Entrega</LinkPequeno>
          <LinkPequeno href={job.clickup_url} icone={ExternalLink}>ClickUp</LinkPequeno>
        </div>
      )}
      {espelho ? (
        statusDaLista.length > 0 && (
          <label className="flex items-center gap-2 pt-1 text-[11px] text-hagav-gray">
            <span className="shrink-0">Mudar no ClickUp</span>
            <select
              value={job.clickup_status || ''}
              disabled={mudando}
              onChange={(e) => onStatusClickUp(job, e.target.value)}
              className="hselect min-w-0 flex-1 py-1 text-xs"
              aria-label={`Status de ${job.codigo || job.titulo} no ClickUp`}
            >
              {!statusDaLista.some((s) => s.status === job.clickup_status) && <option value={job.clickup_status || ''}>{job.clickup_status}</option>}
              {statusDaLista.map((s) => <option key={s.status} value={s.status}>{s.status}</option>)}
            </select>
            {mudando && <RefreshCw size={12} className="animate-spin text-hagav-gold" aria-label="Mudando" />}
          </label>
        )
      ) : (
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
      )}
    </li>
  );
}

function FaixaClickUp({ estado, erroEstado, sincronizando, ativando, onSincronizar, onAtivar }) {
  if (erroEstado) {
    return <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">{erroEstado}</p>;
  }
  if (!estado) return null;
  if (!estado.configurado) {
    return (
      <div className="hcard p-4 space-y-2">
        <p className="text-sm font-semibold text-hagav-white">Falta ligar o ClickUp</p>
        <p className="text-xs text-hagav-light">Com isso, cada tarefa das pastas de clientes aparece aqui sozinha, com código, status e links do Drive.</p>
        <ol className="list-decimal pl-5 text-xs text-hagav-light space-y-1">
          <li>No ClickUp: sua foto › Configurações › Apps › gere o token de API (começa com pk_).</li>
          <li>No Cloudflare Pages do site: Configurações › Variáveis e segredos › adicione <code className="text-hagav-gold">CLICKUP_API_TOKEN</code> como segredo, com esse token.</li>
          <li>Faça um novo deploy (ou espere o próximo) e volte aqui.</li>
        </ol>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-hagav-gray">
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        Espelho do ClickUp · atualizado {haQuanto(estado.ultima_sync)}
      </span>
      <button type="button" onClick={onSincronizar} disabled={sincronizando} className="btn-ghost btn-sm">
        <RefreshCw size={12} className={sincronizando ? 'animate-spin' : ''} /> {sincronizando ? 'Sincronizando…' : 'Sincronizar'}
      </button>
      {estado.webhook?.ativo ? (
        <span className="inline-flex items-center gap-1 text-emerald-300"><Zap size={12} aria-hidden="true" /> Atualiza na hora</span>
      ) : (
        <button type="button" onClick={onAtivar} disabled={ativando} className="btn-ghost btn-sm" title="O ClickUp avisa o painel a cada mudança">
          <Zap size={12} /> {ativando ? 'Ligando…' : 'Atualizar na hora'}
        </button>
      )}
    </div>
  );
}

export default function DemandasPage() {
  const searchParams = useSearchParams();
  const [jobs, setJobs] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [busca, setBusca] = useState(searchParams.get('search') || '');
  const [cliente, setCliente] = useState(searchParams.get('cliente') || '');
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');
  const [editando, setEditando] = useState(null);
  const [estado, setEstado] = useState(null);
  const [erroEstado, setErroEstado] = useState('');
  const [sincronizando, setSincronizando] = useState(false);
  const [ativando, setAtivando] = useState(false);
  const [mudando, setMudando] = useState('');
  const [verTodasEntregues, setVerTodasEntregues] = useState(false);
  const syncAutomatica = useRef(false);
  const timerAviso = useRef(null);

  useEffect(() => {
    const vindo = searchParams.get('search');
    if (vindo) setBusca(vindo);
    const vindoCliente = searchParams.get('cliente');
    if (vindoCliente) setCliente(vindoCliente);
  }, [searchParams]);

  const avisar = useCallback((texto, ms = 2600) => {
    setAviso(texto);
    clearTimeout(timerAviso.current);
    timerAviso.current = setTimeout(() => setAviso(''), ms);
  }, []);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro('');
    try {
      setJobs(await fetchProductionJobs({ limit: 3000 }));
    } catch (err) {
      console.error('[Demandas]', err);
      setErro('Não foi possível carregar as demandas.');
    } finally {
      setCarregando(false);
    }
  }, []);

  const sincronizar = useCallback(async ({ silenciosa = false } = {}) => {
    setSincronizando(true);
    try {
      const r = await sincronizarClickUp();
      setEstado((e) => ({ ...(e || {}), configurado: true, ultima_sync: r.ultima_sync, resumo: r.resumo }));
      lerEstadoClickUp().then(setEstado).catch(() => null);
      await carregar();
      setErroEstado('');
      if (!silenciosa) {
        const novas = r.resumo?.novas || 0;
        avisar(novas ? `ClickUp em dia: ${novas} ${novas === 1 ? 'tarefa nova' : 'tarefas novas'}.` : 'ClickUp em dia.');
      }
    } catch (err) {
      if (!silenciosa || err.code === 'migracao_pendente' || err.code === 'clickup_token_invalido') setErroEstado(err.message);
    } finally {
      setSincronizando(false);
    }
  }, [carregar, avisar]);

  useEffect(() => {
    carregar();
    lerEstadoClickUp()
      .then((dados) => {
        setEstado(dados);
        if (!syncAutomatica.current && syncVencida(dados)) {
          syncAutomatica.current = true;
          sincronizar({ silenciosa: true });
        }
      })
      .catch((err) => {
        if (err.code === 'migracao_pendente') setErroEstado(err.message);
      });
    return () => clearTimeout(timerAviso.current);
  }, [carregar, sincronizar]);

  async function ativarAvisos() {
    setAtivando(true);
    try {
      await ativarAvisosClickUp();
      setEstado(await lerEstadoClickUp());
      avisar('Pronto: o ClickUp vai avisar o painel a cada mudança.');
    } catch (err) {
      avisar(err.message, 4000);
    } finally {
      setAtivando(false);
    }
  }

  async function statusNoClickUp(job, status) {
    if (!status || status === job.clickup_status) return;
    setMudando(job.id);
    try {
      await mudarStatusClickUp(job.clickup_task_id, status);
      await carregar();
      avisar(`${job.codigo || job.titulo}: agora "${status}" no ClickUp.`);
    } catch (err) {
      avisar(err.message, 4000);
    } finally {
      setMudando('');
    }
  }

  const doQuadro = useMemo(() => demandasDoQuadro(jobs), [jobs]);

  const clientes = useMemo(() => {
    const contagem = new Map();
    doQuadro.forEach((j) => {
      if (['entregue', 'arquivado'].includes(j.status)) return;
      contagem.set(j.cliente_nome, (contagem.get(j.cliente_nome) || 0) + 1);
    });
    return [...contagem.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'));
  }, [doQuadro]);

  const visiveis = useMemo(() => {
    const termo = normalizar(busca);
    const limiteEntregue = Date.now() - DIAS_ENTREGUES_VISIVEIS * 86400000;
    return doQuadro.filter((job) => {
      if (cliente && normalizar(job.cliente_nome) !== normalizar(cliente)) return false;
      if (job.status === 'entregue') {
        const quando = new Date(job.entregue_em || job.updated_at || 0).getTime();
        if (quando && quando < limiteEntregue) return false;
      }
      if (!termo) return true;
      return normalizar([job.codigo, job.cliente_nome, job.titulo, job.servico, job.responsavel, job.proxima_acao, job.clickup_status].join(' ')).includes(termo);
    });
  }, [doQuadro, busca, cliente]);

  const numeros = useMemo(() => {
    const abertas = doQuadro.filter((j) => !['entregue', 'arquivado'].includes(j.status));
    return {
      abertas: abertas.length,
      atrasadas: abertas.filter(atrasada).length,
      travadas: abertas.filter((j) => j.status === 'bloqueado').length,
    };
  }, [doQuadro]);

  async function mover(job, destino, statusFixo) {
    const coluna = COLUNAS[destino];
    if (!coluna) return;
    const status = statusFixo || coluna.entrada;
    const antes = jobs;
    setJobs((atual) => atual.map((j) => (j.id === job.id ? { ...j, status } : j)));
    try {
      const atualizado = await updateProductionJob(job.id, { status });
      setJobs((atual) => atual.map((j) => (j.id === atualizado.id ? atualizado : j)));
      avisar(`${job.cliente_nome}: ${status === 'entregue' ? 'entregue' : `agora em ${coluna.titulo}`}.`);
    } catch (err) {
      console.error('[Demandas][Mover]', err);
      setJobs(antes);
      avisar('Não foi possível mover a demanda.');
    }
  }

  function salvarLocal(atualizado) {
    setJobs((atual) => atual.map((j) => (j.id === atualizado.id ? atualizado : j)));
    avisar('Demanda salva.', 2200);
  }

  const chip = (ativo) => classNames(
    'rounded-full border px-3 py-1 text-xs transition-colors whitespace-nowrap',
    ativo ? 'border-hagav-gold/60 bg-hagav-gold/15 text-hagav-gold-light' : 'border-hagav-border text-hagav-light hover:border-hagav-gold/40',
  );

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Demandas</h1>
          <p className="page-subtitle">
            Cada tarefa das pastas de clientes no ClickUp aparece aqui sozinha. Contrato aprovado sem pasta no ClickUp também.
          </p>
        </div>
        <button type="button" onClick={carregar} disabled={carregando} className="btn-ghost btn-sm" aria-label="Recarregar a lista" title="Recarregar a lista">
          <RefreshCw size={13} className={carregando ? 'animate-spin' : ''} />
        </button>
      </div>

      <FaixaClickUp
        estado={estado}
        erroEstado={erroEstado}
        sincronizando={sincronizando}
        ativando={ativando}
        onSincronizar={() => sincronizar()}
        onAtivar={ativarAvisos}
      />

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-hagav-gray" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar código, cliente, tarefa ou editor..." className="hinput w-full pl-8" />
        </div>
        <p className="self-center text-xs text-hagav-light whitespace-nowrap">
          {numeros.abertas} {numeros.abertas === 1 ? 'aberta' : 'abertas'}
          {numeros.atrasadas > 0 && <span className="text-red-300"> · {numeros.atrasadas} {numeros.atrasadas === 1 ? 'atrasada' : 'atrasadas'}</span>}
          {numeros.travadas > 0 && <span className="text-amber-300"> · {numeros.travadas} {numeros.travadas === 1 ? 'travada' : 'travadas'}</span>}
        </p>
      </div>

      {clientes.length > 1 && (
        <div className="overflow-x-auto">
          <div className="flex w-max gap-1.5 pb-1" role="group" aria-label="Filtrar por cliente">
            <button type="button" onClick={() => setCliente('')} aria-pressed={!cliente} className={chip(!cliente)}>Todos</button>
            {clientes.map(([nome, total]) => {
              const ativo = normalizar(cliente) === normalizar(nome);
              return (
                <button key={nome} type="button" onClick={() => setCliente(ativo ? '' : nome)} aria-pressed={ativo} className={chip(ativo)}>
                  {nome} <span className="text-hagav-gray">{total}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {erro && <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{erro}</p>}
      {aviso && (
        <p role="status" className="fixed bottom-5 right-5 left-5 sm:left-auto z-50 text-xs text-hagav-white bg-hagav-card border border-hagav-gold/40 rounded-lg px-3 py-2 shadow-lg">{aviso}</p>
      )}

      {carregando && jobs.length === 0 ? (
        <div className="py-20 flex justify-center"><RefreshCw className="animate-spin text-hagav-gold" /></div>
      ) : doQuadro.length === 0 ? (
        <div className="hcard p-10 text-center space-y-2">
          <ClipboardList size={22} className="mx-auto text-hagav-gray" />
          <p className="text-sm text-hagav-light">Nenhuma demanda ainda</p>
          <p className="text-xs text-hagav-gray">Quando uma tarefa for criada no ClickUp ou um orçamento for aprovado, a demanda aparece aqui.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-3 items-start">
          {COLUNAS.map((coluna, indice) => {
            const ultima = indice === COLUNAS.length - 1;
            const todos = visiveis
              .filter((j) => (COLUNA_DA_ETAPA[j.status] ?? 0) === indice)
              .sort(ultima
                ? (a, b) => String(b.entregue_em || b.updated_at || '').localeCompare(String(a.entregue_em || a.updated_at || ''))
                : (a, b) => (atrasada(b) - atrasada(a)) || String(a.prazo_em || '9').localeCompare(String(b.prazo_em || '9')));
            const itens = ultima && !verTodasEntregues ? todos.slice(0, ENTREGUES_RESUMIDAS) : todos;
            return (
              <section key={coluna.id} className="hcard p-3 space-y-3" aria-label={coluna.titulo}>
                <h2 className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-hagav-light">
                  {coluna.titulo}
                  <span className="text-hagav-gray font-normal">{todos.length}</span>
                </h2>
                {itens.length ? (
                  <ul className="space-y-2">
                    {itens.map((job) => (
                      <CartaoDemanda
                        key={job.id}
                        job={job}
                        coluna={indice}
                        statusDaLista={estado?.listas?.[job.clickup_list_id]?.statuses || []}
                        mudando={mudando === job.id}
                        onAbrir={setEditando}
                        onMover={mover}
                        onStatusClickUp={statusNoClickUp}
                      />
                    ))}
                  </ul>
                ) : (
                  <p className="text-[11px] text-hagav-gray py-4 text-center">Nada aqui</p>
                )}
                {ultima && todos.length > ENTREGUES_RESUMIDAS && (
                  <button type="button" onClick={() => setVerTodasEntregues((v) => !v)} className="btn-ghost btn-sm w-full justify-center">
                    {verTodasEntregues ? 'Mostrar só as últimas' : `Ver todas (${todos.length})`}
                  </button>
                )}
                {ultima && <p className="text-[11px] text-hagav-gray text-center">Entregues nos últimos {DIAS_ENTREGUES_VISIVEIS} dias</p>}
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
