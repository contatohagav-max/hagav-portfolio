'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ClipboardList,
  FileText,
  Handshake,
  Landmark,
  LayoutDashboard,
  Radar,
  Settings,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { classNames } from '@/lib/utils';
import { roleLabel } from '@/lib/auth';
import { fetchDrafts, fetchQuerConversarCount } from '@/lib/prospeccao-repository';

// Menu enxuto: achar clientes -> vender -> atender -> dinheiro.
const GRUPOS = [
  {
    titulo: null,
    itens: [
      { href: '/', label: 'Início', icon: LayoutDashboard, permission: 'readDashboard', dica: 'O que fazer hoje e os números do mês' },
    ],
  },
  {
    titulo: 'Vendas',
    itens: [
      { href: '/prospeccao', label: 'Prospecção', icon: Radar, permission: 'readProspeccao', dica: 'Pessoas que o robô encontrou, mensagens para aprovar e quem respondeu' },
      { href: '/leads', label: 'Leads', icon: UserPlus, permission: 'readLeads', dica: 'Contatos que chegaram pelo site, anúncios e indicações' },
      { href: '/orcamentos', label: 'Orçamentos', icon: FileText, permission: 'readOrcamentos', dica: 'Propostas: preço, envio e fechamento' },
    ],
  },
  {
    titulo: 'Clientes',
    itens: [
      { href: '/clientes', label: 'Clientes', icon: Handshake, permission: 'readClientes', dica: 'Clientes ativos: tudo de cada um num pop-up' },
      { href: '/producao', label: 'Demandas', icon: ClipboardList, permission: 'readProducao', dica: 'O que cada cliente pediu e em que etapa está' },
    ],
  },
  {
    titulo: 'Dinheiro',
    itens: [
      { href: '/financeiro', label: 'Financeiro', icon: Landmark, permission: 'readFinanceiro', dica: 'Quanto entrou, saiu e sobrou, contas e meta do mês' },
    ],
  },
];

const AJUSTES = { href: '/configuracoes', label: 'Configurações', permission: 'manageSettings' };

function ItemMenu({ item, ativo, badge, onClose }) {
  const Icon = item.icon;
  return (
    <Link href={item.href} onClick={onClose} title={item.dica} aria-current={ativo ? 'page' : undefined}>
      <span className={classNames('nav-item', ativo && 'active')}>
        <Icon size={16} strokeWidth={ativo ? 2.4 : 1.8} aria-hidden="true" />
        <span className="truncate">{item.label}</span>
        {badge > 0 && (
          <span
            className="ml-auto text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-hagav-gold text-hagav-black"
            title={`${badge} esperando a equipe`}
          >
            {badge}
          </span>
        )}
      </span>
    </Link>
  );
}

export default function Sidebar({ open, onClose }) {
  const pathname = usePathname();
  const { actor, can } = useAuth();
  const canSeeProspeccao = can('readProspeccao');
  const [pendentes, setPendentes] = useState(0);

  // Prospeccao pede acao quando alguem quer conversar ou ha mensagens esperando aprovacao
  useEffect(() => {
    if (!canSeeProspeccao) return undefined;
    let active = true;
    const refresh = () => Promise.all([
      fetchQuerConversarCount().catch(() => 0),
      fetchDrafts().then((d) => d.length).catch(() => 0),
    ]).then(([conversar, aprovar]) => { if (active) setPendentes(conversar + aprovar); });
    refresh();
    const timer = setInterval(refresh, 120000);
    return () => { active = false; clearInterval(timer); };
  }, [canSeeProspeccao, pathname]);

  const ativo = (href) => pathname === href || (href !== '/' && pathname.startsWith(href));
  const permitido = (item) => (item.permission ? can(item.permission) : true);
  const ajustesAtivo = ativo(AJUSTES.href);

  return (
    <aside className={classNames(
      'fixed lg:static inset-y-0 left-0 z-30 flex flex-col',
      'w-64 bg-hagav-dark/95 border-r border-hagav-border backdrop-blur-md',
      'transition-transform duration-200 ease-in-out',
      open ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
    )}>
      <div className="flex items-center justify-between px-4 py-4 border-b border-hagav-border">
        <Link href="/" onClick={onClose} className="flex items-center gap-3" aria-label="HAGAV Studio: início">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/admin/hagav-logo.png" alt="HAGAV Studio" className="h-10 w-auto object-contain" />
        </Link>
        <button onClick={onClose} className="lg:hidden text-hagav-gray hover:text-hagav-white p-1 rounded" aria-label="Fechar menu">
          <X size={16} />
        </button>
      </div>

      <nav className="flex-1 px-3 py-3 overflow-y-auto" aria-label="Menu principal">
        {GRUPOS.map((grupo) => {
          const itens = grupo.itens.filter(permitido);
          if (!itens.length) return null;
          return (
            <div key={grupo.titulo || 'inicio'} className="mb-3">
              {grupo.titulo && (
                <p className="px-3.5 pt-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-hagav-gray/70">{grupo.titulo}</p>
              )}
              <div className="space-y-0.5">
                {itens.map((item) => (
                  <ItemMenu
                    key={item.href}
                    item={item}
                    ativo={ativo(item.href)}
                    badge={item.href === '/prospeccao' ? pendentes : 0}
                    onClose={onClose}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-hagav-border">
        <p className="text-[10px] text-hagav-gray/60 truncate">HAGAV Studio · acesso {roleLabel(actor?.role || 'viewer').toLowerCase()}</p>
        {permitido(AJUSTES) && (
          <Link
            href={AJUSTES.href}
            onClick={onClose}
            title="Configurações: preços, margens e pesos"
            aria-label="Configurações"
            aria-current={ajustesAtivo ? 'page' : undefined}
            className={classNames(
              'shrink-0 p-1.5 rounded-lg transition-colors',
              ajustesAtivo ? 'text-hagav-gold bg-hagav-gold/10' : 'text-hagav-gray hover:text-hagav-white hover:bg-hagav-muted/30',
            )}
          >
            <Settings size={15} aria-hidden="true" />
          </Link>
        )}
      </div>
    </aside>
  );
}
