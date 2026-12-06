// Testa as regras de dinheiro e o isolamento entre barbearias num Postgres real (PGlite),
// com o mesmo schema de produção. O backend usa service_role (ignora RLS): estas funções
// são a última barreira, então cada uma é chamada com ids de OUTRO tenant.
import type { PGlite } from '@electric-sql/pglite';
import { novoBanco, q } from './pg';

jest.setTimeout(120000);

let db: PGlite;
type Cenario = { tenant: string; user: string; prof: string; cliente: string; servico: string; produto: string };
let A: Cenario;
let B: Cenario;

async function cria(slug: string): Promise<Cenario> {
  const [t] = await q(db, `insert into tenants (nome, slug, data_vencimento_plano) values ($1,$1, now() + interval '30 days') returning id`, [slug]);
  const tenant = t.id;
  const [u] = await q(db, `insert into usuarios (tenant_id,email,senha_hash,nome,papel) values ($1,$2,'x','Dono','admin') returning id`, [tenant, `${slug}@x.com`]);
  const [p] = await q(db, `insert into profissionais (tenant_id,nome) values ($1,'Barbeiro') returning id`, [tenant]);
  const [c] = await q(db, `insert into clientes (tenant_id,nome,telefone) values ($1,'Cliente','43999990000') returning id`, [tenant]);
  // serviço com 40% de comissão, preço 50,00
  const [s] = await q(db, `insert into servicos (tenant_id,nome,preco,duracao_minutos,comissao_percentual) values ($1,'Corte',50,30,40) returning id`, [tenant]);
  // produto 30,00 com estoque 5, sem comissão própria
  const [pr] = await q(db, `insert into produtos (tenant_id,nome,categoria,preco,custo,quantidade) values ($1,'Pomada','Cabelo',30,10,5) returning id`, [tenant]);
  return { tenant, user: u.id, prof: p.id, cliente: c.id, servico: s.id, produto: pr.id };
}

type Opts = Partial<{ prof: string; cliente: string | null; agend: string | null; forma: string; pags: any[]; desc: number; max: number; itens: any[] }>;
const fechar = (t: Cenario, o: Opts = {}) =>
  db.query('select fechar_comanda($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb) as id', [
    t.tenant, t.user, o.prof ?? t.prof, o.cliente === undefined ? null : o.cliente, o.agend ?? null,
    JSON.stringify(o.pags ?? [{ forma: o.forma ?? 'pix' }]), o.desc ?? 0, o.max ?? 100,
    JSON.stringify(o.itens ?? [{ tipo: 'servico', itemId: t.servico, quantidade: 1 }]),
  ]);
const idDe = (r: any) => r.rows[0].id as string;
const estoque = async (t: Cenario) => (await q(db, 'select quantidade from produtos where id=$1', [t.produto]))[0].quantidade;

beforeAll(async () => {
  db = await novoBanco();
  A = await cria('barbearia-a');
  B = await cria('barbearia-b');
});

describe('fechar_comanda', () => {
  it('calcula preço, total e comissão a partir do catálogo (40% de 50,00 = 20,00)', async () => {
    const id = idDe(await fechar(A));
    const [c] = await q(db, 'select total from comandas where id=$1', [id]);
    expect(Number(c.total)).toBe(50);
    const [k] = await q(db, 'select valor, percentual, tipo, status from comissoes where comanda_id=$1', [id]);
    expect(Number(k.valor)).toBe(20);
    expect(Number(k.percentual)).toBe(40);
    expect(k.tipo).toBe('comissao');
    expect(k.status).toBe('pendente');
  });

  it('serviço sem percentual usa o padrão do tenant (50%); produto sem percentual paga 0', async () => {
    const [s] = await q(db, `insert into servicos (tenant_id,nome,preco) values ($1,'Barba',20) returning id`, [A.tenant]);
    const id = idDe(await fechar(A, { itens: [{ tipo: 'servico', itemId: s.id, quantidade: 1 }, { tipo: 'produto', itemId: A.produto, quantidade: 1 }] }));
    const [k] = await q(db, 'select valor from comissoes where comanda_id=$1', [id]);
    expect(Number(k.valor)).toBe(10); // 50% de 20; produto não comissiona
  });

  it('desconto é rateado entre os itens antes da comissão', async () => {
    const id = idDe(await fechar(A, { desc: 10, itens: [{ tipo: 'servico', itemId: A.servico, quantidade: 2 }] })); // 100 - 10 = 90
    const [c] = await q(db, 'select total from comandas where id=$1', [id]);
    expect(Number(c.total)).toBe(90);
    const [k] = await q(db, 'select valor from comissoes where comanda_id=$1', [id]);
    expect(Number(k.valor)).toBe(36); // 40% de 90
  });

  it('baixa o estoque e registra a movimentação; recusa quando não há saldo', async () => {
    const antes = await estoque(A);
    const id = idDe(await fechar(A, { itens: [{ tipo: 'produto', itemId: A.produto, quantidade: 2 }] }));
    expect(await estoque(A)).toBe(antes - 2);
    const mov = await q(db, `select tipo, quantidade from movimentacoes_estoque where comanda_id=$1`, [id]);
    expect(mov).toEqual([{ tipo: 'venda', quantidade: -2 }]);

    await expect(fechar(A, { itens: [{ tipo: 'produto', itemId: A.produto, quantidade: 99 }] })).rejects.toThrow(/APP:Estoque insuficiente/);
    expect(await estoque(A)).toBe(antes - 2); // a tentativa falha não gravou nada
  });

  it('é tudo ou nada: item inválido não deixa comanda nem baixa de estoque para trás', async () => {
    const antes = await estoque(A);
    const comandas = (await q(db, 'select count(*)::int n from comandas'))[0].n;
    await expect(
      fechar(A, { itens: [{ tipo: 'produto', itemId: A.produto, quantidade: 1 }, { tipo: 'servico', itemId: B.servico, quantidade: 1 }] })
    ).rejects.toThrow(/APP:Serviço inválido/);
    expect(await estoque(A)).toBe(antes);
    expect((await q(db, 'select count(*)::int n from comandas'))[0].n).toBe(comandas);
  });

  it('desconto acima do teto do papel ou maior que a comanda é recusado', async () => {
    await expect(fechar(A, { desc: 11, max: 20 })).rejects.toThrow(/limite permitido/); // 11 > 20% de 50
    await expect(fechar(A, { desc: 60, max: 100 })).rejects.toThrow(/maior que o valor/);
    await expect(fechar(A, { desc: -1 })).rejects.toThrow(/Desconto inválido/);
  });

  it('cliente do clube não paga serviço e o produto continua cobrado', async () => {
    const [pl] = await q(db, `insert into planos_fidelidade (tenant_id,nome,descricao,preco_mensal) values ($1,'Clube','d',90) returning id`, [A.tenant]);
    await q(db, `insert into assinaturas_fidelidade (tenant_id,cliente_id,plano_fidelidade_id) values ($1,$2,$3)`, [A.tenant, A.cliente, pl.id]);
    const id = idDe(await fechar(A, { cliente: A.cliente, itens: [{ tipo: 'servico', itemId: A.servico, quantidade: 1 }, { tipo: 'produto', itemId: A.produto, quantidade: 1 }] }));
    const [c] = await q(db, 'select total, desconto from comandas where id=$1', [id]);
    expect(Number(c.total)).toBe(30);
    expect(Number(c.desconto)).toBe(50);
    await q(db, `update assinaturas_fidelidade set status='cancelado' where tenant_id=$1`, [A.tenant]);
  });

  it('um agendamento só pode ter uma comanda e passa a concluído', async () => {
    const [ag] = await q(db, `insert into agendamentos (tenant_id,profissional_id,servico_id,data_hora,duracao_minutos,cliente_nome,cliente_telefone)
      values ($1,$2,$3,'2031-03-01T10:00:00-03:00',30,'Fulano','43999990000') returning id`, [A.tenant, A.prof, A.servico]);
    await fechar(A, { agend: ag.id });
    expect((await q(db, 'select status from agendamentos where id=$1', [ag.id]))[0].status).toBe('concluido');
    await expect(fechar(A, { agend: ag.id })).rejects.toThrow(/já tem comanda/);
  });
});

describe('isolamento entre barbearias (ids de outro tenant)', () => {
  it('não aceita profissional, cliente, serviço, produto ou agendamento de outra barbearia', async () => {
    await expect(fechar(A, { prof: B.prof })).rejects.toThrow(/Profissional inválido/);
    await expect(fechar(A, { cliente: B.cliente })).rejects.toThrow(/Cliente inválido/);
    await expect(fechar(A, { itens: [{ tipo: 'servico', itemId: B.servico, quantidade: 1 }] })).rejects.toThrow(/Serviço inválido/);
    await expect(fechar(A, { itens: [{ tipo: 'produto', itemId: B.produto, quantidade: 1 }] })).rejects.toThrow(/Produto inválido/);
    const [agB] = await q(db, `insert into agendamentos (tenant_id,profissional_id,servico_id,data_hora,duracao_minutos,cliente_nome,cliente_telefone)
      values ($1,$2,$3,'2031-03-02T10:00:00-03:00',30,'X','43999990000') returning id`, [B.tenant, B.prof, B.servico]);
    await expect(fechar(A, { agend: agB.id })).rejects.toThrow(/Agendamento inválido/);
    expect((await q(db, `select status from agendamentos where id=$1`, [agB.id]))[0].status).toBe('confirmado');
  });

  it('não estorna comanda de outra barbearia nem mexe no estoque dela', async () => {
    const idB = idDe(await fechar(B, { itens: [{ tipo: 'produto', itemId: B.produto, quantidade: 1 }] }));
    const estB = await estoque(B);
    await expect(db.query('select estornar_comanda($1,$2,$3,$4)', [A.tenant, idB, A.user, 'tentativa indevida'])).rejects.toThrow(/Comanda não encontrada/);
    expect(await estoque(B)).toBe(estB);
    expect((await q(db, 'select estornada_em from comandas where id=$1', [idB]))[0].estornada_em).toBeNull();
  });

  it('movimentar_estoque não altera produto de outra barbearia e não deixa saldo negativo', async () => {
    const estB = await estoque(B);
    await expect(db.query(`select movimentar_estoque($1,$2,10,'entrada','x',$3)`, [A.tenant, B.produto, A.user])).rejects.toThrow(/não encontrado/);
    expect(await estoque(B)).toBe(estB);
    await expect(db.query(`select movimentar_estoque($1,$2,-9999,'ajuste','x',$3)`, [A.tenant, A.produto, A.user])).rejects.toThrow(/negativo/);
  });
});

describe('estornar_comanda', () => {
  it('devolve o estoque, lança comissão negativa e não permite estornar duas vezes', async () => {
    const antes = await estoque(A);
    const id = idDe(await fechar(A, { itens: [{ tipo: 'servico', itemId: A.servico, quantidade: 1 }, { tipo: 'produto', itemId: A.produto, quantidade: 1 }] }));
    expect(await estoque(A)).toBe(antes - 1);

    await expect(db.query('select estornar_comanda($1,$2,$3,$4)', [A.tenant, id, A.user, ' '])).rejects.toThrow(/motivo/);
    await db.query('select estornar_comanda($1,$2,$3,$4)', [A.tenant, id, A.user, 'Cobrança em duplicidade']);

    expect(await estoque(A)).toBe(antes);
    const ks = await q(db, 'select tipo, valor from comissoes where comanda_id=$1 order by tipo', [id]);
    expect(ks.map((k) => [k.tipo, Number(k.valor)])).toEqual([['comissao', 20], ['estorno', -20]]);
    const [c] = await q(db, 'select estornada_em, estorno_motivo from comandas where id=$1', [id]);
    expect(c.estornada_em).not.toBeNull();
    expect(c.estorno_motivo).toBe('Cobrança em duplicidade');

    await expect(db.query('select estornar_comanda($1,$2,$3,$4)', [A.tenant, id, A.user, 'de novo'])).rejects.toThrow(/já estornada/);
  });
});

describe('pagamentos divididos e centavos', () => {
  const pags = (id: string) => q(db, 'select forma, valor_centavos from comanda_pagamentos where comanda_id=$1 order by valor_centavos', [id]);
  it('um meio só grava o total cheio em centavos e na comanda', async () => {
    const id = idDe(await fechar(A, { forma: 'dinheiro' }));
    expect((await pags(id)).map((x: any) => [x.forma, Number(x.valor_centavos)])).toEqual([['dinheiro', 5000]]);
    const [c] = await q(db, 'select forma_pagamento, total_centavos, desconto_centavos from comandas where id=$1', [id]);
    expect([c.forma_pagamento, Number(c.total_centavos), Number(c.desconto_centavos)]).toEqual(['dinheiro', 5000, 0]);
  });
  it('divide em dois meios: o item sem valor recebe o restante; comanda vira "misto"', async () => {
    const id = idDe(await fechar(A, { pags: [{ forma: 'pix', valorCentavos: 3000 }, { forma: 'dinheiro' }] }));
    const r = (await pags(id)).map((x: any) => [x.forma, Number(x.valor_centavos)]);
    expect(r).toEqual([['dinheiro', 2000], ['pix', 3000]]);
    const [c] = await q(db, 'select forma_pagamento from comandas where id=$1', [id]);
    expect(c.forma_pagamento).toBe('misto');
  });
  it('sem item "sem valor", a soma tem que fechar o total exato', async () => {
    const id = idDe(await fechar(A, { pags: [{ forma: 'pix', valorCentavos: 2000 }, { forma: 'dinheiro', valorCentavos: 3000 }] }));
    expect((await pags(id)).length).toBe(2);
    await expect(fechar(A, { pags: [{ forma: 'pix', valorCentavos: 2000 }, { forma: 'dinheiro', valorCentavos: 2999 }] })).rejects.toThrow(/somam 4999 centavos/);
  });
  it('recusa valor acima do total, dois itens sem valor, forma inválida e lista vazia', async () => {
    await expect(fechar(A, { pags: [{ forma: 'pix', valorCentavos: 5000 }, { forma: 'dinheiro' }] })).rejects.toThrow(/passam do total/);
    await expect(fechar(A, { pags: [{ forma: 'pix' }, { forma: 'dinheiro' }] })).rejects.toThrow(/Só um pagamento/);
    await expect(fechar(A, { pags: [{ forma: 'fiado' }] })).rejects.toThrow(/Forma de pagamento inválida/);
    await expect(fechar(A, { pags: [] })).rejects.toThrow(/Informe a forma de pagamento/);
    await expect(fechar(A, { pags: [{ forma: 'pix', valorCentavos: -5 }, { forma: 'dinheiro' }] })).rejects.toThrow(/Valor de pagamento inválido/);
  });
  it('falha atômica: pagamento recusado não deixa comanda nem baixa de estoque', async () => {
    const antes = Number((await q(db, 'select count(*) n from comandas where tenant_id=$1', [A.tenant]))[0].n);
    const est = await estoque(A);
    await expect(fechar(A, { itens: [{ tipo: 'produto', itemId: A.produto, quantidade: 1 }], pags: [{ forma: 'pix', valorCentavos: 1 }] })).rejects.toThrow(/somam/);
    expect(Number((await q(db, 'select count(*) n from comandas where tenant_id=$1', [A.tenant]))[0].n)).toBe(antes);
    expect(await estoque(A)).toBe(est);
  });
  it('pagamento é insert-only', async () => {
    const id = idDe(await fechar(A));
    await expect(db.query('update comanda_pagamentos set valor_centavos=1 where comanda_id=$1', [id])).rejects.toThrow(/insert-only/);
    await expect(db.query('delete from comanda_pagamentos where comanda_id=$1', [id])).rejects.toThrow(/não pode ser apagado/);
  });
  it('comanda de outro tenant não aparece em pagamentos do tenant A', async () => {
    const idB = idDe(await fechar(B));
    const r = await q(db, 'select 1 from comanda_pagamentos where comanda_id=$1 and tenant_id=$2', [idB, A.tenant]);
    expect(r).toEqual([]);
  });
});

describe('imutabilidade (vale até para a service_role)', () => {
  let comanda: string;
  beforeAll(async () => {
    comanda = idDe(await fechar(A));
  });
  it('comanda fechada não muda total, desconto nem some', async () => {
    await expect(db.query('update comandas set total=1 where id=$1', [comanda])).rejects.toThrow(/não pode ser alterada/);
    await expect(db.query('update comandas set desconto=1 where id=$1', [comanda])).rejects.toThrow(/não pode ser alterada/);
    await expect(db.query(`update comandas set deleted_at=now() where id=$1`, [comanda])).rejects.toThrow(/não pode ser alterada/);
  });
  it('itens de comanda não mudam', async () => {
    await expect(db.query('update comanda_itens set preco_unitario=1 where comanda_id=$1', [comanda])).rejects.toThrow(/não podem ser alterados/);
  });
  it('comissão só muda de pendente para paga, e não volta', async () => {
    await expect(db.query('update comissoes set valor=999 where comanda_id=$1', [comanda])).rejects.toThrow(/insert-only/);
    await db.query(`update comissoes set status='paga' where comanda_id=$1`, [comanda]);
    await expect(db.query(`update comissoes set status='pendente' where comanda_id=$1`, [comanda])).rejects.toThrow(/não pode voltar/);
  });
  it('dinheiro não se apaga (comanda, itens, comissão)', async () => {
    await expect(db.query('delete from comissoes where comanda_id=$1', [comanda])).rejects.toThrow(/não pode ser apagado/);
    await expect(db.query('delete from comanda_itens where comanda_id=$1', [comanda])).rejects.toThrow(/não pode ser apagado/);
    await expect(db.query('delete from comandas where id=$1', [comanda])).rejects.toThrow(/não pode ser apagado/);  });
  it('comissão de estorno não pode ser positiva e não duplica por comanda', async () => {
    await expect(
      db.query(`insert into comissoes (tenant_id,comanda_id,profissional_id,valor,percentual,tipo) values ($1,$2,$3,5,10,'estorno')`, [A.tenant, comanda, A.prof])
    ).rejects.toThrow();
    await expect(
      db.query(`insert into comissoes (tenant_id,comanda_id,profissional_id,valor,percentual,tipo) values ($1,$2,$3,5,10,'comissao')`, [A.tenant, comanda, A.prof])
    ).rejects.toThrow();
  });
});

describe('anti-sobreposição de agendamentos', () => {
  const ag = (t: Cenario, prof: string, inicio: string, dur: number, status = 'confirmado') =>
    db.query(
      `insert into agendamentos (tenant_id,profissional_id,servico_id,data_hora,duracao_minutos,status,cliente_nome,cliente_telefone)
       values ($1,$2,$3,$4,$5,$6,'X','43999990000')`,
      [t.tenant, prof, t.servico, inicio, dur, status]
    );

  it('barra horários que se cruzam para o mesmo barbeiro, mesmo com início diferente', async () => {
    await ag(A, A.prof, '2032-05-10T10:00:00-03:00', 30);
    await expect(ag(A, A.prof, '2032-05-10T10:15:00-03:00', 30)).rejects.toThrow(/exclusion|conflict/i);
    await expect(ag(A, A.prof, '2032-05-10T09:45:00-03:00', 30)).rejects.toThrow(/exclusion|conflict/i);
  });
  it('permite horário colado, outro barbeiro e outra barbearia', async () => {
    await ag(A, A.prof, '2032-05-10T10:30:00-03:00', 30);
    const [p2] = await q(db, `insert into profissionais (tenant_id,nome) values ($1,'Outro') returning id`, [A.tenant]);
    await ag(A, p2.id, '2032-05-10T10:00:00-03:00', 30);
    await ag(B, B.prof, '2032-05-10T10:00:00-03:00', 30);
  });
  it('agendamento cancelado não ocupa o horário', async () => {
    await ag(A, A.prof, '2032-05-11T10:00:00-03:00', 30, 'cancelado');
    await ag(A, A.prof, '2032-05-11T10:00:00-03:00', 30);
  });
});
