import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Circle, Copy } from 'lucide-react';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { apiRequest } from '@/config/api';
import { Button } from '@/components/ui/Button';

interface Uso {
  usados: number;
  limite: number | null;
}
export interface UsoPlano {
  plano: string | null;
  profissionais: Uso;
  servicos: Uso;
  clientes: Uso;
}

/** Checklist calculado de dados reais; some quando tudo estiver feito. */
export const PrimeirosPassos: React.FC = () => {
  const { tenant } = useTenant();
  const { addToast } = useToast();
  const [estado, setEstado] = useState<{ uso: UsoPlano; temReserva: boolean } | null>(null);

  useEffect(() => {
    Promise.all([apiRequest<UsoPlano>('/plano/uso'), apiRequest<unknown[]>('/agendamentos')])
      .then(([uso, ags]) => setEstado({ uso, temReserva: ags.length > 0 }))
      .catch(() => setEstado(null));
  }, []);

  if (!tenant || !estado) return null;
  const passos = [
    { feito: estado.uso.servicos.usados > 0, texto: 'Cadastre os serviços e preços', para: '/app/servicos' },
    { feito: estado.uso.profissionais.usados > 0, texto: 'Cadastre os barbeiros', para: '/app/equipe' },
    { feito: Boolean(tenant.logoUrl && tenant.endereco), texto: 'Coloque logo e endereço da barbearia', para: '/app/configuracoes' },
    { feito: estado.temReserva, texto: 'Faça a primeira reserva pelo seu link', para: `/${tenant.slug}/agendar` },
  ];
  const feitos = passos.filter((p) => p.feito).length;
  if (feitos === passos.length) return null;

  const link = `${window.location.origin}${window.location.pathname}#/${tenant.slug}/agendar`;
  const copiar = () =>
    navigator.clipboard.writeText(link).then(
      () => addToast('Link de agendamento copiado.', 'success'),
      () => addToast(`Copie manualmente: ${link}`, 'error')
    );

  return (
    <section className="bg-surface-1 border border-accent/30 rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h2 className="text-lg font-serif font-semibold text-text-primary">Primeiros passos ({feitos} de {passos.length})</h2>
        <Button variant="outline" size="sm" onClick={copiar}>
          <Copy className="w-4 h-4 mr-2" aria-hidden /> Copiar link de agendamento
        </Button>
      </div>
      <ul className="space-y-2">
        {passos.map((p) => (
          <li key={p.texto} className="flex items-center gap-2 text-sm">
            {p.feito ? <CheckCircle2 className="w-4 h-4 text-status-success" aria-hidden /> : <Circle className="w-4 h-4 text-text-muted" aria-hidden />}
            <span className="sr-only">{p.feito ? 'Feito:' : 'Pendente:'}</span>
            {p.feito ? <span className="text-text-muted line-through">{p.texto}</span> : <Link to={p.para} className="text-text-primary underline">{p.texto}</Link>}
          </li>
        ))}
      </ul>
    </section>
  );
};
