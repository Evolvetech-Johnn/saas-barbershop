// Ações do cliente final pelo link do e-mail (sem login). O alvo vem do token assinado e
// toda consulta filtra pelo tenant que está dentro dele.
import { supabase } from '../lib/supabase';
import { AppError } from '../lib/httpError';
import type { Alvo } from '../lib/links';

export const ANTECEDENCIA_CANCELAMENTO_HORAS = 2;

export const podeCancelar = (status: string, dataHora: string, agora = Date.now()) =>
  status === 'confirmado' && new Date(dataHora).getTime() - agora >= ANTECEDENCIA_CANCELAMENTO_HORAS * 3600000;

export class ReservaService {
  private static async buscar(alvo: Alvo) {
    const { data, error } = await supabase
      .from('agendamentos')
      .select('status, data_hora, cliente_email, profissional:profissionais(nome), servico:servicos(nome)')
      .eq('tenant_id', alvo.tenantId)
      // sem filtro de deleted_at: o e-mail de cancelamento precisa continuar permitindo o descadastro
      .eq('id', alvo.agendamentoId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new AppError('Reserva não encontrada.', 404);
    return data as any;
  }

  static async consultar(alvo: Alvo) {
    const r = await this.buscar(alvo);
    const { data: t, error } = await supabase.from('tenants').select('nome, slug, telefone').eq('id', alvo.tenantId).maybeSingle();
    if (error) throw new Error(error.message);
    // só o necessário: nada de nome, telefone ou e-mail do cliente
    return {
      barbearia: t?.nome,
      slug: t?.slug,
      telefone: t?.telefone,
      servico: r.servico?.nome,
      profissional: r.profissional?.nome,
      dataHora: r.data_hora,
      status: r.status,
      podeCancelar: podeCancelar(r.status, r.data_hora),
    };
  }

  static async cancelar(alvo: Alvo) {
    const r = await this.buscar(alvo);
    if (r.status === 'cancelado') return;
    if (!podeCancelar(r.status, r.data_hora)) {
      throw new AppError(`O cancelamento pelo link vale até ${ANTECEDENCIA_CANCELAMENTO_HORAS} horas antes. Fale com a barbearia.`, 422);
    }
    const { error } = await supabase
      .from('agendamentos')
      .update({ status: 'cancelado', updated_at: new Date().toISOString() })
      .eq('tenant_id', alvo.tenantId)
      .eq('id', alvo.agendamentoId)
      .eq('status', 'confirmado');
    if (error) throw new Error(error.message);
  }

  static async descadastrar(alvo: Alvo) {
    const r = await this.buscar(alvo);
    if (!r.cliente_email) return;
    const { error } = await supabase
      .from('notificacoes_optout')
      .upsert({ tenant_id: alvo.tenantId, email: String(r.cliente_email).toLowerCase() }, { onConflict: 'tenant_id,email' });
    if (error) throw new Error(error.message);
  }
}
