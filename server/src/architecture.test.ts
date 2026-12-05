// Testes-guarda: leem o código-fonte e travam regras do CLAUDE.md.
// Se falhar, corrija o código. Só amplie as listas abaixo se a rota for REALMENTE pública.
import fs from 'fs';
import path from 'path';

const SRC = __dirname;
const ROUTES = path.join(SRC, 'routes');

const read = (f: string) => fs.readFileSync(f, 'utf8');
function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : p.endsWith('.ts') && !p.endsWith('.test.ts') ? [p] : [];
  });
}

// Rotas sem sessão que existem hoje (vitrine, agendamento público, login, webhook).
// Rota nova que não esteja aqui precisa de preHandler requireAuth/requireAdmin.
const PUBLIC_ROUTES = new Set([
  'agendamentos.ts GET /agendamentos/disponibilidade',
  'agendamentos.ts POST /agendamentos',
  'auth.ts POST /auth/login',
  'auth.ts POST /auth/admin-login',
  'auth.ts POST /auth/refresh',
  'conteudos.ts GET /conteudos',
  // link do e-mail: sem sessão, autorizadas pelo token assinado (lib/links.ts)
  'publico.ts POST /publico/reserva/consultar',
  'publico.ts POST /publico/reserva/cancelar',
  'publico.ts POST /publico/descadastro',
  'profissionais.ts GET /profissionais',
  'profissionais.ts GET /profissionais/:id',
  'promocoes.ts GET /promocoes',
  'servicos.ts GET /servicos',
  'servicos.ts GET /servicos/:id',
  'stripe.ts POST /stripe/webhook',
  'tenants.ts GET /tenants',
  'tenants.ts GET /tenants/slug/:slug',
  'tenants.ts GET /tenants/:id',
]);

// Arquivos que podem ler x-tenant-id (rotas públicas identificadas pelo slug).
const MAY_READ_TENANT_HEADER = new Set([
  'agendamentos.ts', 'auth.ts', 'conteudos.ts', 'profissionais.ts', 'promocoes.ts', 'servicos.ts',
]);

describe('arquitetura do backend', () => {
  const routeFiles = walk(ROUTES);

  it('toda rota é protegida por requireAuth/requireAdmin ou está na lista de públicas', () => {
    const offenders: string[] = [];
    const re = /fastify\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]([\s\S]*?)async\s*\(/g;
    for (const file of routeFiles) {
      const src = read(file);
      let m: RegExpExecArray | null;
      while ((m = re.exec(src))) {
        const key = `${path.basename(file)} ${m[1].toUpperCase()} ${m[2]}`;
        const protectedRoute = /preHandler:\s*(requireAuth|requireAdmin|requireDesk|requireStaff|requirePlatformAdmin|requireCronSecret)/.test(m[3]);
        if (!protectedRoute && !PUBLIC_ROUTES.has(key)) offenders.push(key);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('a lista de públicas não guarda rota que já foi removida', () => {
    const existing = new Set<string>();
    const re = /fastify\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/g;
    for (const file of routeFiles) {
      let m: RegExpExecArray | null;
      const src = read(file);
      while ((m = re.exec(src))) existing.add(`${path.basename(file)} ${m[1].toUpperCase()} ${m[2]}`);
    }
    expect([...PUBLIC_ROUTES].filter((k) => !existing.has(k))).toEqual([]);
  });

  it('x-tenant-id só é lido em rotas públicas conhecidas', () => {
    const offenders = routeFiles
      .filter((f) => /x-tenant-id/.test(read(f)) && !MAY_READ_TENANT_HEADER.has(path.basename(f)))
      .map((f) => path.basename(f));
    expect(offenders).toEqual([]);
  });

  it('não há fallback de segredo no código', () => {
    const offenders = walk(SRC)
      .filter((f) => !f.endsWith('architecture.test.ts') && !f.endsWith('env.ts'))
      .filter((f) => /\|\|\s*['"](supersecret|changeme|secret)['"]/i.test(read(f)))
      .map((f) => path.relative(SRC, f));
    expect(offenders).toEqual([]);
  });

  it('a trava de slugs reservados continua existindo e bloqueia admin/app/styleguide', () => {
    const src = read(path.join(SRC, 'lib', 'reservedSlugs.ts'));
    for (const s of ['admin', 'app', 'styleguide']) expect(src).toContain(`'${s}'`);
  });
});

describe('superadmin', () => {
  it('toda rota /superadmin que muda ou lista dados da plataforma usa requirePlatformAdmin', () => {
    const src = read(path.join(ROUTES, 'superadmin.ts'));
    expect(src).not.toMatch(/preHandler:\s*requireAdmin/);
    // única exceção conhecida: catálogo de planos (leitura), usado por qualquer tenant logado
    const lines = src.split('\n').filter((l) => /fastify\.\w+\('\/superadmin/.test(l) && /preHandler:\s*requireAuth/.test(l));
    expect(lines.map((l) => l.trim().split("'")[1])).toEqual(['/superadmin/planos']);
  });
  it('admin-login não busca admin em qualquer tenant', () => {
    expect(read(path.join(ROUTES, 'auth.ts'))).not.toContain('getAdminByEmail');
  });
});

describe('tenants públicos', () => {
  it('rotas de tenants nunca devolvem o registro bruto', () => {
    const src = read(path.join(ROUTES, 'tenants.ts'));
    expect(src).not.toMatch(/reply\.send\(tenants?\)/);
    expect(src).not.toMatch(/TenantService\.update\([^,]+,\s*request\.body/);
  });
});

describe('vazamento de erro interno', () => {
  it('nenhuma rota devolve error.message ao cliente', () => {
    const offenders = walk(ROUTES)
      .filter((f) => /reply[^;]*\.send\([^;]*(error|err)\.message/.test(read(f)))
      .map((f) => path.basename(f));
    expect(offenders).toEqual([]);
  });
  it('erros de negócio mostráveis usam AppError, não Error comum com status 4xx', () => {
    const offenders = walk(ROUTES)
      .filter((f) => /status\(4\d\d\)\.send\(\{ error: (error|err)\b/.test(read(f)))
      .map((f) => path.basename(f));
    expect(offenders).toEqual([]);
  });
});

describe('autorização por papel', () => {
  it('só /superadmin/planos usa requireAuth puro; demais rotas privadas declaram papel', () => {
    const offenders: string[] = [];
    for (const file of walk(ROUTES)) {
      for (const line of read(file).split('\n')) {
        const m = /fastify\.\w+\(\s*'([^']+)'.*preHandler:\s*requireAuth\b/.exec(line);
        if (m) offenders.push(`${path.basename(file)} ${m[1]}`);
      }
    }
    expect(offenders).toEqual(['superadmin.ts /superadmin/planos']);
  });
  it('financeiro e relatórios são só do dono', () => {
    for (const f of ['dashboard.ts', 'relatorios.ts']) expect(read(path.join(ROUTES, f))).not.toMatch(/requireStaff|requireDesk/);
    expect(read(path.join(ROUTES, 'comissoes.ts'))).toMatch(/patch\('\/comissoes\/:id\/pagar', \{ preHandler: requireAdmin/);
  });
});

describe('dinheiro: comanda e comissão', () => {
  it('comanda não tem PUT/DELETE e o total nunca vem do corpo', () => {
    const src = read(path.join(ROUTES, 'comandas.ts'));
    expect(src).not.toMatch(/fastify\.(put|delete)\(/);
    expect(src).not.toMatch(/\.\.\.request\.body/);
  });
  it('services de comanda e comissão não inserem/editam valores nem apagam', () => {
    const c = read(path.join(SRC, 'services', 'comandaService.ts'));
    const k = read(path.join(SRC, 'services', 'comissaoService.ts'));
    expect(c).not.toMatch(/from\('comanda(s|_itens)'\)\s*\.(insert|update|delete)/);
    expect(k).not.toMatch(/\.(insert|delete)\(/);
    expect(k).not.toMatch(/\* *0\.5/);
  });
  it('rotas atualizam body só por schema/whitelist (sem repassar request.body direto em agendamentos)', () => {
    expect(read(path.join(ROUTES, 'agendamentos.ts'))).not.toMatch(/Service\.(create|update)\([^)]*request\.body/);
  });
});

describe('caixa e lembretes', () => {
  it('caixa só escreve por função do banco; movimentos não são editados nem apagados', () => {
    const src = read(path.join(SRC, 'services', 'caixaService.ts'));
    expect(src).not.toMatch(/\.(insert|update|delete|upsert)\(/);
  });
  it('rotas do link público não leem tenant de header, query ou body', () => {
    const src = read(path.join(ROUTES, 'publico.ts'));
    expect(src).not.toMatch(/tenantId|x-tenant-id/);
  });
});
