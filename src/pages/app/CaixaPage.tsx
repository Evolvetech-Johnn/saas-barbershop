import React, { useCallback, useEffect, useState } from 'react';
import { Lock, Wallet } from 'lucide-react';
import { caixaService, Caixa, CaixaAtual, TipoMovimento } from '@/services/caixaService';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { formatarCentavos, paraCentavos } from '@/utils/money';

const TIPOS: Record<TipoMovimento, string> = {
  suprimento: 'Suprimento (entrada)',
  sangria: 'Sangria (retirada)',
  despesa: 'Despesa paga em dinheiro',
};
const FORMAS: Record<string, string> = { dinheiro: 'Dinheiro', pix: 'Pix', cartao_credito: 'Cartão de crédito', cartao_debito: 'Cartão de débito' };
const dataHora = (d: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }).format(new Date(d));
const campo = 'min-h-[44px] w-full px-3 bg-surface-1 border border-border-strong rounded-md text-text-primary';

const Painel: React.FC<{ titulo: string; children: React.ReactNode }> = ({ titulo, children }) => (
  <section className="bg-surface-1 border border-border-subtle rounded-xl p-5 space-y-4">
    <h2 className="text-lg font-serif font-semibold text-text-primary">{titulo}</h2>
    {children}
  </section>
);
const Linha: React.FC<{ rotulo: string; valor: number; sinal?: '+' | '−' }> = ({ rotulo, valor, sinal }) => (
  <div className="flex justify-between text-sm">
    <dt className="text-text-secondary">{rotulo}</dt>
    <dd className="text-text-primary tabular-nums">{sinal} {formatarCentavos(valor)}</dd>
  </div>
);

export const CaixaPage: React.FC = () => {
  const { usuario } = useAuth();
  const { addToast } = useToast();
  const confirmar = useConfirm();
  const [dados, setDados] = useState<CaixaAtual | null>(null);
  const [historico, setHistorico] = useState<Caixa[]>([]);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [abertura, setAbertura] = useState('');
  const [tipo, setTipo] = useState<TipoMovimento>('sangria');
  const [valor, setValor] = useState('');
  const [descricao, setDescricao] = useState('');
  const [contado, setContado] = useState('');
  const [observacao, setObservacao] = useState('');
  const admin = usuario?.papel === 'admin';

  const carregar = useCallback(async () => {
    setErro('');
    try {
      setDados(await caixaService.atual());
      if (admin) setHistorico(await caixaService.historico());
    } catch (e) {
      setErro((e as Error).message);
    }
  }, [admin]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  const executar = async (acao: () => Promise<CaixaAtual>, ok: string, depois: () => void) => {
    setSalvando(true);
    try {
      setDados(await acao());
      depois();
      addToast(ok, 'success');
      if (admin) setHistorico(await caixaService.historico());
    } catch (e) {
      addToast((e as Error).message, 'error');
    }
    setSalvando(false);
  };

  const abrir = (e: React.FormEvent) => {
    e.preventDefault();
    const c = paraCentavos(abertura);
    if (c === null) return addToast('Informe o valor em dinheiro na gaveta (ex.: 100,00).', 'error');
    executar(() => caixaService.abrir(c), 'Caixa aberto.', () => setAbertura(''));
  };
  const lancar = (e: React.FormEvent) => {
    e.preventDefault();
    const c = paraCentavos(valor);
    if (!c || descricao.trim().length < 3) return addToast('Informe valor e descrição.', 'error');
    executar(() => caixaService.lancar(tipo, c, descricao.trim()), 'Lançamento registrado.', () => {
      setValor('');
      setDescricao('');
    });
  };
  const fechar = async (e: React.FormEvent) => {
    e.preventDefault();
    const c = paraCentavos(contado);
    if (c === null) return addToast('Informe quanto há na gaveta.', 'error');
    const ok = await confirmar({
      titulo: 'Fechar o caixa?',
      descricao: `Contado: ${formatarCentavos(c)}. Depois de fechado, o caixa não pode ser alterado.`,
      confirmar: 'Fechar caixa',
    });
    if (!ok) return;
    executar(() => caixaService.fechar(c, observacao.trim() || undefined), 'Caixa fechado.', () => {
      setContado('');
      setObservacao('');
    });
  };

  const aberto = dados && dados.caixa ? dados : null;
  const contadoC = paraCentavos(contado);
  const diferenca = aberto && contadoC !== null ? contadoC - aberto.resumo.esperadoCentavos : null;

  return (
    <div className="space-y-6">
      <PageHeader title="Caixa" description={aberto ? `Aberto em ${dataHora(aberto.caixa.abertoEm)}` : 'Controle do dinheiro do dia'} />
      {erro && (
        <div role="alert" className="text-status-danger flex items-center gap-3">
          {erro} <Button variant="outline" size="sm" onClick={carregar}>Tentar de novo</Button>
        </div>
      )}
      {!dados && !erro && <p className="text-text-muted">Carregando…</p>}

      {dados && !aberto && (
        <Painel titulo="Abrir caixa">
          <form onSubmit={abrir} className="flex flex-col sm:flex-row gap-3 sm:items-end">
            <label className="flex-1 text-sm text-text-secondary">
              Dinheiro na gaveta agora (R$)
              <Input inputMode="decimal" placeholder="100,00" value={abertura} onChange={(e) => setAbertura(e.target.value)} />
            </label>
            <Button type="submit" isLoading={salvando}><Wallet className="w-4 h-4 mr-2" aria-hidden /> Abrir caixa</Button>
          </form>
        </Painel>
      )}

      {aberto && (
        <div className="grid lg:grid-cols-2 gap-6">
          <Painel titulo="Dinheiro esperado na gaveta">
            <p className="text-3xl font-serif font-bold text-accent tabular-nums">{formatarCentavos(aberto.resumo.esperadoCentavos)}</p>
            <dl className="space-y-1">
              <Linha rotulo="Abertura" valor={aberto.resumo.aberturaCentavos} />
              <Linha rotulo="Vendas em dinheiro" valor={aberto.resumo.vendasDinheiroCentavos} sinal="+" />
              <Linha rotulo="Estornos em dinheiro" valor={aberto.resumo.estornosDinheiroCentavos} sinal="−" />
              <Linha rotulo="Suprimentos" valor={aberto.resumo.suprimentosCentavos} sinal="+" />
              <Linha rotulo="Sangrias" valor={aberto.resumo.sangriasCentavos} sinal="−" />
              <Linha rotulo="Despesas" valor={aberto.resumo.despesasCentavos} sinal="−" />
            </dl>
            <h3 className="font-medium text-text-primary pt-3 border-t border-border-subtle">Recebido por forma de pagamento</h3>
            {Object.keys(aberto.resumo.porForma).length === 0 ? (
              <p className="text-sm text-text-muted">Nenhuma comanda desde a abertura.</p>
            ) : (
              <dl className="space-y-1">
                {Object.entries(aberto.resumo.porForma).map(([f, v]) => <Linha key={f} rotulo={FORMAS[f] ?? f} valor={v} />)}
              </dl>
            )}
          </Painel>

          <div className="space-y-6">
            <Painel titulo="Novo lançamento">
              <form onSubmit={lancar} className="space-y-3">
                <label className="block text-sm text-text-secondary">
                  Tipo
                  <select className={campo} value={tipo} onChange={(e) => setTipo(e.target.value as TipoMovimento)}>
                    {Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label className="block text-sm text-text-secondary">
                  Valor (R$)
                  <Input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />
                </label>
                <label className="block text-sm text-text-secondary">
                  Descrição
                  <Input maxLength={200} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
                </label>
                <Button type="submit" variant="secondary" isLoading={salvando}>Lançar</Button>
              </form>
              <ul className="divide-y divide-border-subtle">
                {aberto.movimentos.map((m) => (
                  <li key={m.id} className="py-2 flex justify-between gap-3 text-sm">
                    <span className="text-text-secondary">{dataHora(m.createdAt)} · {TIPOS[m.tipo]} · {m.descricao}</span>
                    <span className="tabular-nums text-text-primary shrink-0">{m.tipo === 'suprimento' ? '+' : '−'} {formatarCentavos(m.valorCentavos)}</span>
                  </li>
                ))}
              </ul>
            </Painel>

            <Painel titulo="Fechar caixa">
              <form onSubmit={fechar} className="space-y-3">
                <label className="block text-sm text-text-secondary">
                  Dinheiro contado (R$)
                  <Input inputMode="decimal" value={contado} onChange={(e) => setContado(e.target.value)} />
                </label>
                {diferenca !== null && (
                  <p className={`text-sm ${diferenca === 0 ? 'text-status-success' : 'text-status-warning'}`}>
                    {diferenca === 0 ? '✓ Caixa bateu' : `⚠ ${diferenca > 0 ? 'Sobra' : 'Falta'} de ${formatarCentavos(Math.abs(diferenca))}: explique abaixo`}
                  </p>
                )}
                <label className="block text-sm text-text-secondary">
                  Observação
                  <Input maxLength={500} value={observacao} onChange={(e) => setObservacao(e.target.value)} />
                </label>
                <Button type="submit" isLoading={salvando}><Lock className="w-4 h-4 mr-2" aria-hidden /> Fechar caixa</Button>
              </form>
            </Painel>
          </div>
        </div>
      )}

      {admin && historico.length > 0 && (
        <Painel titulo="Caixas fechados">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[32rem]">
              <caption className="sr-only">Histórico dos últimos caixas fechados</caption>
              <thead className="text-left text-text-muted">
                <tr><th className="py-2">Fechado em</th><th>Esperado</th><th>Contado</th><th>Diferença</th><th>Observação</th></tr>
              </thead>
              <tbody className="divide-y divide-border-subtle text-text-secondary">
                {historico.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2">{dataHora(c.fechadoEm!)}</td>
                    <td className="tabular-nums">{formatarCentavos(c.esperadoCentavos ?? 0)}</td>
                    <td className="tabular-nums">{formatarCentavos(c.contadoCentavos ?? 0)}</td>
                    <td className="tabular-nums">{c.diferencaCentavos ? `⚠ ${formatarCentavos(c.diferencaCentavos)}` : '✓ Bateu'}</td>
                    <td>{c.observacao}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Painel>
      )}
    </div>
  );
};
