import { supabase } from '../lib/supabase';

/** Uso do plano da própria barbearia (a trava de verdade é o trigger no banco). */
export async function usoDoPlano(tenantId: string) {
  const { data: tenant, error } = await supabase.from('tenants').select('plano_saas').eq('id', tenantId).maybeSingle();
  if (error) throw new Error(error.message);
  const { data: plano, error: pErr } = await supabase.from('planos_saas').select('*').eq('codigo', tenant?.plano_saas).maybeSingle();
  if (pErr) throw new Error(pErr.message);

  const contagem = { head: true, count: 'exact' as const };
  const [prof, serv, cli] = await Promise.all([
    supabase.from('profissionais').select('id', contagem).eq('tenant_id', tenantId).is('deleted_at', null),
    supabase.from('servicos').select('id', contagem).eq('tenant_id', tenantId).is('deleted_at', null),
    supabase.from('clientes').select('id', contagem).eq('tenant_id', tenantId).is('deleted_at', null),
  ]);
  for (const r of [prof, serv, cli]) if (r.error) throw new Error(r.error.message);

  return {
    plano: plano?.nome ?? null,
    profissionais: { usados: prof.count || 0, limite: plano?.limite_profissionais ?? null },
    servicos: { usados: serv.count || 0, limite: plano?.limite_servicos ?? null },
    clientes: { usados: cli.count || 0, limite: plano?.limite_clientes ?? null },
  };
}
