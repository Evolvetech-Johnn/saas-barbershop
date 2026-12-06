export type FormaPagamento = 'dinheiro' | 'pix' | 'cartao_credito' | 'cartao_debito';

export type FormaComanda = FormaPagamento | 'misto';

/** `valorCentavos` ausente = recebe o restante da comanda (no máximo um por comanda). */
export interface PagamentoComanda {
  forma: FormaPagamento;
  valorCentavos?: number;
}

export interface ItemComanda {
  tipo: 'servico' | 'produto';
  itemId: string;
  nome: string;
  quantidade: number;
  precoUnitario: number;
}

export interface Comanda {
  id: string;
  tenantId: string;
  agendamentoId?: string;
  clienteId?: string;
  profissionalId: string;
  itens: ItemComanda[];
  formaPagamento: FormaComanda;
  pagamentos?: PagamentoComanda[];
  desconto?: number;
  total: number;
  dataHora: Date;
}
