// Fila de lembretes, descadastro, limites do plano, retorno de clientes e caixa (migration 0003),
// no mesmo Postgres real em memória dos testes financeiros.
import fs from 'fs';
import path from 'path';
import type { PGlite } from '@electric-sql/pglite';
import { novoBanco, q } from './pg';

jest.setTimeout(120000);

let db: PGlite;
type Cenario = { tenant: string; user: string; prof: string; cliente: string; servico: string };
let A: Cenario;
let B: Cenario;

async function cria(slug: string, plano = 'premium'): Promise<Cenario> {
  const [t] = await q(db, `insert into tenants (nome, slug, plano_saas, data_vencimento_plano) values ($1,$1,$2, now() + interval '30 days') returning id`, [slug, plano]);
  const tenant = t.id;
  const [u] = await q(db, `insert into usuarios (tenant_id,email,senha_hash,nome,papel) values ($1,$2,'x','Dono','admin') returning id`, [tenant, `${slug}@x.com`]);
  const [p] = await q(db, `insert into profissionais (tenant_id,nome) values ($1,'Barbeiro') returning id`, [tenant]);
  const [c] = await q(db, `insert into clientes (tenant_id,nome,telefone) values ($1,'Cliente','(43) 99999-0000') returning id`, [tenant]);
  const [s] = await q(db, `insert into servicos (tenant_id,nome,preco,duracao_minutos) values ($1,'Corte',50,30) returning id`, [tenant]);
  return { tenant, user: u.id, prof: p.id, cliente: c.id, servico: s.id };
}

let hora = 0;
/** agendamento daqui a `dias` dias; cada chamada usa um horário diferente para não sobrepor */
const agendar = async (t: Cenario, dias: number, email: string | null = 'cli@example.com', status = 'confirmado', aviso: string | null = '2026-12-04') => {
  hora += 1;
  const [a] = await q(db,
    `insert into agendamentos (tenant_id,profissional_id,servico_id,data_hora,status,cliente_nome,cliente_telefone,cliente_email,aviso_versao)
     values ($1,$2,$3, now() + $4 * interval '1 day' + $5 * interval '1 hour', $6, 'Cliente', '43999990000', $7, $8) returning id`,
    [t.tenant, t.prof, t.servico, dias, hora, status, email, aviso]);
  return a.id as string;
};
const jobs = (id: string) => q(db, `select tipo, status from notificacoes where agendamento_id=$1 order by tipo, status`, [id]);
const claim = () => q(db, 'select * from claim_notificacoes(100)');

beforeAll(async () => {
  db = await novoBanco();
  A = await cria('barbearia-a');
  B = await cria('barbearia-b');
});

describe('fila de lembretes', () => {
  it('reserva sem aceite do aviso (balcão) não gera e-mail', async () => {
    expect(await jobs(await agendar(A, 40, 'cli@example.com', 'confirmado', null))).toEqual([]);
  });

  it('nenhum registro muda de barbearia', async () => {
    await expect(db.query('update clientes set tenant_id=$1 where id=$2', [B.tenant, A.cliente])).rejects.toThrow(/tenant_id/);
  });

  it('reserva com e-mail gera confirmação e lembretes de 24 h e 2 h; sem e-mail, nada', async () => {
    const id = await agendar(A, 5);
    expect((await jobs(id)).map((j) => j.tipo)).toEqual(['confirmacao', 'lembrete_24h', 'lembrete_2h']);
    expect(await jobs(await agendar(A, 6, null))).toEqual([]);
  });

  it('só entrega o que venceu, uma única vez, e conclui', async () => {
    await db.exec('delete from notificacoes');
    const id = await agendar(A, 7);
    const pegos = await claim();
    expect(pegos.map((p) => p.tipo)).toEqual(['confirmacao']);
    expect(pegos[0]).toMatchObject({ agendamento_id: id, barbearia: 'barbearia-a', servico: 'Corte' });
    expect(await claim()).toEqual([]); // travado
    await db.query('select concluir_notificacao($1,true,false,null)', [pegos[0].id]);
    const [n] = await q(db, 'select status from notificacoes where id=$1', [pegos[0].id]);
    expect(n.status).toBe('enviada');
  });

  it('falha temporária volta para a fila com atraso; definitiva marca falhou', async () => {
    await db.exec('delete from notificacoes');
    await agendar(A, 8);
    const [p] = await claim();
    await db.query(`select concluir_notificacao($1,false,false,'429')`, [p.id]);
    const [n] = await q(db, 'select status, agendar_para > now() as depois from notificacoes where id=$1', [p.id]);
    expect(n).toEqual({ status: 'pendente', depois: true });
    await db.query('update notificacoes set agendar_para = now() where id=$1', [p.id]);
    await claim();
    await db.query(`select concluir_notificacao($1,false,true,'422')`, [p.id]);
    expect((await q(db, 'select status from notificacoes where id=$1', [p.id]))[0].status).toBe('falhou');
  });

  it('cancelar descarta os lembretes e avisa o cancelamento', async () => {
    const id = await agendar(A, 9);
    await db.query(`update agendamentos set status='cancelado' where id=$1`, [id]);
    const lista = await jobs(id);
    expect(lista.filter((j) => j.status === 'pendente').map((j) => j.tipo)).toEqual(['cancelamento']);
    expect(lista.filter((j) => j.status === 'ignorada')).toHaveLength(3);
  });

  it('remarcar gera nova leva e descarta a antiga', async () => {
    const id = await agendar(A, 10);
    await db.query(`update agendamentos set data_hora = data_hora + interval '3 days' where id=$1`, [id]);
    const lista = await jobs(id);
    expect(lista.filter((j) => j.status === 'pendente')).toHaveLength(3);
    expect(lista.filter((j) => j.status === 'ignorada')).toHaveLength(3);
  });

  it('descadastrado e barbearia suspensa não recebem', async () => {
    await db.exec('delete from notificacoes');
    await db.query(`insert into notificacoes_optout (tenant_id,email) values ($1,'sai@example.com')`, [A.tenant]);
    await agendar(A, 11, 'SAI@example.com');
    await db.query(`update tenants set status='inativo' where id=$1`, [B.tenant]);
    await agendar(B, 11);
    expect(await claim()).toEqual([]);
    await db.query(`update tenants set status='ativo' where id=$1`, [B.tenant]);
  });

  it('o descadastro vale só para a barbearia em que foi pedido', async () => {
    await db.exec('delete from notificacoes');
    await agendar(B, 12, 'sai@example.com');
    expect(await claim()).toHaveLength(1);
  });
});

describe('limites do plano', () => {
  it('Start: terceiro profissional é recusado; arquivar um libera a vaga', async () => {
    const s = await cria('barbearia-start', 'start');
    await db.query(`insert into profissionais (tenant_id,nome) values ($1,'Dois')`, [s.tenant]);
    await expect(db.query(`insert into profissionais (tenant_id,nome) values ($1,'Três')`, [s.tenant])).rejects.toThrow(/APP:Limite de profissionais/);
    await db.query(`update profissionais set deleted_at=now() where id=$1`, [s.prof]);
    await db.query(`insert into profissionais (tenant_id,nome) values ($1,'Três')`, [s.tenant]);
    // restaurar o arquivado voltaria a estourar o limite
    await expect(db.query(`update profissionais set deleted_at=null where id=$1`, [s.prof])).rejects.toThrow(/APP:Limite/);
  });

  it('editar quem já existe continua permitido mesmo acima do limite (downgrade)', async () => {
    const s = await cria('barbearia-down');
    for (const n of ['2', '3', '4']) await db.query(`insert into profissionais (tenant_id,nome) values ($1,$2)`, [s.tenant, n]);
    await db.query(`update tenants set plano_saas='start' where id=$1`, [s.tenant]);
    await db.query(`update profissionais set nome='Novo nome' where id=$1`, [s.prof]);
    await expect(db.query(`insert into profissionais (tenant_id,nome) values ($1,'5')`, [s.tenant])).rejects.toThrow(/APP:Limite/);
  });
});

describe('retorno de clientes', () => {
  it('conta visitas por cliente ou telefone, com ciclo médio, sem misturar barbearias', async () => {
    const c = await cria('barbearia-retorno');
    for (const dia of ['2026-01-05', '2026-01-26', '2026-02-16']) {
      await db.query(
        `insert into agendamentos (tenant_id,profissional_id,servico_id,data_hora,status,cliente_nome,cliente_telefone)
         values ($1,$2,$3,$4,'concluido','Cliente','43999990000')`,
        [c.tenant, c.prof, c.servico, `${dia}T15:00:00Z`]);
    }
    await agendar(B, -30, null, 'concluido'); // mesmo telefone, outra barbearia
    const r = await q(db, 'select cliente_id, atendimentos, ciclo_dias from resumo_clientes($1)', [c.tenant]);
    expect(r).toEqual([{ cliente_id: c.cliente, atendimentos: 3, ciclo_dias: 21 }]);
  });
});

describe('caixa', () => {
  const resumo = async (t: string, id: string) => (await q(db, 'select resumo_caixa($1,$2) as r', [t, id]))[0].r;
  let C: Cenario;
  let caixa: string;
  beforeAll(async () => {
    C = await cria('barbearia-caixa');
  });

  it('abre um por vez; esperado soma dinheiro e suprimento e desconta sangria e estorno', async () => {
    caixa = (await q(db, 'select abrir_caixa($1,$2,10000) as id', [C.tenant, C.user]))[0].id;
    await expect(db.query('select abrir_caixa($1,$2,0)', [C.tenant, C.user])).rejects.toThrow(/Já existe um caixa aberto/);
    const item = JSON.stringify([{ tipo: 'servico', itemId: C.servico, quantidade: 1 }]);
    const fechar = (forma: string) => q(db, 'select fechar_comanda($1,$2,$3,null,null,$4::jsonb,0,100,$5::jsonb) as id', [C.tenant, C.user, C.prof, JSON.stringify([{ forma }]), item]);
    await fechar('dinheiro');
    const [estornada] = await fechar('dinheiro');
    await fechar('pix');
    await db.query(`select estornar_comanda($1,$2,$3,'engano')`, [C.tenant, estornada.id, C.user]);
    await db.query(`select lancar_caixa($1,$2,'suprimento',2000,'troco')`, [C.tenant, C.user]);
    await db.query(`select lancar_caixa($1,$2,'sangria',1000,'depósito')`, [C.tenant, C.user]);
    const r = await resumo(C.tenant, caixa);
    expect(r).toMatchObject({ vendasDinheiroCentavos: 10000, estornosDinheiroCentavos: 5000, esperadoCentavos: 16000 });
    expect(r.porForma).toEqual({ dinheiro: 5000, pix: 5000 });
  });

  it('pagamento dividido: só a parte em dinheiro entra no esperado do caixa', async () => {
    const item = JSON.stringify([{ tipo: 'servico', itemId: C.servico, quantidade: 1 }]);
    const antes = await resumo(C.tenant, caixa);
    await q(db, 'select fechar_comanda($1,$2,$3,null,null,$4::jsonb,0,100,$5::jsonb) as id', [
      C.tenant, C.user, C.prof, JSON.stringify([{ forma: 'pix', valorCentavos: 3000 }, { forma: 'dinheiro' }]), item]);
    const depois = await resumo(C.tenant, caixa);
    expect(depois.vendasDinheiroCentavos - antes.vendasDinheiroCentavos).toBe(2000);
    expect(depois.esperadoCentavos - antes.esperadoCentavos).toBe(2000);
    expect(depois.porForma.pix - antes.porForma.pix).toBe(3000);
  });

  it('não deixa sair mais dinheiro do que há', async () => {
    await expect(db.query(`select lancar_caixa($1,$2,'despesa',999999,'aluguel')`, [C.tenant, C.user])).rejects.toThrow(/dinheiro suficiente/);
  });

  it('outra barbearia não lê nem fecha este caixa', async () => {
    await expect(resumo(B.tenant, caixa)).rejects.toThrow(/Caixa não encontrado/);
    await expect(db.query('select fechar_caixa($1,$2,0,null)', [B.tenant, B.user])).rejects.toThrow(/Não há caixa aberto/);
    await expect(db.query(`select lancar_caixa($1,$2,'suprimento',100,'troco')`, [B.tenant, B.user])).rejects.toThrow(/Abra o caixa/);
  });

  it('diferença exige observação; fechado e movimentos são imutáveis', async () => {
    await expect(db.query('select fechar_caixa($1,$2,15900,null)', [C.tenant, C.user])).rejects.toThrow(/Explique a diferença/);
    await db.query(`select fechar_caixa($1,$2,15900,'faltou troco')`, [C.tenant, C.user]);
    const [k] = await q(db, 'select esperado_centavos, diferenca_centavos from caixas where id=$1', [caixa]);
    expect([Number(k.esperado_centavos), Number(k.diferenca_centavos)]).toEqual([18000, -2100]);
    await expect(db.query('update caixas set contado_centavos=1 where id=$1', [caixa])).rejects.toThrow(/imutável|não pode ser alterado/);
    await expect(db.query('update caixa_movimentos set valor_centavos=1')).rejects.toThrow(/não pode ser alterado/);
    await expect(db.query('delete from caixa_movimentos where caixa_id=$1', [caixa])).rejects.toThrow(/não pode ser apagado/);
    await expect(db.query('delete from caixas where id=$1', [caixa])).rejects.toThrow(/não pode ser apagado/);
  });
});

describe('purga de notificações (0006)', () => {
  const total = async () => Number((await q(db, 'select count(*) n from notificacoes'))[0].n);
  it('apaga só encerradas de agendamento antigo; mantém pendente, recente e futuro', async () => {
    await db.exec('delete from notificacoes');
    const novo = async (dias: number, status: string) => {
      const id = await agendar(A, 300 + dias); // futuro distante => trigger enfileira
      await db.exec(`delete from notificacoes where agendamento_id='${id}'`);
      // move o agendamento para o passado sem acionar o trigger de fila
      await db.exec(`alter table agendamentos disable trigger agendamento_notifica`);
      await db.query(`update agendamentos set data_hora = now() - $1 * interval '1 day' - $3 * interval '1 hour' where id=$2`, [dias, id, hora]);
      await db.exec(`alter table agendamentos enable trigger agendamento_notifica`);
      await db.query(
        `insert into notificacoes (tenant_id,agendamento_id,tipo,agendar_para,status,dedupe_key) values ($1,$2,'confirmacao',now(),$3,$4)`,
        [A.tenant, id, status, `purga:${id}`]);
      return id;
    };
    await novo(120, 'enviada');
    await novo(120, 'falhou');
    await novo(120, 'ignorada');
    const pendente = await novo(120, 'pendente');
    const recente = await novo(10, 'enviada');
    const futuro = await agendar(A, 200);
    await db.query(`update notificacoes set status='enviada' where agendamento_id=$1`, [futuro]);
    const antes = await total();
    expect(Number((await q(db, 'select purgar_notificacoes(90) n'))[0].n)).toBe(3);
    expect(await total()).toBe(antes - 3);
    expect((await q(db, 'select 1 from notificacoes where agendamento_id=$1', [pendente])).length).toBe(1);
    expect((await q(db, 'select 1 from notificacoes where agendamento_id=$1', [recente])).length).toBe(1);
    expect((await q(db, 'select 1 from notificacoes where agendamento_id=$1', [futuro])).length).toBeGreaterThan(0);
  });
  it('não apaga o registro de descadastro e recusa prazo menor que 30 dias', async () => {
    await db.query(`insert into notificacoes_optout (tenant_id,email) values ($1,'x@y.com') on conflict do nothing`, [A.tenant]);
    await q(db, 'select purgar_notificacoes(90)');
    expect((await q(db, `select 1 from notificacoes_optout where email='x@y.com'`)).length).toBe(1);
    await expect(db.query('select purgar_notificacoes(5)')).rejects.toThrow(/mínimo é 30 dias/);
  });
  it('0006 pode ser aplicada de novo (idempotente)', async () => {
    const sql = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'supabase', 'migrations', '0006_purga_notificacoes.sql'), 'utf8');
    await db.exec(sql);
  });
});

describe('migrations', () => {
  it('0005 pode ser aplicada de novo sobre o schema consolidado (idempotente)', async () => {
    const sql = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'supabase', 'migrations', '0005_comanda_pagamentos.sql'), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
  });
});

describe('migration 0003', () => {
  it('pode ser aplicada de novo sobre o schema consolidado (idempotente)', async () => {
    const sql = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'supabase', 'migrations', '0003_lembretes_privacidade_limites_caixa.sql'), 'utf8');
    await db.exec(sql);
  });
});
