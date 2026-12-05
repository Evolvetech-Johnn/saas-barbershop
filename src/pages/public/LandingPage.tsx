// Vitrine do produto. Regra: só anunciar o que existe e está ligado (ver config/site.ts).
// Preços e limites espelham o catálogo `planos_saas` (supabase-schema.sql).
import React from 'react';
import { Link } from 'react-router-dom';
import { Banknote, CalendarCheck, Mail, Package, Receipt, ShieldCheck, Users, Wallet } from 'lucide-react';
import { CONTATO_WHATSAPP, EMAIL_ATIVO } from '@/config/site';

const RECURSOS = [
  { Icone: CalendarCheck, titulo: 'Agenda sem horário duplicado', texto: 'Seu cliente marca pelo celular e o banco de dados recusa dois horários sobrepostos no mesmo barbeiro.' },
  { Icone: Receipt, titulo: 'Comanda que fecha certo', texto: 'Preço vem do catálogo, desconto tem limite por função, venda baixa o estoque e erro vira estorno registrado.' },
  { Icone: Banknote, titulo: 'Comissão calculada sozinha', texto: 'Percentual por serviço e por produto. Cada barbeiro vê só a própria agenda e a própria comissão.' },
  { Icone: Wallet, titulo: 'Caixa do dia', texto: 'Abertura, sangria, despesa e fechamento com a diferença registrada. Depois de fechado, ninguém altera.' },
  { Icone: Users, titulo: 'Quem precisa voltar', texto: 'O sistema mostra o ciclo de cada cliente e quem passou da hora de voltar.' },
  { Icone: Package, titulo: 'Estoque de revenda', texto: 'Entradas, saídas por venda e alerta de estoque mínimo.' },
  ...(EMAIL_ATIVO
    ? [{ Icone: Mail, titulo: 'Lembrete por e-mail', texto: 'Confirmação e lembretes antes do horário, com link para o cliente cancelar e liberar a vaga.' }]
    : []),
  { Icone: ShieldCheck, titulo: 'Dados separados', texto: 'Cada barbearia enxerga apenas os próprios dados, com acessos por função.' },
];

const PLANOS = [
  { nome: 'Start', preco: '49,90', itens: ['Até 2 profissionais', 'Até 10 serviços', 'Até 100 clientes'] },
  { nome: 'Pro', preco: '99,90', itens: ['Até 5 profissionais', 'Serviços ilimitados', 'Clientes ilimitados'], destaque: true },
  { nome: 'Premium', preco: '199,90', itens: ['Profissionais ilimitados', 'Serviços ilimitados', 'Clientes ilimitados'] },
];

const PERGUNTAS = [
  ['Emite nota fiscal?', 'Não. O sistema controla a gestão; a emissão fiscal continua com seu emissor ou contador.'],
  ['Manda mensagem por WhatsApp?', 'Ainda não.'],
  ['Cobra o cliente final?', 'Não processa pagamentos. Você registra na comanda a forma usada.'],
];

const contato = CONTATO_WHATSAPP
  ? `https://wa.me/${CONTATO_WHATSAPP}?text=${encodeURIComponent('Olá! Quero conhecer o sistema para barbearias.')}`
  : '';
const botao = 'inline-flex items-center justify-center min-h-[48px] px-6 rounded-lg font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const Contato: React.FC = () =>
  contato ? (
    <a className={`${botao} bg-accent text-background hover:bg-accent-hover`} href={contato} target="_blank" rel="noreferrer">
      Pedir uma demonstração
    </a>
  ) : null;

export const LandingPage: React.FC = () => (
  <div className="min-h-screen bg-background text-text-primary">
    <header className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
      <span className="font-serif font-bold text-lg">Evolvetech Barbearias</span>
      <Link to="/app/login" className={`${botao} border border-border-strong`}>Entrar</Link>
    </header>
    <main>
      <section className="max-w-3xl mx-auto px-4 py-16 sm:py-24 text-center">
        <h1 className="text-4xl sm:text-5xl font-serif font-bold mb-5">Agenda cheia, caixa batendo e comissão sem discussão</h1>
        <p className="text-lg text-text-secondary mb-8">Sistema de gestão para barbearias: reserva online, comanda, comissão, caixa e estoque no mesmo lugar.</p>
        <div className="flex flex-wrap justify-center gap-3">
          <Contato />
          {/* o app usa HashRouter: âncora comum mudaria a rota */}
          <button type="button" className={`${botao} border border-border-strong`} onClick={() => document.getElementById('planos')?.scrollIntoView()}>
            Ver planos
          </button>
        </div>
      </section>

      <section aria-label="Recursos" className="max-w-6xl mx-auto px-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {RECURSOS.map(({ Icone, titulo, texto }) => (
          <article key={titulo} className="bg-surface-1 border border-border-subtle rounded-xl p-5">
            <Icone className="w-6 h-6 text-accent mb-3" aria-hidden />
            <h2 className="font-serif font-semibold mb-2">{titulo}</h2>
            <p className="text-sm text-text-secondary">{texto}</p>
          </article>
        ))}
      </section>

      <section id="planos" className="max-w-5xl mx-auto px-4 py-16">
        <h2 className="text-3xl font-serif font-bold text-center mb-8">Planos mensais</h2>
        <div className="grid md:grid-cols-3 gap-4">
          {PLANOS.map((p) => (
            <article key={p.nome} className={`bg-surface-1 border rounded-xl p-6 ${p.destaque ? 'border-accent' : 'border-border-subtle'}`}>
              <h3 className="font-serif font-semibold text-xl">{p.nome}</h3>
              <p className="my-3">
                <span className="text-3xl font-serif font-bold">R$ {p.preco}</span>
                <span className="text-text-muted"> /mês</span>
              </p>
              <ul className="space-y-1 text-sm text-text-secondary list-disc pl-5">
                {p.itens.map((i) => <li key={i}>{i}</li>)}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <section className="max-w-3xl mx-auto px-4 pb-16 space-y-3">
        <h2 className="text-2xl font-serif font-bold">Perguntas diretas</h2>
        {PERGUNTAS.map(([p, r]) => (
          <details key={p} className="bg-surface-1 border border-border-subtle rounded-lg p-4">
            <summary className="cursor-pointer font-medium">{p}</summary>
            <p className="text-text-secondary mt-2">{r}</p>
          </details>
        ))}
        <div className="pt-4 text-center"><Contato /></div>
      </section>
    </main>
    <footer className="border-t border-border-subtle py-6 text-center text-sm text-text-muted space-x-4">
      <Link to="/termos" className="underline">Termos</Link>
      <Link to="/privacidade" className="underline">Privacidade</Link>
    </footer>
  </div>
);
