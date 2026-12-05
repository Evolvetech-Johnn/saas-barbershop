import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { publicoService } from '@/services/publicoService';
import { Button } from '@/components/ui/Button';
import { Folha } from './Folha';

export const DescadastroPage: React.FC = () => {
  const { token = '' } = useParams();
  const [estado, setEstado] = useState<'pergunta' | 'enviando' | 'feito'>('pergunta');
  const [erro, setErro] = useState('');

  // exige clique: leitores de e-mail abrem links sozinhos
  const confirmar = async () => {
    setEstado('enviando');
    setErro('');
    try {
      await publicoService.descadastrar(token);
      setEstado('feito');
    } catch (e) {
      setErro((e as Error).message);
      setEstado('pergunta');
    }
  };

  return (
    <Folha titulo="Avisos por e-mail">
      {estado === 'feito' ? (
        <p className="flex items-center gap-2 text-text-primary">
          <CheckCircle2 className="w-5 h-5" aria-hidden /> Pronto. Esta barbearia não vai mais enviar avisos para o seu e-mail.
        </p>
      ) : (
        <>
          <p>Deixar de receber confirmações e lembretes desta barbearia neste e-mail?</p>
          {erro && <p role="alert" className="text-status-danger">{erro}</p>}
          <Button isLoading={estado === 'enviando'} onClick={confirmar}>Parar de receber</Button>
        </>
      )}
    </Folha>
  );
};
