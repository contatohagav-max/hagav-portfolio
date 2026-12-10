'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Landmark, PiggyBank } from 'lucide-react';
import MetricCard from '@/components/dashboard/MetricCard';
import { useAuth } from '@/context/AuthContext';
import { fetchFinancialEntries } from '@/lib/supabase';
import { formatarBRL, montarContabilidade } from '@/lib/contabilidade';

// Dois numeros do mes que vem do Financeiro: o que entrou e o que sobrou (pelo dia em que o dinheiro moveu).
export default function CartoesDinheiro({ atualizarEm }) {
  const router = useRouter();
  const { can } = useAuth();
  const pode = can('readFinanceiro');
  const [dados, setDados] = useState(null);

  useEffect(() => {
    if (!pode) return undefined;
    let vivo = true;
    fetchFinancialEntries({ limit: 5000 })
      .then((entries) => { if (vivo) setDados(montarContabilidade({ entries: entries || [], periodo: 'mes' })); })
      .catch(() => { if (vivo) setDados(null); });
    return () => { vivo = false; };
  }, [pode, atualizarEm]);

  if (!pode) return null;
  return (
    <>
      <MetricCard
        label="Entrou no mês"
        value={dados ? formatarBRL(dados.totalEntradas) : '—'}
        icon={Landmark}
        onClick={() => router.push('/financeiro')}
        title="Abrir o Financeiro"
      />
      <MetricCard
        label={dados && dados.sobra < 0 ? 'Faltou no mês' : 'Sobrou no mês'}
        value={dados ? formatarBRL(Math.abs(dados.sobra)) : '—'}
        icon={PiggyBank}
        onClick={() => router.push('/contabilidade')}
        title="Abrir a Contabilidade"
      />
    </>
  );
}
