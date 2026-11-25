import { AppError } from './httpError';
import { supabase } from './supabase';

/**
 * Barbeiro (papel `profissional`) só enxerga e mexe no que é dele. Devolve o id do registro
 * espelho em `profissionais` para esse usuário, ou `undefined` para os demais papéis (sem filtro).
 * Usuário com papel profissional sem espelho não acessa nada.
 */
export async function escopoProfissional(request: { tenantId: string; userRole: string; user?: any }): Promise<string | undefined> {
  if (request.userRole !== 'profissional') return undefined;
  const { data, error } = await supabase
    .from('profissionais')
    .select('id')
    .eq('tenant_id', request.tenantId)
    .eq('usuario_id', request.user?.sub)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError('Seu acesso não está vinculado a um profissional.', 403);
  return data.id as string;
}

/** Desconto máximo (% do valor da comanda) por papel. Dono sem teto; demais até 20%. */
export function descontoMaxPct(role: string): number {
  return role === 'admin' ? 100 : 20;
}
