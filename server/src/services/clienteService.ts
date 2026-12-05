import { Repo, rowToCamel } from '../lib/db';
import { supabase } from '../lib/supabase';
import { AppError } from '../lib/httpError';

export interface Cliente {
  id: string;
  tenantId: string;
  nome: string;
  telefone: string;
  email?: string;
  dataNascimento?: string;
  observacoes?: string;
  planoFidelidadeId?: string;
  ativo: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

const repo = new Repo<Cliente>('clientes');

async function conferirPlano(tenantId: string, planoId?: string | null) {
  if (!planoId) return;
  const { data, error } = await supabase.from('planos_fidelidade').select('id').eq('tenant_id', tenantId).eq('id', planoId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new AppError('Plano de fidelidade inválido.', 422);
}

export class ClienteService {
  static getAll(tenantId: string) {
    return repo.findAll(tenantId, 'nome');
  }
  /** Visitas, última visita e ciclo médio de retorno por cliente. */
  static async resumo(tenantId: string) {
    const { data, error } = await supabase.rpc('resumo_clientes', { p_tenant: tenantId });
    if (error) throw new Error(error.message);
    return (data || []).map((r: any) => rowToCamel(r));
  }
  static getById(tenantId: string, id: string) {
    return repo.findById(tenantId, id);
  }
  static async create(data: Partial<Cliente>) {
    await conferirPlano(data.tenantId!, data.planoFidelidadeId);
    return repo.create(data);
  }
  static async update(tenantId: string, id: string, data: Partial<Cliente>) {
    await conferirPlano(tenantId, data.planoFidelidadeId);
    return repo.update(tenantId, id, data);
  }
  static softDelete(tenantId: string, id: string) {
    return repo.softDelete(tenantId, id);
  }
}
