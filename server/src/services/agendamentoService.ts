import { z } from 'zod';
import { AppError } from '../lib/httpError';
import { supabase } from '../lib/supabase';
import { rowToCamel, dataToSnake } from '../lib/db';
import { rpcError } from '../lib/rpc';
import { AVISO_VERSAO } from '../lib/legal';
import { hasOverlap } from '../lib/timeOverlap';

export type StatusAgendamento = 'confirmado' | 'concluido' | 'faltou' | 'cancelado';

export interface Agendamento {
  id: string;
  tenantId: string;
  profissionalId: string;
  clienteId?: string;
  servicoId: string;
  dataHora: string;
  duracaoMinutos: number;
  status: StatusAgendamento;
  observacoes?: string;
  clienteNome: string;
  clienteTelefone: string;
  clienteEmail?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

const SELECT_COM_RELACOES = '*, cliente:clientes(nome,telefone), profissional:profissionais(nome), servico:servicos(nome,duracao_minutos,preco)';

// ponytail: expediente fixo (09h-19h, slots de 30min) — não existe configuração
// de horário de funcionamento por tenant ainda. Upgrade: ler de um campo
// horarioFuncionamento estruturado quando isso virar um problema real.
const EXPEDIENTE_INICIO_HORA = 9;
const EXPEDIENTE_FIM_HORA = 19;
const INTERVALO_SLOT_MINUTOS = 30;
const MAX_ANTECEDENCIA_DIAS = 90;
const TOLERANCIA_PASSADO_MIN = 30; // permite lançar "agora" no balcão
const MAX_RESERVAS_FUTURAS_POR_TELEFONE = 3;

// O servidor roda em UTC (Render); a barbearia opera em Brasília (UTC-3, sem horário de verão desde 2019).
// Toda hora de expediente/slot é montada com esse offset, nunca com o fuso da máquina.
const BRT = '-03:00';
const brt = (dataISO: string, h: number, m: number) =>
  new Date(`${dataISO}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00${BRT}`);

const dataValida = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'data inválida');
const telefone = z
  .string()
  .transform((v) => v.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''))
  .refine((v) => /^\d{10,11}$/.test(v), 'telefone inválido');

// Agendamento novo (público ou balcão). Duração, status e tenant NUNCA vêm do corpo.
export const novoAgendamentoSchema = z.object({
  profissionalId: z.guid(),
  servicoId: z.guid(),
  dataHora: dataValida,
  clienteId: z.guid().nullish(),
  // o nome vai no e-mail enviado pelo sistema: link ali viraria spam
  clienteNome: z.string().trim().min(2).max(100).refine((v) => !/:\/\/|www\.|\.(com|net|org|br|io)\b/i.test(v), 'Nome inválido'),
  clienteTelefone: telefone,
  clienteEmail: z.string().trim().toLowerCase().email().max(150).nullish().or(z.literal('')),
  observacoes: z.string().trim().max(500).nullish(),
  website: z.string().max(0).optional(), // honeypot: robô preenche, humano não vê
  aceitePrivacidade: z.boolean().optional(), // obrigatório na reserva pública
});
export type NovoAgendamento = z.infer<typeof novoAgendamentoSchema>;

export const atualizaAgendamentoSchema = z
  .object({
    profissionalId: z.guid(),
    dataHora: dataValida,
    duracaoMinutos: z.number().int().min(5).max(480),
    status: z.enum(['confirmado', 'concluido', 'faltou', 'cancelado']),
    observacoes: z.string().trim().max(500).nullable(),
    clienteNome: z.string().trim().min(2).max(100),
    clienteTelefone: telefone,
    clienteEmail: z.string().trim().email().max(150).nullable().or(z.literal('')),
  })
  .partial();

function mapRow(row: any) {
  const base = rowToCamel<Agendamento>(row);
  return {
    ...base,
    cliente: row.cliente ? rowToCamel(row.cliente) : null,
    profissional: row.profissional ? rowToCamel(row.profissional) : null,
    servico: row.servico ? rowToCamel(row.servico) : null,
  };
}

export class AgendamentoService {
  /** `escopoProfissionalId`: barbeiro só vê a própria agenda. */
  static async getAll(tenantId: string, startDate?: string, endDate?: string, escopoProfissionalId?: string) {
    let q = supabase.from('agendamentos').select(SELECT_COM_RELACOES).eq('tenant_id', tenantId).is('deleted_at', null);
    if (escopoProfissionalId) q = q.eq('profissional_id', escopoProfissionalId);
    if (startDate && endDate) q = q.gte('data_hora', startDate).lte('data_hora', endDate);
    const { data, error } = await q.order('data_hora', { ascending: true });
    if (error) throw new Error(error.message);
    return (data || []).map(mapRow);
  }

  static async getById(tenantId: string, id: string, escopoProfissionalId?: string) {
    let q = supabase.from('agendamentos').select(SELECT_COM_RELACOES).eq('tenant_id', tenantId).eq('id', id).is('deleted_at', null);
    if (escopoProfissionalId) q = q.eq('profissional_id', escopoProfissionalId);
    const { data, error } = await q.maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapRow(data) : null;
  }

  static async checkConflict(
    tenantId: string,
    profissionalId: string,
    dataHora: string,
    duracaoMinutos: number,
    excludeId?: string
  ): Promise<boolean> {
    const start = new Date(dataHora);
    const janelaIni = new Date(start.getTime() - 24 * 3600000);
    const janelaFim = new Date(start.getTime() + 24 * 3600000);

    let q = supabase
      .from('agendamentos')
      .select('id, data_hora, duracao_minutos')
      .eq('tenant_id', tenantId)
      .eq('profissional_id', profissionalId)
      .is('deleted_at', null)
      .in('status', ['confirmado', 'concluido'])
      .gte('data_hora', janelaIni.toISOString())
      .lte('data_hora', janelaFim.toISOString());
    if (excludeId) q = q.neq('id', excludeId);

    const { data, error } = await q;
    if (error) throw new Error(error.message);

    return (data || []).some((appt: any) =>
      hasOverlap({ inicio: new Date(appt.data_hora).getTime(), duracaoMinutos: appt.duracao_minutos }, { inicio: start.getTime(), duracaoMinutos })
    );
  }

  /** Slots realmente livres pro profissional naquele dia (fuso de Brasília), já descontando os agendamentos existentes. */
  static async getHorariosDisponiveis(tenantId: string, profissionalId: string, dataISO: string, duracaoMinutos: number): Promise<string[]> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataISO) || !Number.isFinite(duracaoMinutos) || duracaoMinutos < 1 || duracaoMinutos > 480) {
      throw new AppError('Parâmetros inválidos.', 400);
    }
    const dayStart = brt(dataISO, 0, 0);
    const dayEnd = new Date(dayStart.getTime() + 24 * 3600000);

    const { data: ocupadosRaw, error } = await supabase
      .from('agendamentos')
      .select('data_hora, duracao_minutos')
      .eq('tenant_id', tenantId)
      .eq('profissional_id', profissionalId)
      .is('deleted_at', null)
      .in('status', ['confirmado', 'concluido'])
      .gte('data_hora', new Date(dayStart.getTime() - 24 * 3600000).toISOString())
      .lte('data_hora', dayEnd.toISOString());
    if (error) throw new Error(error.message);

    const ocupados = (ocupadosRaw || []).map((a: any) => ({ inicio: new Date(a.data_hora).getTime(), duracaoMinutos: a.duracao_minutos }));
    const fimExpediente = brt(dataISO, EXPEDIENTE_FIM_HORA, 0);

    const slots: string[] = [];
    for (let h = EXPEDIENTE_INICIO_HORA; h < EXPEDIENTE_FIM_HORA; h++) {
      for (let m = 0; m < 60; m += INTERVALO_SLOT_MINUTOS) {
        const candidato = brt(dataISO, h, m);
        if (candidato.getTime() < Date.now()) continue;
        if (candidato.getTime() + duracaoMinutos * 60000 > fimExpediente.getTime()) continue;

        const conflita = ocupados.some((o) => hasOverlap(o, { inicio: candidato.getTime(), duracaoMinutos }));
        if (!conflita) slots.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
      }
    }
    return slots;
  }

  /**
   * Criação validada (reserva pública e balcão). `staff`: pedido veio com sessão de funcionário
   * (aí `clienteId` e observações internas são aceitos).
   */
  static async create(tenantId: string, entrada: NovoAgendamento, opts: { staff: boolean; createdBy?: string }) {
    if (!opts.staff && !entrada.aceitePrivacidade) {
      throw new AppError('Aceite o aviso de privacidade para agendar.', 422);
    }

    const { data: tenant, error: tErr } = await supabase.from('tenants').select('id, status').eq('id', tenantId).maybeSingle();
    if (tErr) throw new Error(tErr.message);
    if (!tenant || tenant.status !== 'ativo') throw new AppError('Barbearia indisponível para agendamento.', 404);

    const [{ data: prof, error: pErr }, { data: serv, error: sErr }] = await Promise.all([
      supabase.from('profissionais').select('id').eq('id', entrada.profissionalId).eq('tenant_id', tenantId).eq('ativo', true).is('deleted_at', null).maybeSingle(),
      supabase.from('servicos').select('id, duracao_minutos').eq('id', entrada.servicoId).eq('tenant_id', tenantId).eq('ativo', true).is('deleted_at', null).maybeSingle(),
    ]);
    if (pErr) throw new Error(pErr.message);
    if (sErr) throw new Error(sErr.message);
    if (!prof) throw new AppError('Profissional indisponível.', 422);
    if (!serv) throw new AppError('Serviço indisponível.', 422);

    const inicio = new Date(entrada.dataHora).getTime();
    const agora = Date.now();
    if (inicio < agora - TOLERANCIA_PASSADO_MIN * 60000) throw new AppError('Escolha um horário futuro.', 422);
    if (inicio > agora + MAX_ANTECEDENCIA_DIAS * 86400000) throw new AppError('Data distante demais para agendar.', 422);

    const duracao = serv.duracao_minutos as number;
    if (await this.checkConflict(tenantId, entrada.profissionalId, entrada.dataHora, duracao)) {
      throw new AppError('Horário conflitante para este profissional.', 409);
    }

    if (!opts.staff) {
      const { count, error: cErr } = await supabase
        .from('agendamentos')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .eq('cliente_telefone', entrada.clienteTelefone)
        .eq('status', 'confirmado')
        .is('deleted_at', null)
        .gte('data_hora', new Date(agora).toISOString());
      if (cErr) throw new Error(cErr.message);
      if ((count || 0) >= MAX_RESERVAS_FUTURAS_POR_TELEFONE) {
        throw new AppError('Você já tem reservas em aberto. Cancele uma ou fale com a barbearia.', 429);
      }
      if (entrada.clienteEmail) {
        const { count: porEmail, error: eErr } = await supabase
          .from('agendamentos')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenantId)
          .eq('cliente_email', entrada.clienteEmail)
          .eq('status', 'confirmado')
          .is('deleted_at', null)
          .gte('data_hora', new Date(agora).toISOString());
        if (eErr) throw new Error(eErr.message);
        if ((porEmail || 0) >= MAX_RESERVAS_FUTURAS_POR_TELEFONE) {
          throw new AppError('Você já tem reservas em aberto. Cancele uma ou fale com a barbearia.', 429);
        }
      }
    }

    if (opts.staff && entrada.clienteId) {
      const { data: cli, error: clErr } = await supabase.from('clientes').select('id').eq('id', entrada.clienteId).eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle();
      if (clErr) throw new Error(clErr.message);
      if (!cli) throw new AppError('Cliente inválido.', 422);
    }

    const { data: row, error } = await supabase
      .from('agendamentos')
      .insert({
        tenant_id: tenantId,
        profissional_id: entrada.profissionalId,
        servico_id: entrada.servicoId,
        data_hora: new Date(entrada.dataHora).toISOString(),
        duracao_minutos: duracao,
        status: 'confirmado',
        cliente_id: opts.staff ? entrada.clienteId ?? null : null,
        cliente_nome: entrada.clienteNome,
        cliente_telefone: entrada.clienteTelefone,
        cliente_email: entrada.clienteEmail || null,
        observacoes: opts.staff ? entrada.observacoes ?? null : null,
        created_by: opts.createdBy ?? null,
        aviso_versao: opts.staff ? null : AVISO_VERSAO,
        aviso_aceito_em: opts.staff ? null : new Date().toISOString(),
      })
      .select()
      .single();
    if (error) throw rpcError(error); // 23P01 = corrida: o banco barrou a sobreposição
    return rowToCamel<Agendamento>(row);
  }

  static async update(
    tenantId: string,
    id: string,
    data: z.infer<typeof atualizaAgendamentoSchema>,
    escopoProfissionalId?: string
  ) {
    const atual = await this.getById(tenantId, id, escopoProfissionalId);
    if (!atual) return null;

    if (escopoProfissionalId && data.profissionalId && data.profissionalId !== escopoProfissionalId) {
      throw new AppError('Você só pode mexer na sua própria agenda.', 403);
    }
    if (data.profissionalId && data.profissionalId !== atual.profissionalId) {
      const { data: prof, error } = await supabase.from('profissionais').select('id').eq('id', data.profissionalId).eq('tenant_id', tenantId).eq('ativo', true).is('deleted_at', null).maybeSingle();
      if (error) throw new Error(error.message);
      if (!prof) throw new AppError('Profissional indisponível.', 422);
    }

    const mudaHorario = data.profissionalId || data.dataHora || data.duracaoMinutos;
    if (mudaHorario && (data.status ?? atual.status) !== 'cancelado') {
      const conflito = await this.checkConflict(
        tenantId,
        data.profissionalId ?? atual.profissionalId,
        data.dataHora ?? atual.dataHora,
        data.duracaoMinutos ?? atual.duracaoMinutos,
        id
      );
      if (conflito) throw new AppError('Horário conflitante para este profissional.', 409);
    }

    const { data: row, error } = await supabase
      .from('agendamentos')
      .update(dataToSnake({ ...data, dataHora: data.dataHora ? new Date(data.dataHora).toISOString() : undefined }))
      .eq('tenant_id', tenantId)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (error) throw rpcError(error);
    return row ? rowToCamel<Agendamento>(row) : null;
  }

  static async softDelete(tenantId: string, id: string, escopoProfissionalId?: string) {
    let q = supabase
      .from('agendamentos')
      .update({ deleted_at: new Date().toISOString(), status: 'cancelado' })
      .eq('tenant_id', tenantId)
      .eq('id', id);
    if (escopoProfissionalId) q = q.eq('profissional_id', escopoProfissionalId);
    const { data: row, error } = await q.select().maybeSingle();
    if (error) throw new Error(error.message);
    return row ? rowToCamel<Agendamento>(row) : null;
  }
}
