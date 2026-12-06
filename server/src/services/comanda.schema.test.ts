import { novaComandaSchema, estornoSchema } from './comandaService';
import { novoAgendamentoSchema, atualizaAgendamentoSchema } from './agendamentoService';

const uuid = '123e4567-e89b-42d3-a456-426614174000';

describe('novaComandaSchema', () => {
  const base = { profissionalId: uuid, formaPagamento: 'pix', itens: [{ tipo: 'servico', itemId: uuid, quantidade: 1 }] };
  it('descarta total, preço e comissão enviados pelo cliente', () => {
    const r: any = novaComandaSchema.parse({ ...base, total: 0.01, tenantId: 'x', itens: [{ tipo: 'servico', itemId: uuid, quantidade: 1, precoUnitario: 0.01 }] });
    expect(r.total).toBeUndefined();
    expect(r.tenantId).toBeUndefined();
    expect(r.itens[0].precoUnitario).toBeUndefined();
  });
  it('recusa comanda vazia, quantidade inválida e desconto negativo', () => {
    expect(() => novaComandaSchema.parse({ ...base, itens: [] })).toThrow();
    expect(() => novaComandaSchema.parse({ ...base, itens: [{ tipo: 'produto', itemId: uuid, quantidade: 0 }] })).toThrow();
    expect(() => novaComandaSchema.parse({ ...base, desconto: -5 })).toThrow();
  });
  it('aceita pagamento dividido, mas exige alguma forma de pagamento e limita a 4 meios', () => {
    const { formaPagamento: _f, ...semForma } = base;
    expect(() => novaComandaSchema.parse(semForma)).toThrow();
    const ok: any = novaComandaSchema.parse({ ...semForma, pagamentos: [{ forma: 'pix', valorCentavos: 3000 }, { forma: 'dinheiro' }] });
    expect(ok.pagamentos).toHaveLength(2);
    expect(() => novaComandaSchema.parse({ ...semForma, pagamentos: [{ forma: 'fiado' }] })).toThrow();
    expect(() => novaComandaSchema.parse({ ...semForma, pagamentos: [{ forma: 'pix', valorCentavos: 10.5 }] })).toThrow();
    expect(() => novaComandaSchema.parse({ ...semForma, pagamentos: Array(5).fill({ forma: 'pix' }) })).toThrow();
  });
  it('estorno exige motivo', () => {
    expect(() => estornoSchema.parse({ motivo: ' ' })).toThrow();
    expect(estornoSchema.parse({ motivo: 'Cobrança em duplicidade' }).motivo).toBe('Cobrança em duplicidade');
  });
});

describe('novoAgendamentoSchema', () => {
  const base = { profissionalId: uuid, servicoId: uuid, dataHora: '2030-01-01T13:00:00.000Z', clienteNome: 'João', clienteTelefone: '(43) 99999-1234' };
  it('normaliza telefone e ignora status/duração/tenant do corpo', () => {
    const r: any = novoAgendamentoSchema.parse({ ...base, status: 'concluido', duracaoMinutos: 1, tenantId: 'x' });
    expect(r.clienteTelefone).toBe('43999991234');
    expect(r.status).toBeUndefined();
    expect(r.duracaoMinutos).toBeUndefined();
    expect(r.tenantId).toBeUndefined();
  });
  it('aceita +55 e recusa telefone curto e honeypot preenchido', () => {
    expect((novoAgendamentoSchema.parse({ ...base, clienteTelefone: '+55 43 99999-1234' }) as any).clienteTelefone).toBe('43999991234');
    expect(() => novoAgendamentoSchema.parse({ ...base, clienteTelefone: '1234' })).toThrow();
    expect(() => novoAgendamentoSchema.parse({ ...base, website: 'http://spam' })).toThrow();
  });
  it('atualização não deixa trocar tenant nem criador', () => {
    const r: any = atualizaAgendamentoSchema.parse({ status: 'cancelado', tenantId: 'x', createdBy: 'y' });
    expect(r).toEqual({ status: 'cancelado' });
  });
});
