// Manda uma build do TestFlight para a revisão da Apple: escolhe a build na versão da loja, preenche "O que há de novo"
// e envia para revisão. Usa a chave da API do App Store Connect (ASC_KEY_PATH, ASC_KEY_ID, ASC_ISSUER_ID).
// Variáveis: VERSION (ex. 1.0.11), BUILD (número da build), NOTES (texto de "O que há de novo").
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';

const APP_ID = process.env.ASC_APP_ID ?? '6826608065';
const { VERSION, BUILD, NOTES, ASC_KEY_PATH, ASC_KEY_ID, ASC_ISSUER_ID } = process.env;
const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' });
  const body = b64({ iss: ASC_ISSUER_ID, iat: now, exp: now + 600, aud: 'appstoreconnect-v1' });
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: createPrivateKey(readFileSync(ASC_KEY_PATH)), dsaEncoding: 'ieee-p1363' });
  return `${head}.${body}.${sig.toString('base64url')}`;
}
async function api(method, path, body) {
  const res = await fetch(`https://api.appstoreconnect.apple.com${path}`, { method, headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${(json.errors ?? []).map((e) => `${e.title}: ${e.detail}`).join(' | ') || text.slice(0, 300)}`);
  return json;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!VERSION || !BUILD) throw new Error('Informe VERSION e BUILD.');

// 1) Espera a build ficar pronta (processada pela Apple).
let build;
for (let i = 0; i < 40; i++) {
  const r = await api('GET', `/v1/builds?filter[app]=${APP_ID}&filter[version]=${BUILD}&filter[preReleaseVersion.version]=${VERSION}&limit=5`);
  build = r.data?.[0];
  if (build?.attributes.processingState === 'VALID') break;
  console.log(`Build ${BUILD}: ${build ? build.attributes.processingState : 'ainda não apareceu'}; esperando...`);
  await sleep(60_000);
}
if (build?.attributes.processingState !== 'VALID') throw new Error(`A build ${BUILD} não ficou pronta a tempo.`);

// 2) Versão da loja (cria se não existir).
const vs = await api('GET', `/v1/apps/${APP_ID}/appStoreVersions?filter[platform]=IOS&limit=20`);
let ver = vs.data.find((v) => v.attributes.versionString === VERSION);
if (!ver) ver = (await api('POST', '/v1/appStoreVersions', { data: { type: 'appStoreVersions', attributes: { platform: 'IOS', versionString: VERSION, releaseType: 'AFTER_APPROVAL' }, relationships: { app: { data: { type: 'apps', id: APP_ID } } } } })).data;
console.log(`Versão ${VERSION}: ${ver.attributes.appStoreState}`);

// 3) Liga a build e preenche "O que há de novo".
await api('PATCH', `/v1/appStoreVersions/${ver.id}/relationships/build`, { data: { type: 'builds', id: build.id } });
await api('PATCH', `/v1/builds/${build.id}`, { data: { type: 'builds', id: build.id, attributes: { usesNonExemptEncryption: false } } }).catch((e) => console.log('Criptografia já definida:', e.message.slice(0, 120)));
const locs = await api('GET', `/v1/appStoreVersions/${ver.id}/appStoreVersionLocalizations`);
for (const l of locs.data) await api('PATCH', `/v1/appStoreVersionLocalizations/${l.id}`, { data: { type: 'appStoreVersionLocalizations', id: l.id, attributes: { whatsNew: NOTES || 'Correção de estabilidade na abertura do app.' } } });

// 4) Envia para revisão.
const subs = await api('GET', `/v1/reviewSubmissions?filter[app]=${APP_ID}&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW&limit=5`);
let sub = subs.data[0];
if (!sub) sub = (await api('POST', '/v1/reviewSubmissions', { data: { type: 'reviewSubmissions', attributes: { platform: 'IOS' }, relationships: { app: { data: { type: 'apps', id: APP_ID } } } } })).data;
await api('POST', '/v1/reviewSubmissionItems', { data: { type: 'reviewSubmissionItems', relationships: { reviewSubmission: { data: { type: 'reviewSubmissions', id: sub.id } }, appStoreVersion: { data: { type: 'appStoreVersions', id: ver.id } } } } }).catch((e) => console.log('Item:', e.message.slice(0, 160)));
await api('PATCH', `/v1/reviewSubmissions/${sub.id}`, { data: { type: 'reviewSubmissions', id: sub.id, attributes: { submitted: true } } });
console.log(`Versão ${VERSION} (build ${BUILD}) enviada para revisão da Apple.`);
