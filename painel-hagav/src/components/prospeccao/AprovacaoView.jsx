'use client';

import { useMemo, useState } from 'react';
import { Check, Copy, Eye, Instagram, Mail, MessageCircle, Send, ThumbsDown, ThumbsUp } from 'lucide-react';
import EmptyState from '@/components/ui/EmptyState';
import { ChanceBadge, QuadranteTag } from '@/components/prospeccao/ChanceBadge';
import { calcularChance } from '@/lib/prospeccao-chance';
import {
  MOTIVOS_REPROVACAO,
  approveDrafts,
  markDraftSentManually,
  reagendarRascunhos,
  rejectProspect,
  setWhatsappOptIn,
  sendInstagramDraft,
  sendWhatsAppDraft,
} from '@/lib/prospeccao-repository';
import { classNames } from '@/lib/utils';

// Altura da caixa de texto acompanha o tamanho da mensagem (sem barra de rolagem interna).
function linhas(texto, min = 5) {
  const t = String(texto || '');
  return Math.min(18, Math.max(min, t.split('\n').reduce((acc, l) => acc + Math.max(1, Math.ceil(l.length / 95)), 0) + 1));
}

function rotuloEtapa(mensagem, agenda) {
  const etapa = Number(mensagem.etapa || 1);
  if (etapa === 1) return '1ª mensagem';
  const primeira = agenda[0] ? new Date(agenda[0].agendado_para).getTime() : null;
  const desta = agenda.find((a) => a.id === mensagem.id);
  const dias = primeira && desta ? Math.round((new Date(desta.agendado_para).getTime() - primeira) / 86400000) : null;
  return dias ? `Follow-up ${etapa - 1} · ${dias} dias depois, se não responder` : `Follow-up ${etapa - 1}`;
}

// Mensagens em rascunho de um prospect: editar, aprovar (email), marcar DM enviada ou reprovar.
// Fica dentro do pop-up do prospect.
export function PainelAprovacao({ prospect, mensagens, canManage, onDone }) {
  const [edicoes, setEdicoes] = useState({});
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState('');
  const [reprovando, setReprovando] = useState(false);
  const [copiado, setCopiado] = useState('');
  const [whatsappOptIn, setWhatsappOptInState] = useState(Boolean(prospect.sinais?.whatsapp?.opt_in));
  const [optInBusy, setOptInBusy] = useState(false);

  const emails = mensagens.filter((m) => m.canal === 'email');
  const whatsapps = mensagens.filter((m) => m.canal === 'whatsapp');
  const manuais = mensagens.filter((m) => m.canal !== 'email' && m.canal !== 'whatsapp');
  const instagramConversacaoOficial = Boolean(
    prospect.sinais?.meta_instagram_user_id
      && prospect.respondeu_em,
  );
  const agenda = reagendarRascunhos(emails);

  const texto = (m, campo) => (edicoes[m.id]?.[campo] ?? m[campo] ?? '');
  const editar = (m, campo, valor) => setEdicoes((e) => ({ ...e, [m.id]: { ...e[m.id], [campo]: valor } }));

  async function executar(acao, mensagemOk) {
    setBusy(true);
    setErro('');
    try {
      await acao();
      onDone(prospect.id, mensagemOk);
    } catch (err) {
      setErro(err?.message || 'Não foi possível salvar.');
      setBusy(false);
    }
  }

  const aprovar = () => executar(
    () => approveDrafts(prospect, emails, edicoes),
    `Sequência de ${prospect.nome} aprovada: a 1ª mensagem sai na próxima rodada de envio (dias úteis, 8h às 18h).`,
  );
  const marcarEnviada = (m) => executar(
    () => markDraftSentManually(prospect, m, edicoes[m.id]),
    `DM para ${prospect.nome} marcada como enviada. Se a pessoa responder, use "Registrar resposta".`,
  );
  const enviarWhatsApp = (m) => {
    if (!window.confirm(`Enviar esta mensagem pelo WhatsApp para ${prospect.nome}?`)) return;
    return executar(
      () => sendWhatsAppDraft(prospect, m, edicoes[m.id]),
      `Mensagem para ${prospect.nome} enviada pelo WhatsApp.`,
    );
  };
  const enviarInstagram = (m) => {
    if (!window.confirm(`Enviar esta mensagem pelo Instagram para ${prospect.nome}?`)) return;
    return executar(
      () => sendInstagramDraft(prospect, m, edicoes[m.id]),
      `Mensagem para ${prospect.nome} enviada pelo Instagram.`,
    );
  };

  async function alternarOptIn(event) {
    const enabled = event.target.checked;
    setOptInBusy(true);
    setErro('');
    try {
      await setWhatsappOptIn(prospect, enabled);
      setWhatsappOptInState(enabled);
    } catch (err) {
      setErro(err?.message || 'Não foi possível salvar o opt-in do WhatsApp.');
    } finally {
      setOptInBusy(false);
    }
  }
  const reprovar = (motivo) => executar(
    () => rejectProspect(prospect, motivo),
    `${prospect.nome} reprovado (${motivo}). A busca dos próximos dias evita perfis parecidos.`,
  );

  async function copiar(m) {
    try {
      await navigator.clipboard.writeText(texto(m, 'corpo'));
      setCopiado(m.id);
      setTimeout(() => setCopiado(''), 2000);
    } catch {
      setErro('Não consegui copiar. Selecione o texto e copie manualmente.');
    }
  }

  return (
    <div className="rounded-xl border border-hagav-gold/30 bg-hagav-gold/5 p-3 space-y-3">
      <p className="text-[11px] uppercase tracking-wider text-hagav-gold">Mensagens para aprovar</p>
      {emails.length > 0 && (
        <div className="space-y-3">
          <p className="text-[11px] uppercase tracking-wider text-hagav-gray">Sequência por email ({emails.length} {emails.length === 1 ? 'mensagem' : 'mensagens'})</p>
          {[...emails].sort((a, b) => a.etapa - b.etapa).map((m) => (
            <div key={m.id} className="rounded-xl border border-hagav-border bg-hagav-surface p-3 space-y-2">
              <p className="text-[11px] text-hagav-gray">{rotuloEtapa(m, agenda)}</p>
              <input
                className="hinput w-full text-sm"
                value={texto(m, 'assunto')}
                onChange={(e) => editar(m, 'assunto', e.target.value)}
                placeholder="Assunto"
                disabled={!canManage || busy}
                aria-label="Assunto do email"
              />
              <textarea
                className="hinput w-full text-sm leading-relaxed"
                rows={linhas(texto(m, 'corpo'))}
                value={texto(m, 'corpo')}
                onChange={(e) => editar(m, 'corpo', e.target.value)}
                disabled={!canManage || busy}
                aria-label="Texto do email"
              />
            </div>
          ))}
        </div>
      )}

      {whatsapps.length > 0 && (
        <div className="space-y-3">
          <p className="text-[11px] uppercase tracking-wider text-hagav-gray">WhatsApp ({whatsapps.length} {whatsapps.length === 1 ? 'mensagem' : 'mensagens'})</p>
          {[...whatsapps].sort((a, b) => Number(a.etapa || 1) - Number(b.etapa || 1)).map((m) => (
            <div key={m.id} className="rounded-xl border border-hagav-border bg-hagav-surface p-3 space-y-2">
              <p className="text-[11px] text-hagav-gray">Mensagem pronta para envio após sua aprovação</p>
              <textarea
                className="hinput w-full text-sm leading-relaxed"
                rows={linhas(texto(m, 'corpo'), 4)}
                value={texto(m, 'corpo')}
                onChange={(e) => editar(m, 'corpo', e.target.value)}
                disabled={!canManage || busy}
                aria-label="Texto da mensagem de WhatsApp"
              />
              <label className="flex items-start gap-2 text-xs text-hagav-light">
                <input
                  type="checkbox"
                  checked={whatsappOptIn}
                  onChange={alternarOptIn}
                  disabled={!canManage || busy || optInBusy}
                  className="mt-0.5 accent-hagav-gold"
                />
                <span>
                  Contato autorizou receber mensagens no WhatsApp.
                  <span className="block text-[11px] text-hagav-gray">Necessário para iniciar uma conversa fora da janela de atendimento.</span>
                </span>
              </label>
              {canManage && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-ghost btn-sm" onClick={() => copiar(m)} disabled={busy}>
                    {copiado === m.id ? <Check size={13} /> : <Copy size={13} />} {copiado === m.id ? 'Copiado' : 'Copiar texto'}
                  </button>
                  <button type="button" className="btn-gold btn-sm" onClick={() => enviarWhatsApp(m)} disabled={busy || !prospect.whatsapp || (!whatsappOptIn && !prospect.respondeu_em)}>
                    <MessageCircle size={13} /> {busy ? 'Enviando...' : 'Enviar pelo WhatsApp'}
                  </button>
                </div>
              )}
              {!prospect.whatsapp && <p className="text-xs text-amber-200">Cadastre um WhatsApp válido neste prospect para habilitar o envio.</p>}
              {prospect.whatsapp && !whatsappOptIn && !prospect.respondeu_em && (
                <p className="text-xs text-amber-200">Marque o opt-in ou aguarde a pessoa iniciar a conversa para habilitar o envio.</p>
              )}
            </div>
          ))}
        </div>
      )}

      {manuais.map((m) => (
        <div key={m.id} className="rounded-xl border border-hagav-border bg-hagav-surface p-3 space-y-2">
          <p className="text-[11px] text-hagav-gray">
            {m.canal === 'instagram' ? (instagramConversacaoOficial ? 'DM no Instagram: envio oficial disponível dentro da janela de atendimento' : 'DM no Instagram: aguarde a pessoa iniciar a conversa para habilitar o envio oficial') : `Mensagem por ${m.canal}: envio manual`}
          </p>
          <textarea
            className="hinput w-full text-sm leading-relaxed"
            rows={linhas(texto(m, 'corpo'), 4)}
            value={texto(m, 'corpo')}
            onChange={(e) => editar(m, 'corpo', e.target.value)}
            disabled={!canManage || busy}
            aria-label="Texto da mensagem"
          />
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-ghost btn-sm" onClick={() => copiar(m)} disabled={busy}>
                {copiado === m.id ? <Check size={13} /> : <Copy size={13} />} {copiado === m.id ? 'Copiado' : 'Copiar texto'}
              </button>
              {m.canal === 'instagram' && prospect.instagram && (
                <a className="btn-ghost btn-sm" href={`https://ig.me/m/${prospect.instagram}`} target="_blank" rel="noreferrer">
                  <Instagram size={13} /> Abrir conversa
                </a>
              )}
              {m.canal === 'instagram' && (
                <button type="button" className="btn-gold btn-sm" onClick={() => enviarInstagram(m)} disabled={busy || !instagramConversacaoOficial}>
                  <Instagram size={13} /> {busy ? 'Enviando...' : 'Enviar pelo Instagram'}
                </button>
              )}
              <button type="button" className="btn-gold btn-sm" onClick={() => marcarEnviada(m)} disabled={busy}>
                <Send size={13} /> Já enviei
              </button>
            </div>
          )}
          {m.canal === 'instagram' && !instagramConversacaoOficial && (
            <p className="text-xs text-amber-200">O envio oficial só fica disponível depois que a pessoa iniciar a conversa e o webhook da Meta registrar o chat.</p>
          )}
        </div>
      ))}

      {erro && <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{erro}</p>}

      {canManage && (
        <div className="border-t border-hagav-border pt-3">
          {reprovando ? (
            <div className="space-y-2">
              <p className="text-xs text-hagav-light">Por que reprovar? (ajuda a busca a acertar mais)</p>
              <div className="flex flex-wrap gap-2">
                {MOTIVOS_REPROVACAO.map((motivo) => (
                  <button key={motivo} type="button" className="btn-ghost btn-sm" onClick={() => reprovar(motivo)} disabled={busy}>{motivo}</button>
                ))}
                <button type="button" className="btn-ghost btn-sm text-hagav-gray" onClick={() => setReprovando(false)} disabled={busy}>Voltar</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {emails.length > 0 && (
                <button type="button" className="btn-gold btn-sm" onClick={aprovar} disabled={busy || !prospect.email}>
                  <ThumbsUp size={13} /> {busy ? 'Salvando...' : 'Aprovar e agendar'}
                </button>
              )}
              <button type="button" className="btn-ghost btn-sm" onClick={() => setReprovando(true)} disabled={busy}>
                <ThumbsDown size={13} /> Reprovar
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function iniciais(nome) {
  const partes = String(nome || '?').trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] || '?') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
}

function CartaoPessoa({ item, onAbrir }) {
  const { prospect, mensagens, info } = item;
  const emails = mensagens.filter((m) => m.canal === 'email').length;
  const whatsapps = mensagens.filter((m) => m.canal === 'whatsapp').length;
  const dms = mensagens.filter((m) => m.canal !== 'email' && m.canal !== 'whatsapp').length;
  return (
    <button
      type="button"
      onClick={() => onAbrir(prospect)}
      className="hcard p-4 text-left w-full h-full flex flex-col gap-3 transition-colors hover:border-hagav-gold/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-hagav-gold"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-hagav-border bg-hagav-surface text-sm font-semibold text-hagav-light" aria-hidden="true">
          {iniciais(prospect.nome)}
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-hagav-white truncate">{prospect.nome}</span>
          <span className="block text-xs text-hagav-gray truncate">
            {[prospect.perfil, prospect.nicho].filter(Boolean).join(' · ') || '—'}
          </span>
          {prospect.seguidores ? (
            <span className="block text-[11px] text-hagav-gray">{Number(prospect.seguidores).toLocaleString('pt-BR')} seguidores</span>
          ) : null}
        </span>
      </div>
      <span className="flex flex-wrap items-center gap-1.5">
        <ChanceBadge info={info} />
        <QuadranteTag info={info} />
        {emails > 0 && (
          <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border border-hagav-border text-hagav-light">
            <Mail size={11} aria-hidden="true" /> {emails} {emails === 1 ? 'email' : 'emails'}
          </span>
        )}
        {dms > 0 && (
          <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border border-hagav-border text-hagav-light">
            <Instagram size={11} aria-hidden="true" /> DM
          </span>
        )}
        {whatsapps > 0 && (
          <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border border-hagav-border text-hagav-light">
            <MessageCircle size={11} aria-hidden="true" /> WhatsApp
          </span>
        )}
      </span>
      {prospect.resumo && <span className="block text-xs text-hagav-light leading-relaxed line-clamp-3">{prospect.resumo}</span>}
      <span className="mt-auto inline-flex items-center gap-1 text-xs font-medium text-hagav-gold">
        <Eye size={13} aria-hidden="true" /> Abrir tudo
      </span>
    </button>
  );
}

export default function AprovacaoView({ drafts, onAbrir }) {
  const ordenados = useMemo(
    () => drafts
      .map((d) => ({ ...d, info: calcularChance(d.prospect) }))
      .sort((a, b) => b.info.chance - a.info.chance),
    [drafts],
  );

  if (!ordenados.length) {
    return (
      <EmptyState
        icon={ThumbsUp}
        title="Nada para aprovar"
        description="Quando a busca encontrar novos prospects, as mensagens aparecem aqui para você aprovar ou reprovar antes de sair qualquer envio."
      />
    );
  }

  return (
    <div className="space-y-3">
      <p className={classNames('text-xs text-hagav-gray')}>
        Ordenados pela chance de fechar. Clique numa pessoa para ver perfil, mensagens e aprovar ou reprovar. Nada é enviado sem aprovação.
      </p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {ordenados.map((item) => (
          <CartaoPessoa key={item.prospect.id} item={item} onAbrir={onAbrir} />
        ))}
      </div>
    </div>
  );
}
