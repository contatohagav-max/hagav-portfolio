'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// Telas antigas que foram juntadas em outras: manda para o novo lugar sem quebrar links salvos.
export default function Redirecionar({ para, texto }) {
  const router = useRouter();
  useEffect(() => { router.replace(para); }, [router, para]);
  return <p className="p-6 text-sm text-hagav-gray">{texto || 'Esta tela mudou de lugar. Abrindo...'}</p>;
}
