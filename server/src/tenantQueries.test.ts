// Guarda estática de isolamento: o backend usa service_role (ignora RLS), então toda consulta a
// tabela de tenant tem que carregar tenant_id. Este teste lê o código e acusa `.from('tabela')`
// cujo comando (até o `;`) não menciona tenant_id. Se falhar, corrija a query, não a lista.
import fs from 'fs';
import path from 'path';

const SRC = __dirname;
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'scripts' || e.name === 'db-test' ? [] : walk(p);
    return p.endsWith('.ts') && !p.endsWith('.test.ts') ? [p] : [];
  });

// Tabelas SEM tenant_id próprio: catálogo global ou filhas acessadas só depois de checar a mãe.
const SEM_TENANT_ID = new Set([
  'planos_saas', // catálogo global da plataforma
  'comanda_itens', // filha de comandas (criada/lida via comanda do tenant e pela RPC)
]);
// `tenants` é a própria raiz: filtra por `id`/`slug`, não por tenant_id.
const RAIZ = new Set(['tenants']);

// Consultas que cruzam tenants de propósito (painel do superadmin, login por tenant já resolvido...).
// Chave: arquivo + tabela. Cada uma precisa de justificativa.
const EXCECOES: Record<string, string> = {
  'services/superadminService.ts faturas': 'painel da plataforma, atrás de requirePlatformAdmin',
  'services/superadminService.ts assinaturas': 'painel da plataforma, atrás de requirePlatformAdmin',
  'services/usuarioService.ts usuarios': 'getByIdAnyTenant: só o /auth/refresh, com o sub de um refresh token já verificado',
};

function comandos(src: string) {
  const out: { tabela: string; trecho: string }[] = [];
  const re = /\.from\(\s*'([a-z_]+)'\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const fim = src.indexOf(';', m.index);
    out.push({ tabela: m[1], trecho: src.slice(m.index, fim === -1 ? undefined : fim) });
  }
  return out;
}

describe('toda consulta a tabela de tenant filtra por tenant_id', () => {
  const offenders: string[] = [];
  for (const file of walk(SRC)) {
    const rel = path.relative(SRC, file).replace(/\\/g, '/');
    for (const { tabela, trecho } of comandos(fs.readFileSync(file, 'utf8'))) {
      if (SEM_TENANT_ID.has(tabela) || RAIZ.has(tabela)) continue;
      if (EXCECOES[`${rel} ${tabela}`]) continue;
      if (/\.insert\(/.test(trecho)) continue; // inserção: ver o teste de create nas rotas abaixo
      if (!/tenant_id|tenantId/.test(trecho)) offenders.push(`${rel} → ${tabela}`);
    }
  }
  it('nenhuma consulta esquece o filtro', () => {
    expect(offenders).toEqual([]);
  });

  it('toda rota que cria registro passa o tenantId do JWT (depois do spread do body)', () => {
    const routes = path.join(SRC, 'routes');
    const ruins: string[] = [];
    for (const file of walk(routes)) {
      const src = fs.readFileSync(file, 'utf8');
      for (const m of src.matchAll(/Service\.create\(([\s\S]*?)\)\s*[;,)]/g)) {
        const args = m[1];
        const ok = /tenantId: request\.tenantId/.test(args) || /^request\.tenantId|^tenantId/.test(args.trim());
        const spreadDepois = /\.\.\.[\w.]+[\s\S]*tenantId: request\.tenantId/.test(args) || !/\.\.\./.test(args);
        if (!ok || !spreadDepois) ruins.push(`${path.basename(file)}: ${args.slice(0, 60).replace(/\s+/g, ' ')}`);
      }
    }
    expect(ruins).toEqual([]);
  });

  it('o Repo genérico sempre filtra por tenant_id', () => {
    const src = fs.readFileSync(path.join(SRC, 'lib', 'db.ts'), 'utf8');
    for (const m of ['findAll', 'findById', 'update']) {
      const bloco = src.slice(src.indexOf(`async ${m}(`));
      expect(bloco.slice(0, bloco.indexOf('assertNoError'))).toMatch(/\.eq\('tenant_id', tenantId\)/);
    }
  });

  it('tabelas de tenant tocadas por service são conhecidas (ninguém criou tabela sem decidir isolamento)', () => {
    const schema = fs.readFileSync(path.join(SRC, '..', '..', 'supabase-schema.sql'), 'utf8');
    const semTenant = [...schema.matchAll(/create table (?:if not exists )?(\w+) \(([\s\S]*?)\n\);/g)]
      .filter((t) => !/tenant_id/.test(t[2]))
      .map((t) => t[1])
      .sort();
    // se uma tabela nova nascer sem tenant_id, o autor precisa decidir e listar aqui
    expect(semTenant).toEqual(['comanda_itens', 'planos_saas', 'tenants']);
  });
});
