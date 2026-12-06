import React, { useEffect, useState } from 'react';
import { Undo2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { Comanda } from '@/types/comanda';
import { formatCurrency, formatDateTime } from '@/utils/formatters';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  comanda?: Comanda;
  /** Só o dono (admin) pode estornar. */
  podeEstornar: boolean;
  onEstornar: (comandaId: string, motivo: string) => Promise<boolean | undefined>;
}

const FORMAS: Record<string, string> = {
  dinheiro: 'Dinheiro',
  pix: 'PIX',
  cartao_credito: 'Cartão de Crédito',
  cartao_debito: 'Cartão de Débito',
  misto: 'Dividido',
};

// Comanda fechada é somente leitura. A correção é o estorno (devolve estoque e anula a comissão).
export const ComandaDetalheModal: React.FC<Props> = ({ isOpen, onClose, comanda, podeEstornar, onEstornar }) => {
  const [confirmando, setConfirmando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setConfirmando(false);
      setMotivo('');
      setEnviando(false);
    }
  }, [isOpen]);

  if (!comanda) return null;
  const id = (comanda as any)._id || comanda.id;
  const cliente = (comanda as any).cliente?.nome || 'Cliente avulso';
  const profissional = (comanda as any).profissional?.nome || 'Profissional não identificado';
  const motivoValido = motivo.trim().length >= 3;

  const estornar = async () => {
    if (!motivoValido) return;
    setEnviando(true);
    const ok = await onEstornar(id, motivo.trim());
    setEnviando(false);
    if (ok) onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Detalhes da comanda">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <p className="text-text-muted">Data/Hora</p>
            <p className="text-text-primary font-medium">{formatDateTime(new Date(comanda.dataHora))}</p>
          </div>
          <div>
            <p className="text-text-muted">Pagamento</p>
            {comanda.pagamentos && comanda.pagamentos.length > 1 ? (
              <ul className="space-y-1">
                {comanda.pagamentos.map((p, i) => (
                  <li key={i} className="text-text-primary font-medium">
                    {FORMAS[p.forma] || p.forma}: {formatCurrency((p.valorCentavos || 0) / 100)}
                  </li>
                ))}
              </ul>
            ) : (
              <Badge variant="default">{FORMAS[comanda.formaPagamento] || comanda.formaPagamento}</Badge>
            )}
          </div>
          <div>
            <p className="text-text-muted">Cliente</p>
            <p className="text-text-primary font-medium">{cliente}</p>
          </div>
          <div>
            <p className="text-text-muted">Profissional</p>
            <p className="text-text-primary font-medium">{profissional}</p>
          </div>
        </div>

        <div className="border border-border-subtle rounded-lg divide-y divide-border-subtle">
          {comanda.itens.map((item, i) => (
            <div key={i} className="flex justify-between gap-3 px-3 py-2 text-sm">
              <span className="text-text-primary">
                {item.quantidade}x {item.nome}
                <span className="text-text-muted"> · {item.tipo === 'servico' ? 'Serviço' : 'Produto'}</span>
              </span>
              <span className="text-text-secondary">{formatCurrency(item.precoUnitario * item.quantidade)}</span>
            </div>
          ))}
          {!!comanda.desconto && (
            <div className="flex justify-between px-3 py-2 text-sm text-text-secondary">
              <span>Desconto</span>
              <span>- {formatCurrency(comanda.desconto)}</span>
            </div>
          )}
          <div className="flex justify-between px-3 py-2 font-semibold text-text-primary">
            <span>Total</span>
            <span>{formatCurrency(comanda.total)}</span>
          </div>
        </div>

        <p className="text-xs text-text-muted">
          Comanda fechada não pode ser editada. Para corrigir, o administrador estorna e lança uma nova.
        </p>

        {podeEstornar && !confirmando && (
          <div className="flex justify-end">
            <Button variant="outline" className="gap-2" onClick={() => setConfirmando(true)}>
              <Undo2 className="w-4 h-4" /> Estornar comanda
            </Button>
          </div>
        )}

        {podeEstornar && confirmando && (
          <div className="space-y-3 border border-status-danger/30 bg-status-danger/5 rounded-lg p-3">
            <p className="text-sm text-text-primary font-medium">
              O estorno devolve os produtos ao estoque e anula a comissão desta comanda. Não dá para desfazer.
            </p>
            <label className="block text-sm text-text-secondary" htmlFor="motivo-estorno">
              Motivo do estorno (obrigatório)
            </label>
            <Input
              id="motivo-estorno"
              value={motivo}
              maxLength={300}
              placeholder="Ex.: cobrança em duplicidade"
              onChange={(e) => setMotivo(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirmando(false)} disabled={enviando}>
                Voltar
              </Button>
              <Button variant="danger" onClick={estornar} disabled={!motivoValido || enviando} isLoading={enviando}>
                Confirmar estorno
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
