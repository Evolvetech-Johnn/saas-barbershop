import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { apiRequest } from '@/config/api';
import type { UsoPlano } from './PrimeirosPassos';

export const UsoDoPlano: React.FC = () => {
  const [uso, setUso] = useState<UsoPlano | null>(null);
  useEffect(() => {
    apiRequest<UsoPlano>('/plano/uso').then(setUso).catch(() => setUso(null));
  }, []);
  if (!uso) return null;

  const itens = [
    ['Profissionais', uso.profissionais],
    ['Serviços', uso.servicos],
    ['Clientes', uso.clientes],
  ] as const;

  return (
    <section className="bg-surface-1 border border-border-subtle rounded-xl p-5">
      <h2 className="text-lg font-serif font-semibold text-text-primary mb-3">Uso do plano {uso.plano}</h2>
      <dl className="grid sm:grid-cols-3 gap-4">
        {itens.map(([nome, u]) => (
          <div key={nome}>
            <dt className="text-xs uppercase tracking-wider text-text-muted">{nome}</dt>
            <dd className="text-xl font-serif text-text-primary tabular-nums">{u.usados} {u.limite === null ? '(sem limite)' : `de ${u.limite}`}</dd>
            {u.limite !== null && u.usados >= u.limite && (
              <dd className="text-xs text-status-warning flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" aria-hidden /> Limite atingido</dd>
            )}
          </div>
        ))}
      </dl>
    </section>
  );
};
