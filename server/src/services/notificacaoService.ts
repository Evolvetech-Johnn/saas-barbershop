import { supabase } from '../lib/supabase';
import { rowToCamel } from '../lib/db';
import { enviarEmail } from '../lib/email';
import { montarEmail, Job } from '../lib/mensagens';

export class NotificacaoService {
  /** Pega os avisos vencidos (o banco já descartou quem não deve receber) e envia. */
  static async processar(limite = 25) {
    const { data, error } = await supabase.rpc('claim_notificacoes', { p_limite: limite });
    if (error) throw new Error(error.message);

    const resumo = { processados: 0, enviados: 0, falhas: 0 };
    for (const row of data || []) {
      const job = rowToCamel<Job>(row);
      const r = await enviarEmail(montarEmail(job));
      resumo.processados++;
      if (r.ok) resumo.enviados++;
      else resumo.falhas++;
      const { error: e } = await supabase.rpc('concluir_notificacao', {
        p_id: (row as any).id,
        p_ok: r.ok,
        p_definitivo: 'definitivo' in r ? r.definitivo : false,
        p_erro: 'erro' in r ? r.erro : null,
      });
      if (e) throw new Error(e.message);
    }
    return resumo;
  }

  /** Retenção: apaga notificações encerradas de agendamentos antigos (ver migration 0006). Devolve quantas. */
  static async purgar(dias = 90) {
    const { data, error } = await supabase.rpc('purgar_notificacoes', { p_dias: dias });
    if (error) throw new Error(error.message);
    return (data as number) ?? 0;
  }
}
