'use client';

import { AlertTriangle, CheckCircle2, MinusCircle, XOctagon } from 'lucide-react';
import { STATUS_SAUDE, formatarBRL, formatarCompacto } from '@/lib/contabilidade';

// Limite anual do MEI: quanto ja entrou, projecao ate dezembro e as linhas do limite e da tolerancia.
const COR_ENTRADAS = '#3987e5';
const ICONES = { bom: CheckCircle2, atencao: AlertTriangle, critico: XOctagon, sem_dados: MinusCircle };
const LISTRAS = `repeating-linear-gradient(135deg, ${COR_ENTRADAS}66 0 4px, ${COR_ENTRADAS}22 4px 8px)`;

export default function LimiteMei({ mei }) {
  const status = STATUS_SAUDE[mei.status];
  const Icone = ICONES[mei.status];
  const escala = Math.max(mei.tolerancia * 1.08, mei.projecao * 1.04, 1);
  const pct = (v) => `${Math.min(100, (v / escala) * 100)}%`;
  const maiorMes = Math.max(1, ...mei.meses.map((m) => m.valor + m.estimado));
  return (
    <div className="hcard">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-hagav-white">Limite do MEI em {mei.ano}</p>
          <p className="text-xs text-hagav-gray mt-0.5">Tudo o que entrou na empresa no ano, pelo dia em que o dinheiro caiu.</p>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border border-hagav-border text-hagav-light">
          <Icone size={12} style={{ color: status.color }} aria-hidden="true" />
          {status.label}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <p className="text-2xl font-bold text-hagav-white">
          {formatarCompacto(mei.registrado)}
          <span className="text-sm font-normal text-hagav-gray"> de {formatarCompacto(mei.limite)} registrados</span>
        </p>
        <p className="text-xs text-hagav-light">Projeção até dezembro: <span className="text-hagav-white font-semibold">{formatarCompacto(mei.projecao)}</span></p>
      </div>

      <div className="relative mt-4 pb-11">
        <div className="relative h-4 w-full rounded-full bg-hagav-surface border border-hagav-border overflow-hidden" role="img"
          aria-label={`Registrado ${formatarBRL(mei.registrado)}, projeção ${formatarBRL(mei.projecao)}, limite ${formatarBRL(mei.limite)}`}>
          <div className="absolute inset-y-0 left-0" style={{ width: pct(mei.projecao), background: LISTRAS }} />
          <div className="absolute inset-y-0 left-0 rounded-r-[4px]" style={{ width: pct(mei.registrado), background: COR_ENTRADAS }} />
        </div>
        <Marcador posicao={pct(mei.limite)} rotulo={`Limite ${formatarCompacto(mei.limite)}`} linha={0} />
        <Marcador posicao={pct(mei.tolerancia)} rotulo={`Limite + 20%: ${formatarCompacto(mei.tolerancia)}`} linha={1} tracejado />
      </div>

      <p className="text-xs text-hagav-light leading-relaxed">{mei.resumo}</p>

      <div className="mt-4 overflow-x-auto">
        <div className="min-w-[520px]">
          <div className="flex items-end gap-1.5 h-20">
            {mei.meses.map((m) => {
              const total = m.valor + m.estimado;
              const altura = total > 0 ? Math.max(4, (total / maiorMes) * 100) : 0;
              const parteReal = total > 0 ? (m.valor / total) * 100 : 0;
              const dica = m.tipo === 'sem_dado'
                ? `${m.rotulo}: sem lançamentos no painel (estimado ${formatarBRL(m.estimado)})`
                : `${m.rotulo}: entrou ${formatarBRL(m.valor)}${m.estimado > 0 ? ` + estimado ${formatarBRL(m.estimado)}` : ''}`;
              return (
                <div key={m.mes} className="flex-1 h-full flex flex-col justify-end" title={dica}>
                  <div className="w-full rounded-t-[4px] overflow-hidden flex flex-col-reverse" style={{ height: `${altura}%` }}>
                    <div style={{ height: `${parteReal}%`, background: COR_ENTRADAS }} />
                    <div className="flex-1" style={{ background: LISTRAS }} />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex gap-1.5 mt-1.5">
            {mei.meses.map((m) => (
              <div key={m.mes} className="flex-1 text-center">
                <p className={`text-[10px] uppercase ${m.tipo === 'atual' ? 'text-hagav-white font-semibold' : 'text-hagav-gray'}`}>{m.rotulo}</p>
                <p className="text-[10px] text-hagav-light">{m.valor > 0 ? formatarCompacto(m.valor).replace('R$ ', '') : (m.tipo === 'sem_dado' ? 'sem dado' : '–')}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-hagav-light">
        <span className="flex items-center gap-1.5"><span className="inline-block w-3 h-3 rounded-[3px]" style={{ background: COR_ENTRADAS }} />Registrado no painel</span>
        <span className="flex items-center gap-1.5"><span className="inline-block w-3 h-3 rounded-[3px]" style={{ background: LISTRAS }} />Estimado pela média ({formatarCompacto(mei.media)}/mês)</span>
      </div>

      {mei.mesesSemDado.length > 0 && (
        <p className="mt-3 text-[11px] text-hagav-light leading-relaxed">
          Sem lançamentos no painel em {mei.mesesSemDado.join(', ')}: esses meses entram na conta pela média. Importe o extrato do banco desses meses para a conta ficar exata.
        </p>
      )}
      <p className="mt-2 text-[11px] text-hagav-gray leading-relaxed">
        Regras gerais (confirme com o contador): o limite é anual, sem teto por mês. Até 20% acima, a empresa continua MEI até dezembro, paga a diferença e muda de regime no ano seguinte; acima disso, sai do MEI desde janeiro. Pix que cai no CPF do titular pela mesma atividade também conta. O MEI não pode ter sócio, e a declaração anual (DASN-SIMEI) vence em 31 de maio.
      </p>
    </div>
  );
}

// Marca vertical sobre a barra; os rotulos ficam em linhas separadas, terminando na marca, para nao se sobreporem.
function Marcador({ posicao, rotulo, linha = 0, tracejado = false }) {
  const altura = linha === 0 ? 26 : 42;
  return (
    <div className="absolute top-0" style={{ left: posicao, height: altura }} aria-hidden="true">
      <div className={`absolute -top-1 bottom-0 ${tracejado ? 'border-l border-dashed border-hagav-light' : 'border-l-2 border-hagav-white'}`} />
      <p className="absolute right-1.5 whitespace-nowrap text-[11px] leading-none text-hagav-light" style={{ top: altura - 9 }}>{rotulo}</p>
    </div>
  );
}
