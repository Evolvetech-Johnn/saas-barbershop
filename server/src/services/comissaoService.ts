import { supabase } from '../lib/supabase';
import { rowToCamel } from '../lib/db';

export interface Comissao {
  id: string;
  tenantId: string;
  comandaId: string;
  profissionalId: string;
  valor: number;
  percentual: number;
  status: 'pendente' | 'paga';
  tipo: 'comissao' | 'estorno';
  dataHora: string;
  createdAt: string;
  updatedAt: string;
}

// Comissão é insert-only: criada só por fechar_comanda/estornar_comanda (banco). Aqui só leitura
// e a transição pendente → paga (o banco recusa qualquer outra alteração).
export class ComissaoService {
  static async getAll(tenantId: string, profissionalId?: string) {
    let q = supabase
      .from('comissoes')
      .select('*, profissional:profissionais(nome), comanda:comandas(*)')
      .eq('tenant_id', tenantId);
    if (profissionalId) q = q.eq('profissional_id', profissionalId);
    const { data, error } = await q.order('data_hora', { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map((row: any) => ({
      ...rowToCamel<Comissao>(row),
      profissional: row.profissional ? rowToCamel(row.profissional) : null,
      comanda: row.comanda ? rowToCamel(row.comanda) : null,
    }));
  }

  static async markAsPaid(tenantId: string, comissaoId: string) {
    const { data: row, error } = await supabase
      .from('comissoes')
      .update({ status: 'paga' })
      .eq('tenant_id', tenantId)
      .eq('id', comissaoId)
      .eq('status', 'pendente')
      .select()
      .maybeSingle();
    if (error) throw new Error(error.message);
    return row ? rowToCamel<Comissao>(row) : null;
  }
}
