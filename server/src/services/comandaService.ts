import { z } from 'zod';
import { supabase } from '../lib/supabase';
import { rowToCamel } from '../lib/db';
import { AppError } from '../lib/httpError';
import { rpcError } from '../lib/rpc';
import { descontoMaxPct } from '../lib/scope';

export type FormaPagamento = 'dinheiro' | 'pix' | 'cartao_credito' | 'cartao_debito';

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
  formaPagamento: FormaPagamento;
  desconto: number;
  total: number;
  dataHora: string;
  createdBy?: string;
  estornadaEm?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

// Só o que o cliente PODE informar. Preço, total e comissão são calculados no banco a partir do catálogo.
export const novaComandaSchema = z.object({
  profissionalId: z.string().uuid(),
  clienteId: z.string().uuid().nullish(),
  agendamentoId: z.string().uuid().nullish(),
  formaPagamento: z.enum(['dinheiro', 'pix', 'cartao_credito', 'cartao_debito']),
  desconto: z.number().min(0).max(1_000_000).nullish(),
  itens: z
    .array(z.object({ tipo: z.enum(['servico', 'produto']), itemId: z.string().uuid(), quantidade: z.number().int().min(1).max(100) }))
    .min(1)
    .max(50),
});
export type NovaComanda = z.infer<typeof novaComandaSchema>;

export const estornoSchema = z.object({ motivo: z.string().trim().min(3).max(300) });

const SELECT_COM_RELACOES = '*, itens:comanda_itens(*), cliente:clientes(nome,telefone), profissional:profissionais(nome)';

function mapRow(row: any) {
  const base = rowToCamel<Comanda>(row);
  return {
    ...base,
    itens: (row.itens || []).map(rowToCamel),
    cliente: row.cliente ? rowToCamel(row.cliente) : null,
    profissional: row.profissional ? rowToCamel(row.profissional) : null,
  };
}

export class ComandaService {
  static async getAll(tenantId: string, profissionalId?: string, incluirEstornadas = false) {
    let q = supabase.from('comandas').select(SELECT_COM_RELACOES).eq('tenant_id', tenantId).is('deleted_at', null);
    if (!incluirEstornadas) q = q.is('estornada_em', null); // totais e listas não contam estornadas
    if (profissionalId) q = q.eq('profissional_id', profissionalId);
    const { data, error } = await q.order('data_hora', { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map(mapRow);
  }

  static async getById(tenantId: string, id: string, profissionalId?: string) {
    let q = supabase.from('comandas').select(SELECT_COM_RELACOES).eq('tenant_id', tenantId).eq('id', id).is('deleted_at', null);
    if (profissionalId) q = q.eq('profissional_id', profissionalId);
    const { data, error } = await q.maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapRow(data) : null;
  }

  /**
   * Fecha a comanda numa transação única no Postgres (fechar_comanda): valida os itens contra o
   * catálogo do tenant, recalcula total, baixa estoque, gera comissão e conclui o agendamento.
   * `escopoProfissionalId`: barbeiro só fecha comanda em nome dele.
   */
  static async create(tenantId: string, usuarioId: string, papel: string, entrada: NovaComanda, escopoProfissionalId?: string) {
    if (escopoProfissionalId && entrada.profissionalId !== escopoProfissionalId) {
      throw new AppError('Você só pode lançar comandas em seu próprio nome.', 403);
    }
    const { data, error } = await supabase.rpc('fechar_comanda', {
      p_tenant: tenantId,
      p_usuario: usuarioId,
      p_profissional: entrada.profissionalId,
      p_cliente: entrada.clienteId ?? null,
      p_agendamento: entrada.agendamentoId ?? null,
      p_forma: entrada.formaPagamento,
      p_desconto: entrada.desconto ?? 0,
      p_desconto_max_pct: descontoMaxPct(papel),
      p_itens: entrada.itens,
    });
    if (error) throw rpcError(error);
    return this.getById(tenantId, data as string);
  }

  /** Comanda fechada não se edita nem se apaga: correção = estorno (e nova comanda). */
  static async estornar(tenantId: string, usuarioId: string, id: string, motivo: string) {
    const { error } = await supabase.rpc('estornar_comanda', { p_tenant: tenantId, p_comanda: id, p_usuario: usuarioId, p_motivo: motivo });
    if (error) throw rpcError(error);
    return this.getById(tenantId, id);
  }
}
