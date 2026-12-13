'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, RefreshCw, Send, UserRound } from 'lucide-react';
import {
  enviarRecadoRobo,
  fetchConversaRobo,
  fetchProspecaoConfig,
  saveProspecaoConfig,
} from '@/lib/prospeccao-repository';
import { classNames, fmtDateTime } from '@/lib/utils';

const SUGESTOES = [
  'Foca em agências e gestores de tráfego',
  'Quem tem mais chance de fechar hoje?',
  'Procura quem está pedindo editor no Threads e no Workana',
  'Evita perfis com menos de 5 mil seguidores',
];

const CADENCIAS = [
  { value: 30, label: '30 min' },
  { value: 120, label: '2 horas' },
  { value: 180, label: '3 horas' },
];

function ehEquipe(msg) {
  return msg?.tipo === 'chat_prospeccao' && msg?.metricas?.autor === 'equipe';
}

function Bolha({ msg }) {
  const equipe = ehEquipe(msg);
  const rodada = msg.tipo === 'prospeccao';
  return (
    <li className={classNames('flex gap-2', equipe ? 'justify-end' : 'justify-start')}>
      {!equipe && (
        <span className="mt-0.5 w-7 h-7 shrink-0 rounded-full bg-hagav-gold/15 text-hagav-gold flex items-center justify-center" aria-hidden="true">
          <Bot size={14} />
        </span>
      )}
      <div className={classNames(
        'max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap leading-relaxed',
        equipe ? 'bg-hagav-gold/15 text-hagav-white rounded-br-md' : 'bg-hagav-surface border border-hagav-border text-hagav-light rounded-bl-md',
      )}>
        {rodada && <p className="text-[10px] uppercase tracking-wider text-hagav-gold mb-1">Rodada de busca</p>}
        {msg.resumo}
        {msg.erro && <p className="mt-1 text-xs text-red-300">{msg.erro}</p>}
        <p className="mt-1 text-[10px] text-hagav-gray">
          {equipe ? (msg.metricas?.email || 'Equipe') : 'Robô'} · {fmtDateTime(msg.iniciado_em)}
        </p>
      </div>
      {equipe && (
        <span className="mt-0.5 w-7 h-7 shrink-0 rounded-full bg-hagav-muted/40 text-hagav-light flex items-center justify-center" aria-hidden="true">
          <UserRound size={14} />
        </span>
      )}
    </li>
  );
}

/** Conversa com o robo de prospeccao. compacto=true mostra so a ultima mensagem do robo (faixa na lista). */
export default function ChatRobo({ compacto = false, onAbrir }) {
  const [mensagens, setMensagens] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [cadenciaMinutos, setCadenciaMinutos] = useState(180);
  const [salvandoCadencia, setSalvandoCadencia] = useState(false);
  const fimRef = useRef(null);

  const carregar = useCallback(async () => {
    try {
      setMensagens(await fetchConversaRobo());
    } catch {
      // sem conversa ainda
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregar();
    const timer = setInterval(carregar, 60000);
    return () => clearInterval(timer);
  }, [carregar]);

  useEffect(() => {
    if (compacto) return undefined;
    fetchProspecaoConfig()
      .then((data) => setCadenciaMinutos(Number(data.cadencia_minutos) || 180))
      .catch(() => null);
    return undefined;
  }, [compacto]);

  useEffect(() => {
    if (!compacto) fimRef.current?.scrollIntoView({ block: 'end' });
  }, [mensagens, compacto]);

  async function enviar(conteudo) {
    const recado = String(conteudo ?? texto).trim();
    if (!recado || enviando) return;
    setEnviando(true);
    setAviso('');
    try {
      const data = await enviarRecadoRobo(recado);
      setTexto('');
      setMensagens((atual) => [...atual, ...(data.mensagens || [])]);
      if (!data.resposta_agora) setAviso('Mensagem registrada. O executor de buscas ainda não está conectado a este chat.');
    } catch (err) {
      setAviso(err.message);
    } finally {
      setEnviando(false);
    }
  }

  async function alterarCadencia(value, executarAgora = false) {
    setSalvandoCadencia(true);
    setAviso('');
    try {
      const data = await saveProspecaoConfig({ cadenciaMinutos: value, executarAgora });
      setCadenciaMinutos(Number(data.cadencia_minutos) || value);
      setAviso(executarAgora
        ? (data.disparada_agora
          ? 'Pesquisa iniciada agora. O resultado aparecerá no chat assim que a rodada terminar.'
          : 'Pedido de pesquisa registrado.')
        : `Cadência salva: ${CADENCIAS.find((item) => item.value === value)?.label || `${value} min`}.`);
    } catch (err) {
      setAviso(err.message);
    } finally {
      setSalvandoCadencia(false);
    }
  }

  const ultimaDoRobo = [...mensagens].reverse().find((m) => !ehEquipe(m));

  if (compacto) {
    if (carregando) return null;
    return (
      <button type="button" onClick={onAbrir} className="w-full hcard p-3 flex items-start gap-3 text-left hover:border-hagav-gold/40">
        <span className="w-8 h-8 shrink-0 rounded-full bg-hagav-gold/15 text-hagav-gold flex items-center justify-center" aria-hidden="true"><Bot size={15} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] text-hagav-gray">
            Robô de prospecção{ultimaDoRobo ? ` · ${fmtDateTime(ultimaDoRobo.iniciado_em)}` : ''} · respostas imediatas
          </span>
          <span className="block text-sm text-hagav-light line-clamp-2">
            {ultimaDoRobo?.resumo || 'Ainda não rodou. Abra o chat para dizer onde ele deve procurar.'}
          </span>
        </span>
        <span className="self-center text-xs text-hagav-gold whitespace-nowrap">Abrir chat</span>
      </button>
    );
  }

  return (
    <div className="hcard p-0 overflow-hidden flex flex-col h-[min(70vh,680px)]">
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-hagav-border">
        <div>
          <p className="text-sm font-semibold text-hagav-white flex items-center gap-2"><Bot size={15} className="text-hagav-gold" /> Robô de prospecção</p>
          <p className="text-[11px] text-hagav-gray">Responde agora com o estado conhecido. A busca externa informa as fontes acessíveis e bloqueadas quando o executor estiver conectado.</p>
        </div>
        <button type="button" onClick={carregar} className="btn-ghost btn-sm" aria-label="Atualizar conversa" title="Atualizar">
          <RefreshCw size={13} />
        </button>
      </div>

      <div className="px-4 py-3 border-b border-hagav-border bg-hagav-surface/40">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-hagav-light">Frequência do executor</p>
            <p className="text-[11px] text-hagav-gray">O executor verifica a agenda a cada 30 minutos e respeita esta escolha.</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {CADENCIAS.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => alterarCadencia(item.value)}
                disabled={salvandoCadencia}
                className={classNames(
                  'text-[11px] px-2.5 py-1 rounded-lg border transition-colors',
                  cadenciaMinutos === item.value
                    ? 'border-hagav-gold/50 bg-hagav-gold/15 text-hagav-gold'
                    : 'border-hagav-border text-hagav-light hover:border-hagav-gold/40',
                )}
              >
                {item.label}
              </button>
            ))}
            <button type="button" onClick={() => alterarCadencia(cadenciaMinutos, true)} disabled={salvandoCadencia} className="btn-gold btn-sm">
              {salvandoCadencia ? <RefreshCw size={12} className="animate-spin" /> : null} Solicitar pesquisa agora
            </button>
          </div>
        </div>
      </div>

      <ul className="flex-1 overflow-y-auto px-4 py-4 space-y-3" aria-live="polite">
        {carregando ? (
          <li className="text-xs text-hagav-gray">Carregando...</li>
        ) : mensagens.length === 0 ? (
          <li className="text-sm text-hagav-light">
            Ainda não tem conversa. Peça uma análise, diga onde procurar ou defina o perfil de cliente que deve ser priorizado.
          </li>
        ) : mensagens.map((m) => <Bolha key={m.id} msg={m} />)}
        <li ref={fimRef} aria-hidden="true" />
      </ul>

      <div className="border-t border-hagav-border p-3 space-y-2">
        {mensagens.length < 3 && (
          <div className="flex flex-wrap gap-1.5">
            {SUGESTOES.map((s) => (
              <button key={s} type="button" onClick={() => enviar(s)} disabled={enviando} className="text-[11px] px-2.5 py-1 rounded-full border border-hagav-border text-hagav-light hover:border-hagav-gold/40 hover:text-hagav-white">
                {s}
              </button>
            ))}
          </div>
        )}
        {aviso && <p role="status" className="text-xs text-hagav-gold">{aviso}</p>}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => { e.preventDefault(); enviar(); }}
        >
          <label htmlFor="chat-robo-texto" className="sr-only">Mensagem para o robô</label>
          <textarea
            id="chat-robo-texto"
            rows={1}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(); } }}
            placeholder="Ex.: foca em quem anuncia curso no Instagram"
            className="hinput flex-1 resize-none h-10 min-h-[40px] max-h-32 py-2"
            maxLength={2000}
          />
          <button type="submit" disabled={enviando || !texto.trim()} className="btn-gold h-10 px-3 shrink-0" aria-label="Enviar">
            {enviando ? <RefreshCw size={14} className="animate-spin" /> : <Send size={14} />}
          </button>
        </form>
      </div>
    </div>
  );
}
