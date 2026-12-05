import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CalendarCheck, CalendarX, CheckCircle2 } from 'lucide-react';
import { publicoService, ReservaPublica } from '@/services/publicoService';
import { Button } from '@/components/ui/Button';
import { Folha } from './Folha';

const SITUACAO = {
  confirmado: { texto: 'Confirmada', Icone: CalendarCheck },
  concluido: { texto: 'Atendimento concluído', Icone: CheckCircle2 },
  faltou: { texto: 'Marcada como falta', Icone: CalendarX },
  cancelado: { texto: 'Cancelada', Icone: CalendarX },
};
const quando = (d: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'full', timeStyle: 'short' }).format(new Date(d));

export const ReservaPage: React.FC = () => {
  const { token = '' } = useParams();
  const [reserva, setReserva] = useState<ReservaPublica | null>(null);
  const [erro, setErro] = useState('');
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    publicoService.consultarReserva(token).then(setReserva).catch((e) => setErro(e.message));
  }, [token]);

  const cancelar = async () => {
    setEnviando(true);
    setErro('');
    try {
      await publicoService.cancelarReserva(token);
      setReserva(await publicoService.consultarReserva(token));
    } catch (e) {
      setErro((e as Error).message);
    }
    setEnviando(false);
    setConfirmando(false);
  };

  const s = reserva && SITUACAO[reserva.status];

  return (
    <Folha titulo="Sua reserva">
      {erro && <p role="alert" className="text-status-danger">{erro}</p>}
      {!reserva && !erro && <p>Carregando…</p>}
      {reserva && s && (
        <>
          <p className="flex items-center gap-2 text-text-primary font-medium">
            <s.Icone className="w-5 h-5" aria-hidden /> {s.texto}
          </p>
          <p>
            <strong className="text-text-primary">{reserva.servico}</strong> com {reserva.profissional}
            <br />
            {quando(reserva.dataHora)}
            <br />
            {reserva.barbearia}
            {reserva.telefone ? ` · ${reserva.telefone}` : ''}
          </p>
          {reserva.podeCancelar && !confirmando && (
            <Button variant="outline" onClick={() => setConfirmando(true)}>Cancelar reserva</Button>
          )}
          {reserva.podeCancelar && confirmando && (
            <div className="flex flex-wrap items-center gap-3">
              <span>Cancelar mesmo? O horário será liberado.</span>
              <Button variant="danger" isLoading={enviando} onClick={cancelar}>Sim, cancelar</Button>
              <Button variant="ghost" onClick={() => setConfirmando(false)}>Manter</Button>
            </div>
          )}
          {!reserva.podeCancelar && reserva.status === 'confirmado' && <p>Falta pouco para o horário: para mudar algo, fale com a barbearia.</p>}
          <p><Link className="underline" to={`/${reserva.slug}/agendar`}>Marcar outro horário</Link></p>
        </>
      )}
    </Folha>
  );
};
