import { supabase } from './supabase';
import { rpcError } from './rpc';

const toSnake = (s: string) => s.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
const toCamel = (s: string) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());

export function rowToCamel<T = any>(row: any): T {
  const out: any = {};
  for (const k of Object.keys(row)) out[toCamel(k)] = row[k];
  return out;
}

export function dataToSnake(data: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const k of Object.keys(data)) {
    if (data[k] === undefined) continue;
    // a API fala camelCase; chave já em snake_case (ex.: tenant_id no body) furaria o filtro de tenant
    if (k.includes('_')) continue;
    out[toSnake(k)] = data[k];
  }
  return out;
}

/** Campos que só o servidor define: nunca vêm do corpo da requisição. */
function semCamposDoServidor(data: any) {
  const { id: _i, createdAt: _c, deletedAt: _d, ...resto } = data;
  return resto;
}

function assertNoError(error: any) {
  if (error) throw rpcError(error);
}

/** CRUD genérico com isolamento por tenant_id + soft delete, para tabelas com esse formato padrão. */
export class Repo<T = any> {
  constructor(private table: string) {}

  async findAll(tenantId: string, orderBy = 'created_at', ascending = true): Promise<T[]> {
    const { data, error } = await supabase
      .from(this.table)
      .select('*')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .order(orderBy, { ascending });
    assertNoError(error);
    return (data || []).map(rowToCamel<T>);
  }

  async findById(tenantId: string, id: string): Promise<T | null> {
    const { data, error } = await supabase
      .from(this.table)
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('id', id)
      .is('deleted_at', null)
      .maybeSingle();
    assertNoError(error);
    return data ? rowToCamel<T>(data) : null;
  }

  async create(data: Partial<T>): Promise<T> {
    const { data: row, error } = await supabase.from(this.table).insert(dataToSnake(semCamposDoServidor(data))).select().single();
    assertNoError(error);
    return rowToCamel<T>(row);
  }

  async update(tenantId: string, id: string, data: Partial<T>): Promise<T | null> {
    // nunca deixar o body mover o registro de tenant nem trocar a identidade
    const { tenantId: _t, ...seguro } = semCamposDoServidor(data);
    return this.gravar(tenantId, id, dataToSnake(seguro));
  }

  private async gravar(tenantId: string, id: string, valores: Record<string, any>): Promise<T | null> {
    const { data: row, error } = await supabase
      .from(this.table)
      .update(valores)
      .eq('tenant_id', tenantId)
      .eq('id', id)
      .select()
      .maybeSingle();
    assertNoError(error);
    return row ? rowToCamel<T>(row) : null;
  }

  async softDelete(tenantId: string, id: string): Promise<T | null> {
    return this.gravar(tenantId, id, { deleted_at: new Date().toISOString() });
  }
}
