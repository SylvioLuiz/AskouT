import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MENU_FILES_MAX, parseMenuText } from './venue-menu-service.ts';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const PDF = new Uint8Array(Buffer.from('%PDF-1.4\n%fake\n'));
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

test('cardápio em texto: blocos viram seções, preço no fim é opcional, recuo também funciona', () => {
  const blocks = parseMenuText('Drinks\nCaipirinha ..... R$ 25,90\nGin tônica - 32\nÁgua\n\nPetiscos:\n- Batata frita 28\n• Bolinho de bacalhau R$ 39\n');
  assert.deepEqual(blocks, [
    { title: 'Drinks', items: [{ name: 'Caipirinha', price: '25,90' }, { name: 'Gin tônica', price: '32' }, { name: 'Água', price: null }] },
    { title: 'Petiscos', items: [{ name: 'Batata frita', price: '28' }, { name: 'Bolinho de bacalhau', price: '39' }] },
  ]);
  const indented = parseMenuText('Cervejas\n  Original 600ml 18\n  IPA 24\nSem álcool\n\tSuco 12');
  assert.deepEqual(indented.map((s) => [s.title, s.items.length]), [['Cervejas', 2], ['Sem álcool', 1]]);
  assert.deepEqual(indented[0]?.items[0], { name: 'Original 600ml', price: '18' });
  // Título sozinho num bloco e a lista no bloco seguinte.
  assert.deepEqual(parseMenuText('Vinhos\n\nTinto da casa 90\nBranco 85').map((s) => s.title), ['Vinhos']);
  assert.deepEqual(parseMenuText('Só uma lista\n- A\n- B')[0]?.title, 'Só uma lista');
  assert.deepEqual(parseMenuText('- A 10\n- B 12')[0], { title: null, items: [{ name: 'A', price: '10' }, { name: 'B', price: '12' }] });
});

test('cardápio: só quem administra muda, qualquer um vê, PDF e fotos com teto', async () => {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia');
  const ana = u['ana']!;
  const bia = u['bia']!;
  await w.places.createVenue({ id: 'v1', name: 'Bar do Zé', address: null, category: 'bar', lat: -23.58, lng: -46.65, isSample: false, ownerId: ana });

  assert.equal(await w.core.venueMenus.view('v1'), null);
  await rejectsWith(w.core.venueMenus.setText(bia, 'v1', 'Drinks\nCaipirinha 25'), 'FORBIDDEN');
  await rejectsWith(w.core.venueMenus.view('nao-existe'), 'NOT_FOUND');
  await rejectsWith(w.core.venueMenus.setText(ana, 'v1', 42), 'VALIDATION');
  await rejectsWith(w.core.venueMenus.setText(ana, 'v1', 'x'.repeat(8001)), 'VALIDATION');

  const withText = await w.core.venueMenus.setText(ana, 'v1', 'Drinks\nCaipirinha 25\n');
  assert.equal(withText?.text, 'Drinks\nCaipirinha 25');
  assert.deepEqual(withText?.sections, [{ title: 'Drinks', items: [{ name: 'Caipirinha', price: '25' }] }]);

  await rejectsWith(w.core.venueMenus.addFile(ana, 'v1', 'application/pdf', PNG), 'VALIDATION');
  await rejectsWith(w.core.venueMenus.addFile(ana, 'v1', 'text/plain', PDF), 'VALIDATION');
  await rejectsWith(w.core.venueMenus.addFile(bia, 'v1', 'application/pdf', PDF), 'FORBIDDEN');
  await w.core.venueMenus.addFile(ana, 'v1', 'application/pdf', PDF);
  const both = await w.core.venueMenus.addFile(ana, 'v1', 'image/png', PNG);
  assert.deepEqual(both?.files.map((f) => f.kind), ['PDF', 'IMAGE']);
  const pdfId = both!.files[0]!.id;
  assert.equal(both?.files[0]?.url, `/venue-menu-files/${pdfId}`);
  assert.deepEqual([...(await w.core.venueMenus.file(pdfId)).data], [...PDF]);

  for (let i = 2; i < MENU_FILES_MAX; i++) await w.core.venueMenus.addFile(ana, 'v1', 'image/png', PNG);
  await rejectsWith(w.core.venueMenus.addFile(ana, 'v1', 'image/png', PNG), 'VALIDATION');

  const afterRemove = await w.core.venueMenus.removeFile(ana, 'v1', pdfId);
  assert.equal(afterRemove?.files.length, MENU_FILES_MAX - 1);
  await rejectsWith(w.core.venueMenus.file(pdfId), 'NOT_FOUND');
  await rejectsWith(w.core.venueMenus.removeFile(ana, 'v1', pdfId), 'NOT_FOUND');

  // Apagar o texto mantém os arquivos.
  const noText = await w.core.venueMenus.setText(ana, 'v1', '   ');
  assert.equal(noText?.text, null);
  assert.equal(noText?.files.length, MENU_FILES_MAX - 1);
});
