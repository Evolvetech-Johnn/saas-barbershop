import { assinarLink, verificarLink } from './links';
import { montarEmail } from './mensagens';
import { enviarEmail } from './email';
import { limparUrl } from './logs';
import { gerarSenhaTemporaria } from './senhaTemporaria';
import { requireCronSecret } from '../middlewares/cronMiddleware';

const alvo = { tenantId: '11111111-1111-4111-8111-111111111111', agendamentoId: '22222222-2222-4222-8222-222222222222' };

describe('links assinados', () => {
  it('ida e volta; tipo errado, adulteração e lixo são recusados', () => {
    const t = assinarLink('reserva', alvo);
    expect(verificarLink('reserva', t)).toEqual(alvo);
    expect(verificarLink('descadastro', t)).toBeNull();
    expect(verificarLink('reserva', t.slice(0, -4) + (t.endsWith('aaaa') ? 'bbbb' : 'aaaa'))).toBeNull();
    const outro = Buffer.from(`reserva.${alvo.agendamentoId}.${alvo.tenantId}`).toString('base64url');
    expect(verificarLink('reserva', `${outro}.${t.split('.')[1]}`)).toBeNull();
    for (const ruim of [undefined, 1, '', 'a.b.c', 'x'.repeat(500)]) expect(verificarLink('reserva', ruim)).toBeNull();
  });
});

describe('e-mail', () => {
  const job = { ...alvo, id: 'j1', tipo: 'confirmacao' as const, clienteNome: '<b>Zé</b>', clienteEmail: 'ze@example.com', dataHora: '2026-12-10T18:00:00Z', barbearia: 'Classic', profissional: 'Ana', servico: 'Corte' };

  it('escapa HTML, usa horário de Brasília e não põe e-mail em link', () => {
    const m = montarEmail(job, { FRONTEND_URL: 'https://app.example', API_PUBLIC_URL: 'https://api.example' });
    expect(m.html).not.toContain('<b>');
    expect(m.texto).toContain('15:00');
    expect(m.texto).toContain('https://app.example/#/reserva/');
    expect(m.descadastroUrl).toContain('https://api.example/api/publico/descadastro?t=');
    expect(m.descadastroUrl).not.toContain('example.com');
  });

  it('4xx é definitivo; 429, 5xx e rede repetem', async () => {
    const com = (status: number) => enviarEmail(montarEmail(job), {}, (async () => new Response('', { status })) as any);
    expect(await com(200)).toEqual({ ok: true });
    expect(await com(422)).toMatchObject({ definitivo: true });
    expect(await com(429)).toMatchObject({ definitivo: false });
    expect(await com(500)).toMatchObject({ definitivo: false });
    expect(await enviarEmail(montarEmail(job), {}, (async () => { throw new Error('x'); }) as any)).toMatchObject({ definitivo: false });
  });
});

describe('segredo do agendador', () => {
  const chamar = async (header?: string) => {
    let status = 200;
    await requireCronSecret({ headers: { authorization: header } }, { code: (s: number) => ((status = s), { send: () => null }) });
    return status;
  };
  afterEach(() => delete process.env.CRON_SECRET);

  it('sem CRON_SECRET nega tudo; com ele só o valor exato passa', async () => {
    expect(await chamar('Bearer undefined')).toBe(401);
    process.env.CRON_SECRET = 'a'.repeat(32);
    expect(await chamar('Bearer errado')).toBe(401);
    expect(await chamar()).toBe(401);
    expect(await chamar(`Bearer ${'a'.repeat(32)}`)).toBe(200);
  });
});

describe('higiene', () => {
  it('token de link não aparece no log', () => {
    expect(limparUrl('/api/publico/descadastro?t=abc.def')).toBe('/api/publico/descadastro?t=[oculto]');
  });
  it('senha temporária é longa e não repete', () => {
    const a = gerarSenhaTemporaria();
    expect(a).toHaveLength(14);
    expect(a).not.toBe(gerarSenhaTemporaria());
  });
});
