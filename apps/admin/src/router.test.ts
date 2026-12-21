import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchRoute } from './routes.ts';

test('matchRoute: reconhece páginas, ignora barra final e cai no painel', () => {
  assert.equal(matchRoute('/'), '/');
  assert.equal(matchRoute('/pedidos'), '/pedidos');
  assert.equal(matchRoute('/pedidos/'), '/pedidos');
  assert.equal(matchRoute('/auditoria'), '/auditoria');
  assert.equal(matchRoute('/retencao'), '/retencao');
  assert.equal(matchRoute('/lojas'), '/lojas');
  assert.equal(matchRoute('/convites'), '/convites');
  assert.equal(matchRoute('/notificacoes-automaticas'), '/notificacoes-automaticas');
  assert.equal(matchRoute('/nada'), '/');
});

test('menu: toda rota aparece exatamente uma vez (solta no topo ou em um grupo)', async () => {
  const { ROUTES, MENU_TOP, MENU_GROUPS } = await import('./routes.ts');
  const inMenu = [...MENU_TOP, ...MENU_GROUPS.flatMap((g) => g.items)];
  assert.deepEqual([...inMenu].sort(), ROUTES.map((r) => r.path).sort());
  assert.equal(new Set(MENU_GROUPS.map((g) => g.id)).size, MENU_GROUPS.length);
});

test('menu: toda rota tem ícone', async () => {
  const { ROUTES } = await import('./routes.ts');
  const { ROUTE_ICONS } = await import('./route-icons.ts');
  for (const r of ROUTES) assert.ok(ROUTE_ICONS[r.path], `sem ícone: ${r.path}`);
});
