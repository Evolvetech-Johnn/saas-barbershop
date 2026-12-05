import { z } from 'zod';
import { supabase } from '../lib/supabase';
import { rowToCamel } from '../lib/db';
import { rpcError } from '../lib/rpc';

// Dinheiro sempre em centavos inteiros.
const centavos = z.number().int().min(0).max(100_000_000);
export const abrirCaixaSchema = z.object({ aberturaCentavos: centavos });
export const lancamentoSchema = z.object({
  tipo: z.enum(['suprimento', 'sangria', 'despesa']),
  valorCentavos: centavos.min(1),
  descricao: z.string().trim().min(3).max(200),
});
export const fecharCaixaSchema = z.object({
  contadoCentavos: centavos,
  observacao: z.string().trim().max(500).optional(),
});

async function rpc(nome: string, args: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(nome, args);
  if (error) throw rpcError(error);
  return data;
}

export class CaixaService {
  static async atual(tenantId: string) {
    const { data: caixa, error } = await supabase.from('caixas').select('*').eq('tenant_id', tenantId).is('fechado_em', null).maybeSingle();
    if (error) throw new Error(error.message);
    if (!caixa) return { caixa: null };
    const { data: movimentos, error: mErr } = await supabase
      .from('caixa_movimentos')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('caixa_id', caixa.id)
      .order('created_at', { ascending: false });
    if (mErr) throw new Error(mErr.message);
    return {
      caixa: rowToCamel(caixa),
      resumo: await rpc('resumo_caixa', { p_tenant: tenantId, p_caixa: caixa.id }),
      movimentos: (movimentos || []).map((m) => rowToCamel(m)),
    };
  }

  static async historico(tenantId: string) {
    const { data, error } = await supabase
      .from('caixas')
      .select('*')
      .eq('tenant_id', tenantId)
      .not('fechado_em', 'is', null)
      .order('aberto_em', { ascending: false })
      .limit(60);
    if (error) throw new Error(error.message);
    return (data || []).map((c) => rowToCamel(c));
  }

  static abrir(tenantId: string, usuarioId: string, d: z.infer<typeof abrirCaixaSchema>) {
    return rpc('abrir_caixa', { p_tenant: tenantId, p_usuario: usuarioId, p_abertura: d.aberturaCentavos });
  }

  static lancar(tenantId: string, usuarioId: string, d: z.infer<typeof lancamentoSchema>) {
    return rpc('lancar_caixa', { p_tenant: tenantId, p_usuario: usuarioId, p_tipo: d.tipo, p_valor: d.valorCentavos, p_descricao: d.descricao });
  }

  static fechar(tenantId: string, usuarioId: string, d: z.infer<typeof fecharCaixaSchema>) {
    return rpc('fechar_caixa', { p_tenant: tenantId, p_usuario: usuarioId, p_contado: d.contadoCentavos, p_observacao: d.observacao ?? null });
  }
}
