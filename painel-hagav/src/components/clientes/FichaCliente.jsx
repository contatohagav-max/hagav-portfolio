'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileText,
  FolderOpen,
  Globe,
  Instagram,
  Link2,
  Palette,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  TIPOS_ARQUIVO,
  linkInstagram,
  normalizarHex,
  normalizarLink,
  novoId,
  pagamentosComNota,
} from '@/lib/ficha-cliente';
import { classNames, fmtBRL, fmtDate } from '@/lib/utils';

export const ABAS_CLIENTE = [
  { id: 'resumo', label: 'Resumo', curto: 'Resumo' },
  { id: 'contrato', label: 'Contrato', curto: 'Contrato' },
  { id: 'idv', label: 'Identidade visual', curto: 'Marca' },
  { id: 'notas', label: 'Notas fiscais', curto: 'Notas' },
  { id: 'arquivos', label: 'Arquivos', curto: 'Arquivos' },
];

/** Abas do pop-up do cliente. `avisos` mostra um numero ao lado do nome. */
export function AbasCliente({ aba, onAba, avisos = {} }) {
  return (
    <div className="overflow-x-auto" role="tablist" aria-label="Partes da ficha do cliente">
      <div className="flex w-max min-w-full gap-0.5 sm:gap-1 rounded-xl border border-hagav-border bg-hagav-surface p-1">
        {ABAS_CLIENTE.map((item) => {
          const ativo = aba === item.id;
          const aviso = avisos[item.id];
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={ativo}
              onClick={() => onAba(item.id)}
              className={classNames(
                'flex-1 inline-flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-3 py-1.5 rounded-[10px] text-xs font-medium whitespace-nowrap',
                ativo ? 'bg-hagav-gold/15 text-hagav-gold' : 'text-hagav-light hover:text-hagav-white',
              )}
            >
              <span className="sm:hidden">{item.curto}</span>
              <span className="hidden sm:inline">{item.label}</span>
              {aviso ? (
                <span className="min-w-[18px] rounded-full bg-amber-400/20 px-1.5 text-[10px] leading-[18px] text-amber-200">{aviso}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Rotulo({ children, htmlFor }) {
  return (
    <label htmlFor={htmlFor} className="text-xs text-hagav-gray uppercase tracking-wider block mb-1.5">{children}</label>
  );
}

function CabecalhoSecao({ icone: Icone, titulo, descricao, editando, onEditar, podeEditar = true }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="flex items-start gap-2.5 min-w-0">
        <span className="mt-0.5 w-8 h-8 shrink-0 rounded-lg bg-hagav-gold/15 text-hagav-gold flex items-center justify-center">
          <Icone size={15} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-hagav-white">{titulo}</p>
          {descricao && <p className="text-[11px] text-hagav-gray">{descricao}</p>}
        </div>
      </div>
      {podeEditar && !editando && (
        <button type="button" className="btn-ghost btn-sm" onClick={onEditar}>
          <Pencil size={12} /> Editar
        </button>
      )}
    </div>
  );
}

function BotoesSalvar({ salvando, onCancelar, onSalvar, rotulo = 'Salvar' }) {
  return (
    <div className="flex flex-wrap justify-end gap-2 pt-1">
      <button type="button" className="btn-ghost btn-sm" onClick={onCancelar} disabled={salvando}>
        <X size={12} /> Cancelar
      </button>
      <button type="button" className="btn-gold btn-sm" onClick={onSalvar} disabled={salvando}>
        {salvando ? <RefreshCw size={12} className="animate-spin" /> : <Check size={12} />} {rotulo}
      </button>
    </div>
  );
}

function LinkExterno({ href, children, icone: Icone = ExternalLink }) {
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="btn-ghost btn-sm max-w-full">
      <Icone size={12} className="shrink-0" /> <span className="truncate">{children}</span>
    </a>
  );
}

function Campo({ rotulo, valor }) {
  if (!valor) return null;
  return (
    <div className="min-w-0">
      <p className="text-[10px] uppercase tracking-wider text-hagav-gray">{rotulo}</p>
      <p className="text-sm text-hagav-light whitespace-pre-line break-words">{valor}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ Sobre */

/** "Sobre o cliente": quem é o contato, onde achar e o que a equipe precisa saber. */
export function SobreCliente({ ficha, salvando, onSalvar }) {
  const sobre = ficha?.sobre || {};
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState(sobre);

  useEffect(() => {
    if (!editando) setRascunho(ficha?.sobre || {});
  }, [ficha, editando]);

  const vazio = !(sobre.contato_nome || sobre.instagram || sobre.site || sobre.area || sobre.observacoes);
  const muda = (campo) => (e) => setRascunho((prev) => ({ ...prev, [campo]: e.target.value }));

  async function salvar() {
    const ok = await onSalvar('sobre', rascunho);
    if (ok) setEditando(false);
  }

  return (
    <section className="rounded-xl border border-hagav-border bg-hagav-surface p-4 space-y-3">
      <CabecalhoSecao
        icone={User}
        titulo="Sobre o cliente"
        descricao="Quem é o contato, onde encontrar e o que a equipe precisa saber."
        editando={editando}
        onEditar={() => setEditando(true)}
      />
      {editando ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <div>
            <Rotulo htmlFor="sobre-contato">Pessoa de contato</Rotulo>
            <input id="sobre-contato" className="hinput w-full" value={rascunho.contato_nome || ''} onChange={muda('contato_nome')} placeholder="Quem fala com a gente" />
          </div>
          <div>
            <Rotulo htmlFor="sobre-cargo">Cargo ou papel</Rotulo>
            <input id="sobre-cargo" className="hinput w-full" value={rascunho.contato_cargo || ''} onChange={muda('contato_cargo')} placeholder="Ex.: sócia, social media" />
          </div>
          <div>
            <Rotulo htmlFor="sobre-instagram">Instagram</Rotulo>
            <input id="sobre-instagram" className="hinput w-full" value={rascunho.instagram || ''} onChange={muda('instagram')} placeholder="@perfil" />
          </div>
          <div>
            <Rotulo htmlFor="sobre-site">Site</Rotulo>
            <input id="sobre-site" className="hinput w-full" value={rascunho.site || ''} onChange={muda('site')} placeholder="site.com.br" />
          </div>
          <div className="md:col-span-2">
            <Rotulo htmlFor="sobre-area">Área ou nicho</Rotulo>
            <input id="sobre-area" className="hinput w-full" value={rascunho.area || ''} onChange={muda('area')} placeholder="Ex.: mentoria de carreira, clínica odontológica" />
          </div>
          <div className="md:col-span-2">
            <Rotulo htmlFor="sobre-obs">O que a equipe precisa saber</Rotulo>
            <textarea id="sobre-obs" rows={3} className="hinput w-full resize-none" value={rascunho.observacoes || ''} onChange={muda('observacoes')} placeholder="Ex.: aprova tudo por áudio, prefere entregas na segunda, não gosta de transições chamativas" />
          </div>
          <div className="md:col-span-2">
            <BotoesSalvar salvando={salvando} onCancelar={() => setEditando(false)} onSalvar={salvar} />
          </div>
        </div>
      ) : vazio ? (
        <p className="text-xs text-hagav-gray">Ainda sem informações. Clique em Editar para anotar o contato, o Instagram e o jeito do cliente.</p>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Campo rotulo="Pessoa de contato" valor={[sobre.contato_nome, sobre.contato_cargo].filter(Boolean).join(' · ')} />
            <Campo rotulo="Área" valor={sobre.area} />
          </div>
          <Campo rotulo="O que a equipe precisa saber" valor={sobre.observacoes} />
          {(sobre.instagram || sobre.site) && (
            <div className="flex flex-wrap gap-2">
              <LinkExterno href={linkInstagram(sobre.instagram)} icone={Instagram}>
                {sobre.instagram.startsWith('@') || /instagram\.com/i.test(sobre.instagram) ? sobre.instagram.replace(/^https?:\/\/(www\.)?/, '') : `@${sobre.instagram}`}
              </LinkExterno>
              <LinkExterno href={normalizarLink(sobre.site)} icone={Globe}>{sobre.site.replace(/^https?:\/\//, '')}</LinkExterno>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------- Identidade visual */

function AmostraCor({ cor }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(cor.hex.toUpperCase());
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1400);
    } catch {
      /* sem permissao de copiar: so nao mostra o aviso */
    }
  }
  return (
    <button
      type="button"
      onClick={copiar}
      title="Copiar código da cor"
      className="group flex items-center gap-2 rounded-lg border border-hagav-border bg-hagav-card px-2 py-1.5 text-left transition-colors hover:border-hagav-gold/50"
    >
      <span className="w-7 h-7 rounded-md border border-white/15 shrink-0" style={{ backgroundColor: cor.hex }} aria-hidden="true" />
      <span className="min-w-0">
        <span className="block text-xs font-mono text-hagav-white">{cor.hex.toUpperCase()}</span>
        <span className="block text-[10px] text-hagav-gray truncate">{copiado ? 'Copiado!' : cor.nome || 'Clique para copiar'}</span>
      </span>
      {copiado ? <Check size={12} className="text-emerald-300" /> : <Copy size={12} className="text-hagav-gray opacity-0 group-hover:opacity-100" />}
    </button>
  );
}

/** Pequena faixa de cores do cliente, usada no cartão da grade. */
export function FaixaCores({ cores = [] }) {
  if (!cores.length) return null;
  return (
    <span className="inline-flex items-center gap-1" aria-label="Cores da marca">
      {cores.slice(0, 5).map((c) => (
        <span key={c.hex} className="w-3 h-3 rounded-full border border-white/20" style={{ backgroundColor: c.hex }} />
      ))}
    </span>
  );
}

export function IdentidadeVisual({ ficha, salvando, onSalvar }) {
  const idv = ficha?.idv || {};
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState(idv);
  const [novaCor, setNovaCor] = useState('#f5a623');
  const [nomeCor, setNomeCor] = useState('');

  useEffect(() => {
    if (!editando) setRascunho(ficha?.idv || {});
  }, [ficha, editando]);

  const vazio = !((idv.cores || []).length || idv.fontes || idv.logo_url || idv.pasta_marca || idv.tom_de_voz || idv.estilo_edicao || idv.referencias || idv.evitar);
  const muda = (campo) => (e) => setRascunho((prev) => ({ ...prev, [campo]: e.target.value }));

  function adicionarCor() {
    const hex = normalizarHex(novaCor);
    if (!hex) return;
    setRascunho((prev) => {
      const cores = (prev.cores || []).filter((c) => c.hex !== hex);
      return { ...prev, cores: [...cores, { hex, nome: nomeCor.trim() }].slice(0, 12) };
    });
    setNomeCor('');
  }

  function removerCor(hex) {
    setRascunho((prev) => ({ ...prev, cores: (prev.cores || []).filter((c) => c.hex !== hex) }));
  }

  async function salvar() {
    const ok = await onSalvar('idv', rascunho);
    if (ok) setEditando(false);
  }

  const referencias = String(idv.referencias || '')
    .split(/\n+/)
    .map((linha) => linha.trim())
    .filter(Boolean);

  return (
    <section className="space-y-4">
      <CabecalhoSecao
        icone={Palette}
        titulo="Identidade visual"
        descricao="Cores, fontes, logo e o estilo de edição deste cliente. Tudo que o editor precisa antes de abrir o projeto."
        editando={editando}
        onEditar={() => setEditando(true)}
      />

      {editando ? (
        <div className="space-y-3">
          <div className="rounded-xl border border-hagav-border bg-hagav-surface p-3 space-y-2">
            <p className="text-xs text-hagav-gray uppercase tracking-wider">Cores da marca</p>
            <div className="flex flex-wrap gap-2">
              {(rascunho.cores || []).map((cor) => (
                <span key={cor.hex} className="inline-flex items-center gap-1.5 rounded-lg border border-hagav-border bg-hagav-card pl-1.5 pr-1 py-1">
                  <span className="w-5 h-5 rounded border border-white/15" style={{ backgroundColor: cor.hex }} aria-hidden="true" />
                  <span className="text-xs font-mono text-hagav-light">{cor.hex.toUpperCase()}</span>
                  {cor.nome && <span className="text-[10px] text-hagav-gray">{cor.nome}</span>}
                  <button type="button" onClick={() => removerCor(cor.hex)} className="p-1 rounded text-hagav-gray hover:text-red-300" aria-label={`Tirar a cor ${cor.hex}`}>
                    <X size={12} />
                  </button>
                </span>
              ))}
              {!(rascunho.cores || []).length && <span className="text-xs text-hagav-gray">Nenhuma cor ainda.</span>}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <input
                type="color"
                value={normalizarHex(novaCor) || '#f5a623'}
                onChange={(e) => setNovaCor(e.target.value)}
                className="h-10 w-12 cursor-pointer rounded-lg border border-hagav-border bg-transparent p-1"
                aria-label="Escolher cor"
              />
              <input
                className="hinput w-28 font-mono"
                value={novaCor}
                onChange={(e) => setNovaCor(e.target.value)}
                placeholder="#F5A623"
                aria-label="Código da cor"
              />
              <input
                className="hinput flex-1 min-w-[140px]"
                value={nomeCor}
                onChange={(e) => setNomeCor(e.target.value)}
                placeholder="Nome (opcional): principal, fundo..."
                aria-label="Nome da cor"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    adicionarCor();
                  }
                }}
              />
              <button type="button" className="btn-ghost btn-sm" onClick={adicionarCor} disabled={!normalizarHex(novaCor)}>
                <Plus size={12} /> Adicionar cor
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <div>
              <Rotulo htmlFor="idv-fontes">Fontes</Rotulo>
              <input id="idv-fontes" className="hinput w-full" value={rascunho.fontes || ''} onChange={muda('fontes')} placeholder="Ex.: Montserrat (títulos), Inter (legendas)" />
            </div>
            <div>
              <Rotulo htmlFor="idv-logo">Link do logo</Rotulo>
              <input id="idv-logo" className="hinput w-full" value={rascunho.logo_url || ''} onChange={muda('logo_url')} placeholder="Link do arquivo no Drive" />
            </div>
            <div className="md:col-span-2">
              <Rotulo htmlFor="idv-pasta">Pasta da marca</Rotulo>
              <input id="idv-pasta" className="hinput w-full" value={rascunho.pasta_marca || ''} onChange={muda('pasta_marca')} placeholder="Link da pasta com logo, fontes, vinhetas e trilhas" />
            </div>
            <div className="md:col-span-2">
              <Rotulo htmlFor="idv-estilo">Estilo de edição</Rotulo>
              <textarea id="idv-estilo" rows={3} className="hinput w-full resize-none" value={rascunho.estilo_edicao || ''} onChange={muda('estilo_edicao')} placeholder="Ex.: legendas amarelas em caixa alta, cortes secos, zoom nas frases de impacto, trilha animada baixa" />
            </div>
            <div>
              <Rotulo htmlFor="idv-tom">Tom de voz</Rotulo>
              <textarea id="idv-tom" rows={2} className="hinput w-full resize-none" value={rascunho.tom_de_voz || ''} onChange={muda('tom_de_voz')} placeholder="Ex.: próximo, direto, sem gírias" />
            </div>
            <div>
              <Rotulo htmlFor="idv-evitar">Evitar</Rotulo>
              <textarea id="idv-evitar" rows={2} className="hinput w-full resize-none" value={rascunho.evitar || ''} onChange={muda('evitar')} placeholder="Ex.: emojis, transições 3D, cor vermelha" />
            </div>
            <div className="md:col-span-2">
              <Rotulo htmlFor="idv-ref">Referências (um link por linha)</Rotulo>
              <textarea id="idv-ref" rows={3} className="hinput w-full resize-none" value={rascunho.referencias || ''} onChange={muda('referencias')} placeholder="Vídeos que o cliente gosta, perfis de referência..." />
            </div>
          </div>
          <BotoesSalvar salvando={salvando} onCancelar={() => setEditando(false)} onSalvar={salvar} />
        </div>
      ) : vazio ? (
        <div className="rounded-xl border border-dashed border-hagav-border p-5 text-center space-y-2">
          <p className="text-sm text-hagav-light">A identidade visual deste cliente ainda não foi preenchida.</p>
          <p className="text-xs text-hagav-gray">Anote as cores, as fontes e o estilo de edição para qualquer editor pegar o projeto sem perguntar.</p>
          <button type="button" className="btn-gold btn-sm" onClick={() => setEditando(true)}>
            <Palette size={12} /> Preencher agora
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {(idv.cores || []).length > 0 && (
            <div className="space-y-2">
              <p className="text-[10px] uppercase tracking-wider text-hagav-gray">Cores da marca</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {idv.cores.map((cor) => <AmostraCor key={cor.hex} cor={cor} />)}
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Campo rotulo="Fontes" valor={idv.fontes} />
            <Campo rotulo="Tom de voz" valor={idv.tom_de_voz} />
          </div>
          <Campo rotulo="Estilo de edição" valor={idv.estilo_edicao} />
          <Campo rotulo="Evitar" valor={idv.evitar} />
          {(idv.logo_url || idv.pasta_marca) && (
            <div className="flex flex-wrap gap-2">
              <LinkExterno href={normalizarLink(idv.logo_url)} icone={Palette}>Abrir logo</LinkExterno>
              <LinkExterno href={normalizarLink(idv.pasta_marca)} icone={FolderOpen}>Pasta da marca</LinkExterno>
            </div>
          )}
          {referencias.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[10px] uppercase tracking-wider text-hagav-gray">Referências</p>
              <ul className="space-y-1">
                {referencias.map((ref) => {
                  const link = normalizarLink(ref);
                  return (
                    <li key={ref} className="text-sm text-hagav-light break-all">
                      {link ? (
                        <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-hagav-gold hover:text-hagav-gold-light">
                          <Link2 size={12} className="shrink-0" /> {ref.replace(/^https?:\/\/(www\.)?/, '')}
                        </a>
                      ) : ref}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/* ----------------------------------------------------------- Notas fiscais */

const NOTA_VAZIA = { numero: '', emitida_em: '', valor: '', link: '', entrada_id: '', obs: '' };

function hojeIso() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function textoValor(valor) {
  const n = Number(String(valor ?? '').replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

export function NotasFiscais({ ficha, entradas = [], salvando, onSalvar }) {
  const notas = ficha?.notas_fiscais || [];
  const [form, setForm] = useState(null);

  const pagamentos = useMemo(() => pagamentosComNota(entradas, notas), [entradas, notas]);
  const semNota = pagamentos.filter((p) => !p.nota);
  const totalNotas = notas.reduce((soma, n) => soma + Number(n.valor || 0), 0);

  function abrirPara(pagamento) {
    if (!pagamento) {
      setForm({ ...NOTA_VAZIA, emitida_em: hojeIso() });
      return;
    }
    const e = pagamento.entrada;
    setForm({
      ...NOTA_VAZIA,
      emitida_em: hojeIso(),
      valor: String(pagamento.valor.toFixed(2)).replace('.', ','),
      entrada_id: e.id,
    });
  }

  async function salvarNota() {
    if (!form) return;
    const nota = {
      id: form.id || novoId(),
      numero: form.numero.trim(),
      emitida_em: form.emitida_em,
      valor: textoValor(form.valor),
      link: normalizarLink(form.link) || form.link.trim(),
      entrada_id: form.entrada_id,
      obs: form.obs.trim(),
    };
    const outras = notas.filter((n) => n.id !== nota.id);
    const ok = await onSalvar('notas_fiscais', [nota, ...outras]);
    if (ok) setForm(null);
  }

  async function remover(nota) {
    if (typeof window !== 'undefined' && !window.confirm(`Tirar a nota ${nota.numero || ''} da ficha? O PDF no Drive não é apagado.`)) return;
    await onSalvar('notas_fiscais', notas.filter((n) => n.id !== nota.id));
  }

  const entradaPorId = useMemo(() => new Map(entradas.map((e) => [e.id, e])), [entradas]);
  const podeSalvar = form && (form.numero.trim() || form.link.trim()) && textoValor(form.valor) > 0;

  return (
    <section className="space-y-4">
      <CabecalhoSecao
        icone={Receipt}
        titulo="Notas fiscais"
        descricao="Cada pagamento recebido deve ter a nota dele. Anote o número e cole o link do PDF."
        podeEditar={false}
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <div className="rounded-xl border border-hagav-border bg-hagav-surface p-3">
          <p className="text-[10px] uppercase tracking-wider text-hagav-gray">Notas emitidas</p>
          <p className="text-lg font-bold text-hagav-white">{notas.length}</p>
        </div>
        <div className="order-last sm:order-none col-span-2 sm:col-span-1 rounded-xl border border-hagav-border bg-hagav-surface p-3">
          <p className="text-[10px] uppercase tracking-wider text-hagav-gray">Valor em notas</p>
          <p className="text-lg font-bold text-hagav-gold">{fmtBRL(totalNotas)}</p>
        </div>
        <div className={classNames('rounded-xl border p-3', semNota.length ? 'border-amber-400/40 bg-amber-400/10' : 'border-hagav-border bg-hagav-surface')}>
          <p className="text-[10px] uppercase tracking-wider text-hagav-gray">Pagos sem nota</p>
          <p className={classNames('text-lg font-bold', semNota.length ? 'text-amber-200' : 'text-emerald-300')}>{semNota.length}</p>
        </div>
      </div>

      {form ? (
        <div className="rounded-xl border border-hagav-gold/40 bg-hagav-gold/5 p-3 space-y-2">
          <p className="text-sm font-semibold text-hagav-white">{form.id ? 'Editar nota' : 'Registrar nota fiscal'}</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <div>
              <Rotulo htmlFor="nf-numero">Número da nota</Rotulo>
              <input id="nf-numero" className="hinput w-full" value={form.numero} onChange={(e) => setForm({ ...form, numero: e.target.value })} placeholder="Ex.: 128" autoFocus />
            </div>
            <div>
              <Rotulo htmlFor="nf-data">Emitida em</Rotulo>
              <input id="nf-data" type="date" className="hinput w-full" value={form.emitida_em} onChange={(e) => setForm({ ...form, emitida_em: e.target.value })} />
            </div>
            <div>
              <Rotulo htmlFor="nf-valor">Valor (R$)</Rotulo>
              <input id="nf-valor" inputMode="decimal" className="hinput w-full" value={form.valor} onChange={(e) => setForm({ ...form, valor: e.target.value })} placeholder="1.500,00" />
            </div>
            <div className="md:col-span-2">
              <Rotulo htmlFor="nf-link">Link do PDF</Rotulo>
              <input id="nf-link" className="hinput w-full" value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} placeholder="Link da nota no Drive ou no portal da prefeitura" />
            </div>
            <div>
              <Rotulo htmlFor="nf-pagamento">Pagamento</Rotulo>
              <select id="nf-pagamento" className="hselect w-full" value={form.entrada_id} onChange={(e) => setForm({ ...form, entrada_id: e.target.value })}>
                <option value="">Sem ligar a um pagamento</option>
                {pagamentos.map((p) => (
                  <option key={p.entrada.id} value={p.entrada.id} disabled={Boolean(p.nota && p.nota.id !== form.id)}>
                    {fmtDate(p.entrada.pago_em || p.entrada.vencimento)} · {fmtBRL(p.valor)}{p.nota && p.nota.id !== form.id ? ' (já tem nota)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-3">
              <Rotulo htmlFor="nf-obs">Observação</Rotulo>
              <input id="nf-obs" className="hinput w-full" value={form.obs} onChange={(e) => setForm({ ...form, obs: e.target.value })} placeholder="Opcional" />
            </div>
          </div>
          {!podeSalvar && <p className="text-[11px] text-hagav-gray">Preencha o número (ou o link) e o valor para salvar.</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-ghost btn-sm" onClick={() => setForm(null)} disabled={salvando}>
              <X size={12} /> Cancelar
            </button>
            <button type="button" className="btn-gold btn-sm" onClick={salvarNota} disabled={salvando || !podeSalvar}>
              {salvando ? <RefreshCw size={12} className="animate-spin" /> : <Check size={12} />} Salvar nota
            </button>
          </div>
        </div>
      ) : (
        <div className="flex justify-end">
          <button type="button" className="btn-gold btn-sm" onClick={() => abrirPara(semNota[0] || null)}>
            <Plus size={12} /> Registrar nota
          </button>
        </div>
      )}

      <div className="space-y-2">
        <p className="text-[10px] uppercase tracking-wider text-hagav-gray">Pagamentos recebidos</p>
        {pagamentos.length === 0 ? (
          <p className="text-xs text-hagav-gray">Nenhum pagamento deste cliente marcado como recebido no Financeiro.</p>
        ) : (
          <ul className="divide-y divide-hagav-border rounded-xl border border-hagav-border bg-hagav-surface">
            {pagamentos.map((p) => (
              <li key={p.entrada.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm text-hagav-white">{fmtBRL(p.valor)} <span className="text-xs text-hagav-gray">· {fmtDate(p.entrada.pago_em || p.entrada.vencimento)}</span></p>
                  <p className="text-[11px] text-hagav-gray truncate">{p.entrada.descricao}</p>
                </div>
                {p.nota ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
                    <Check size={11} /> Nota {p.nota.numero || 'registrada'}
                  </span>
                ) : (
                  <button type="button" className="btn-ghost btn-sm text-amber-200" onClick={() => abrirPara(p)} disabled={Boolean(form)}>
                    <Receipt size={12} /> Registrar nota
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {notas.length > 0 && (
        <div className="space-y-2">
          <p className="text-[10px] uppercase tracking-wider text-hagav-gray">Notas da ficha</p>
          <ul className="divide-y divide-hagav-border rounded-xl border border-hagav-border bg-hagav-surface">
            {notas.map((nota) => {
              const ligada = nota.entrada_id ? entradaPorId.get(nota.entrada_id) : null;
              return (
                <li key={nota.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm text-hagav-white">
                      Nota {nota.numero || 'sem número'} · <span className="text-hagav-gold">{fmtBRL(nota.valor)}</span>
                    </p>
                    <p className="text-[11px] text-hagav-gray">
                      {nota.emitida_em ? `Emitida em ${fmtDate(nota.emitida_em)}` : 'Sem data'}
                      {ligada ? ` · pagamento de ${fmtDate(ligada.pago_em || ligada.vencimento)}` : ''}
                      {nota.obs ? ` · ${nota.obs}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {nota.link && (
                      <a href={normalizarLink(nota.link) || nota.link} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">
                        <FileText size={12} /> PDF
                      </a>
                    )}
                    <button type="button" className="btn-ghost btn-sm" onClick={() => setForm({ ...NOTA_VAZIA, ...nota, valor: String(nota.valor.toFixed(2)).replace('.', ',') })} disabled={Boolean(form)} aria-label={`Editar nota ${nota.numero}`}>
                      <Pencil size={12} />
                    </button>
                    <button type="button" className="btn-danger btn-sm" onClick={() => remover(nota)} disabled={salvando} aria-label={`Tirar nota ${nota.numero}`}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- Arquivos */

export function ArquivosCliente({ ficha, automaticos = [], salvando, onSalvar }) {
  const arquivos = ficha?.arquivos || [];
  const [form, setForm] = useState(null);

  async function salvarArquivo() {
    if (!form) return;
    const url = normalizarLink(form.url);
    if (!url) return;
    const tipo = TIPOS_ARQUIVO.find((t) => t.id === form.tipo) || TIPOS_ARQUIVO[0];
    const item = { id: form.id || novoId(), nome: form.nome.trim() || tipo.label, url, tipo: tipo.id };
    const outros = arquivos.filter((a) => a.id !== item.id);
    const ok = await onSalvar('arquivos', [...outros, item]);
    if (ok) setForm(null);
  }

  async function remover(item) {
    if (typeof window !== 'undefined' && !window.confirm(`Tirar "${item.nome}" da ficha? O arquivo no Drive não é apagado.`)) return;
    await onSalvar('arquivos', arquivos.filter((a) => a.id !== item.id));
  }

  const rotuloTipo = (id) => TIPOS_ARQUIVO.find((t) => t.id === id)?.label || 'Outro';
  const urlValida = form ? Boolean(normalizarLink(form.url)) : false;

  return (
    <section className="space-y-4">
      <CabecalhoSecao
        icone={FolderOpen}
        titulo="Arquivos"
        descricao="Os links que a equipe mais abre deste cliente: pastas do Drive, briefing, brutos e entregas."
        podeEditar={false}
      />

      {form ? (
        <div className="rounded-xl border border-hagav-gold/40 bg-hagav-gold/5 p-3 space-y-2">
          <div className="grid grid-cols-1 md:grid-cols-[180px_1fr] gap-2">
            <div>
              <Rotulo htmlFor="arq-tipo">Tipo</Rotulo>
              <select id="arq-tipo" className="hselect w-full" value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })}>
                {TIPOS_ARQUIVO.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>
            <div>
              <Rotulo htmlFor="arq-nome">Nome</Rotulo>
              <input id="arq-nome" className="hinput w-full" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="Ex.: Brutos de dezembro" />
            </div>
            <div className="md:col-span-2">
              <Rotulo htmlFor="arq-url">Link</Rotulo>
              <input id="arq-url" className="hinput w-full" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://drive.google.com/..." autoFocus />
            </div>
          </div>
          {form.url && !urlValida && <p className="text-[11px] text-amber-200">Isso não parece um link. Cole o endereço completo.</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-ghost btn-sm" onClick={() => setForm(null)} disabled={salvando}>
              <X size={12} /> Cancelar
            </button>
            <button type="button" className="btn-gold btn-sm" onClick={salvarArquivo} disabled={salvando || !urlValida}>
              {salvando ? <RefreshCw size={12} className="animate-spin" /> : <Check size={12} />} Salvar link
            </button>
          </div>
        </div>
      ) : (
        <div className="flex justify-end">
          <button type="button" className="btn-gold btn-sm" onClick={() => setForm({ id: '', nome: '', url: '', tipo: 'pasta' })}>
            <Plus size={12} /> Adicionar link
          </button>
        </div>
      )}

      {arquivos.length === 0 && automaticos.length === 0 ? (
        <div className="rounded-xl border border-dashed border-hagav-border p-5 text-center">
          <p className="text-sm text-hagav-light">Nenhum link guardado ainda.</p>
          <p className="text-xs text-hagav-gray mt-1">Comece pela pasta do cliente no Drive.</p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {arquivos.map((item) => (
            <li key={item.id} className="flex items-center gap-2 rounded-xl border border-hagav-border bg-hagav-surface px-3 py-2.5">
              <FolderOpen size={16} className="text-hagav-gold shrink-0" aria-hidden="true" />
              <a href={item.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 group">
                <p className="text-sm text-hagav-white truncate group-hover:text-hagav-gold">{item.nome}</p>
                <p className="text-[11px] text-hagav-gray truncate">{rotuloTipo(item.tipo)}</p>
              </a>
              <button type="button" className="btn-ghost btn-sm" onClick={() => setForm({ ...item })} disabled={Boolean(form)} aria-label={`Editar ${item.nome}`}>
                <Pencil size={12} />
              </button>
              <button type="button" className="btn-danger btn-sm" onClick={() => remover(item)} disabled={salvando} aria-label={`Tirar ${item.nome}`}>
                <Trash2 size={12} />
              </button>
            </li>
          ))}
          {automaticos.map((item) => (
            <li key={item.id} className="flex items-center gap-2 rounded-xl border border-hagav-border/70 bg-hagav-surface/60 px-3 py-2.5">
              <Link2 size={16} className="text-hagav-gray shrink-0" aria-hidden="true" />
              <a href={item.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 group">
                <p className="text-sm text-hagav-light truncate group-hover:text-hagav-gold">{item.nome}</p>
                <p className="text-[11px] text-hagav-gray truncate">{item.origem}</p>
              </a>
              <ExternalLink size={12} className="text-hagav-gray shrink-0" aria-hidden="true" />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
