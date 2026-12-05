// MINUTAS. Precisam de revisão jurídica antes de valer. Ao mudar o aviso, atualize a versão
// aqui e em server/src/lib/legal.ts.
import React from 'react';
import { Folha } from './Folha';

const VERSAO = '04/12/2026';
const Aviso = () => (
  <p role="note" className="border border-status-warning/40 bg-status-warning/10 text-text-primary rounded-lg p-3 text-sm">
    ⚠ Texto provisório (minuta de {VERSAO}), ainda em revisão jurídica. Os trechos marcados como pendentes serão completados.
  </p>
);
const H: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2 className="text-lg font-serif font-semibold text-text-primary pt-2">{children}</h2>
);

export const PrivacidadePage: React.FC = () => (
  <Folha titulo="Aviso de privacidade">
    <Aviso />
    <H>Quem trata os dados</H>
    <p>A barbearia em que você agenda é a controladora dos seus dados. A plataforma opera o sistema em nome dela. [Pendente: razão social, CNPJ e contato do encarregado.]</p>
    <H>O que coletamos no agendamento</H>
    <p>Nome, telefone, e-mail (opcional), serviço, profissional, data e horário. Registramos também a versão deste aviso que você aceitou e quando.</p>
    <H>Para que usamos</H>
    <p>Para marcar e administrar o seu horário. Se você informar e-mail, ele pode ser usado para confirmação, lembrete e aviso de cancelamento do próprio horário. Não usamos para propaganda sem um consentimento separado.</p>
    <H>Com quem compartilhamos</H>
    <p>Com fornecedores de hospedagem, banco de dados e, quando ativado, envio de e-mail. [Pendente: lista de suboperadores e transferência internacional.]</p>
    <H>Por quanto tempo</H>
    <p>[Pendente: prazos de retenção.]</p>
    <H>Seus direitos</H>
    <p>Você pode pedir acesso, correção ou exclusão dos seus dados à barbearia. Os e-mails têm um link para deixar de recebê-los. [Pendente: canal e prazo de resposta.]</p>
  </Folha>
);

export const TermosPage: React.FC = () => (
  <Folha titulo="Termos de uso">
    <Aviso />
    <H>O serviço</H>
    <p>Sistema de agenda e gestão para barbearias. O agendamento é um compromisso entre você e a barbearia, responsável pelo atendimento, pelos preços e pela política de cancelamento.</p>
    <H>Cancelamento pelo link</H>
    <p>Quando você recebe o link da reserva por e-mail, pode cancelar por ele até 2 horas antes do horário. Depois disso, fale com a barbearia.</p>
    <H>O que o sistema não faz</H>
    <p>Não emite nota fiscal e não processa o pagamento do seu atendimento.</p>
    <H>Contrato com a barbearia</H>
    <p>[Pendente: plano, preço, prazo, suporte, proteção de dados (controladora e operadora) e foro.]</p>
  </Folha>
);
