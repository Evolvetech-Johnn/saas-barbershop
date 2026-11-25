import { Repo } from '../lib/db';
import { supabase } from '../lib/supabase';
import { rpcError } from '../lib/rpc';

export interface Produto {
  id: string;
  tenantId: string;
  nome: string;
  categoria: string;
  preco: number;
  custo: number;
  quantidade: number;
  quantidadeMinima: number;
  comissaoPercentual?: number | null;
  ativo: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

const repo = new Repo<Produto>('produtos');

async function movimentar(tenantId: string, produtoId: string, delta: number, tipo: 'entrada' | 'ajuste', motivo: string, usuarioId?: string) {
  const { error } = await supabase.rpc('movimentar_estoque', {
    p_tenant: tenantId, p_produto: produtoId, p_delta: delta, p_tipo: tipo, p_motivo: motivo, p_usuario: usuarioId ?? null,
  });
  if (error) throw rpcError(error);
}

// O saldo (`quantidade`) só muda por movimentação registrada (venda, estorno, entrada, ajuste).
// A tela continua mandando `quantidade` no cadastro/edição: a diferença vira movimentação.
export class ProdutoService {
  static getAll(tenantId: string) {
    return repo.findAll(tenantId, 'nome');
  }
  static getById(tenantId: string, id: string) {
    return repo.findById(tenantId, id);
  }
  static async create(data: Partial<Produto>, usuarioId?: string) {
    const { quantidade, ...resto } = data;
    const criado = await repo.create({ ...resto, quantidade: 0 });
    if (quantidade && quantidade > 0) await movimentar(criado.tenantId, criado.id, quantidade, 'entrada', 'Estoque inicial', usuarioId);
    return (await repo.findById(criado.tenantId, criado.id)) as Produto;
  }
  static async update(tenantId: string, id: string, data: Partial<Produto>, usuarioId?: string) {
    const { quantidade, ...resto } = data;
    const atual = await repo.findById(tenantId, id);
    if (!atual) return null;
    if (typeof quantidade === 'number' && quantidade !== atual.quantidade) {
      await movimentar(tenantId, id, quantidade - atual.quantidade, quantidade > atual.quantidade ? 'entrada' : 'ajuste', 'Ajuste manual no cadastro', usuarioId);
    }
    return repo.update(tenantId, id, resto);
  }
  static softDelete(tenantId: string, id: string) {
    return repo.softDelete(tenantId, id);
  }
}
