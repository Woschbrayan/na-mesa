// Entrar com Google e enviar e-mail contra servidores falsos, com o caminho completo de ida e volta.
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { after, before, test } from 'node:test';
import express from 'express';
import { navegador, subir } from './apoio.ts';

const pessoa: Record<string, any> = {};
let pedidoToken: any;
const falso = express().use(express.urlencoded({ extended: false }));
falso.post('/token', (req, res) => {
  pedidoToken = req.body;
  res.json({ id_token: `x.${Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: 'id-google', exp: Date.now() / 1000 + 600, ...pessoa })).toString('base64url')}.y` });
});
const googleFalso = subir(falso);
let email = '';
const smtp = createServer((s) => {
  let dados = false;
  s.on('error', () => {});
  s.write('220 teste\r\n');
  s.on('data', (b) => { const t = b.toString();
    if (dados) { email += t; if (email.endsWith('\r\n.\r\n')) { dados = false; s.write('250 ok\r\n'); } return; }
    if (/^DATA/i.test(t)) { dados = true; s.write('354 pode mandar\r\n'); } else if (/^QUIT/i.test(t)) s.end('221 tchau\r\n'); else s.write('250 ok\r\n'); });
}).listen(0);
Object.assign(process.env, { DATABASE_URL: 'postgres://localhost/na_mesa_test_contas', GOOGLE_CLIENT_ID: 'id-google', GOOGLE_CLIENT_SECRET: 'segredo', GOOGLE_API: googleFalso.base,
  URL_PUBLICA: 'https://teste.exemplo.com', SMTP_URL: `smtp://localhost:${(smtp.address() as any).port}`, EMAIL_REMETENTE: 'Na Mesa <nao-responda@exemplo.com>' });
const { criarApp, tratarErros } = await import('../app.ts');
const { migrar, pool, uma } = await import('../db.ts');
const app = subir(criarApp().use(tratarErros));
const nav = () => navegador(() => app.base);

before(migrar);
after(async () => { app.fechar(); googleFalso.fechar(); smtp.close(); await pool.end(); });

async function entrar(n: ReturnType<typeof nav>, para: string, quem: object, mexer: (p: any) => void = () => {}) {
  const ida = new URL((await n('GET', `/google/entrar?para=${para}&volta=${encodeURIComponent('/meus-dados')}`)).destino);
  for (const k of Object.keys(pessoa)) delete pessoa[k];
  Object.assign(pessoa, { nonce: ida.searchParams.get('nonce') }, quem);
  mexer(pessoa);
  return (await n('GET', `/google/retorno?code=abc&state=${ida.searchParams.get('state')}`)).destino;
}

test('cliente entra com Google em dois aparelhos e vê a mesma conta', async () => {
  const sub = `sub-${Date.now()}`, celular = nav(), tablet = nav();
  assert.equal(await entrar(celular, 'cliente', { sub, name: 'Marina' }), '/meus-dados');
  assert.ok(pedidoToken.code_verifier && pedidoToken.redirect_uri === 'https://teste.exemplo.com/api/google/retorno');
  assert.deepEqual((await celular('GET', '/cliente')).corpo, { nome: 'Marina', telefone: '', google: true });
  await entrar(tablet, 'cliente', { sub, name: 'Marina' });
  assert.equal((await uma('SELECT count(*)::int AS n FROM clientes WHERE google_sub = $1', [sub]))!.n, 1);
});

test('dono entra com Google; e-mail não verificado, resposta trocada ou de outro aplicativo são recusados', async () => {
  const dono = nav(), quem = { sub: `d-${Date.now()}`, email: `d${Date.now()}@t.test`, email_verified: true, name: 'Dona' };
  assert.equal(await entrar(dono, 'painel', quem), '/meus-dados');
  assert.equal((await dono('GET', '/painel/eu')).status, 200);
  for (const mexer of [(p: any) => { p.email_verified = false; }, (p: any) => { p.nonce = 'outro'; }, (p: any) => { p.aud = 'outro-app'; }, (p: any) => { p.exp = 1; }]) {
    const n = nav();
    assert.match(await entrar(n, 'painel', { ...quem, sub: 'outro' }, mexer), /google=erro/);
    assert.equal((await n('GET', '/painel/eu')).status, 401);
  }
  // Link de retorno aberto em outro navegador não loga ninguém.
  const ida = new URL((await dono('GET', '/google/entrar?para=painel')).destino);
  assert.equal((await nav()('GET', `/google/retorno?code=abc&state=${ida.searchParams.get('state')}`)).destino, '/?google=erro');
});

test('volta depois do login só aceita caminho do próprio site', async () => {
  for (const volta of ['https://mau.test', '//mau.test', '/\\mau.test']) {
    const n = nav();
    const ida = new URL((await n('GET', `/google/entrar?volta=${encodeURIComponent(volta)}`)).destino);
    assert.equal((await n('GET', `/google/retorno?error=x&state=${ida.searchParams.get('state')}`)).destino, '/?google=erro');
  }
});

test('e-mail de recuperação sai de verdade pelo SMTP, com o link do site', async () => {
  const n = nav(), endereco = `r${Date.now()}@t.test`;
  await n('POST', '/painel/cadastro', { nome: 'Rita', email: endereco, senha: 'senha-longa' });
  await n('POST', '/painel/esqueci', { email: endereco });
  for (let i = 0; i < 40 && !email.includes('nova-senha'); i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(email, new RegExp(`To: ${endereco}`));
  assert.match(email.replace(/=\r\n/g, ''), /https:\/\/teste\.exemplo\.com\/painel\/nova-senha#/);
});
