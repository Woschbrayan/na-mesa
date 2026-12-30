import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { abrirAutorizacao, fecharAutorizacao } from './autorizacoes.ts';
import { conferirSenha, criarSenha, Erro, hash, lerCookie, novoToken } from './comum.ts';
import { google, podeRecuperarSenha, producao, teste, urlPublica } from './config.ts';
import { transacao, uma } from './db.ts';
import { enviarEmail } from './email.ts';
import { avisarQueMudaram, juntarConversas, type Conversa } from './conversas.ts';
import { abrirSessao, abrirSessaoCliente, clienteAtual, usuarioAtual } from './sessoes.ts';

export const conta = Router();
// Todos no Wi-Fi do quiosque saem pelo mesmo IP: alguém errando senha não pode trancar a equipe inteira.
const porConta = rateLimit({
  windowMs: 15 * 60_000, limit: 20, skipSuccessfulRequests: true, skip: () => teste,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')} ${String(req.body?.email ?? '').trim().toLowerCase()}`,
  message: { erro: 'Muitas tentativas nesta conta. Espere alguns minutos.' },
});
const limite = rateLimit({
  windowMs: 15 * 60_000, limit: 200, skipSuccessfulRequests: true, skip: () => teste,
  message: { erro: 'Muitas tentativas. Espere alguns minutos.' },
});
const limiteEmail = rateLimit({ windowMs: 60 * 60_000, limit: 8, skip: () => teste, message: { erro: 'Muitos pedidos de link. Tente daqui a uma hora.' } });
const email = z.string().trim().toLowerCase().pipe(z.email('Informe um e-mail válido.'));
const senha = z.string().min(8, 'A senha precisa ter pelo menos 8 caracteres.').max(200);
export const nomePessoa = z.string().trim().min(2, 'Informe o nome.').max(60);
export const credenciais = z.object({ email, senha });

const limiteCadastro = rateLimit({ windowMs: 60 * 60_000, limit: 20, skip: () => teste, message: { erro: 'Muitos cadastros deste endereço. Tente daqui a uma hora.' } });
conta.post('/painel/cadastro', limiteCadastro, async (req, res) => {
  const d = credenciais.extend({ nome: nomePessoa }).parse(req.body);
  const u = await uma('INSERT INTO usuarios (nome, email, senha_hash) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id',
    [d.nome, d.email, await criarSenha(d.senha)]);
  if (!u) throw new Erro(409, 'Este e-mail já tem conta. Tente entrar.');
  await abrirSessao(res, u.id);
  res.status(201).json({ ok: true });
});
// Conta inexistente gasta o mesmo tempo que senha errada, para não revelar quem tem cadastro.
const falsa = criarSenha(novoToken());
conta.post('/painel/entrar', limite, porConta, async (req, res) => {
  const d = z.object({ email: z.string().trim().toLowerCase(), senha: z.string().max(200) }).parse(req.body);
  const u = await uma('SELECT id, senha_hash FROM usuarios WHERE email = $1', [d.email]);
  const certa = await conferirSenha(d.senha, u?.senha_hash ?? await falsa);
  if (!u?.senha_hash || !certa) throw new Erro(401, 'E-mail ou senha incorretos.');
  await abrirSessao(res, u.id);
  res.json({ ok: true });
});
conta.post('/painel/sair', async (req, res) => {
  await uma('DELETE FROM sessoes WHERE token_hash = $1', [hash(lerCookie(req, 'sessao') ?? '')]);
  res.clearCookie('sessao', { path: '/' }).json({ ok: true });
});
conta.post('/painel/trocar-senha', limite, porConta, async (req, res) => {
  const u = await usuarioAtual(req);
  const d = z.object({ atual: z.string().max(200), nova: senha }).parse(req.body);
  const g = await uma('SELECT senha_hash FROM usuarios WHERE id = $1', [u.id]);
  if (!g?.senha_hash) throw new Erro(409, 'Sua conta entra pelo Google. Use "Esqueci a senha" para criar uma.');
  if (!(await conferirSenha(d.atual, g.senha_hash))) throw new Erro(401, 'A senha atual está incorreta.');
  await uma('UPDATE usuarios SET senha_hash = $2 WHERE id = $1', [u.id, await criarSenha(d.nova)]);
  await uma('DELETE FROM sessoes WHERE usuario_id = $1', [u.id]);
  await abrirSessao(res, u.id);
  res.json({ ok: true });
});

conta.post('/painel/esqueci', limiteEmail, async (req, res) => {
  if (!podeRecuperarSenha) throw new Erro(404, 'Não encontrado.');
  const d = z.object({ email }).parse(req.body);
  const u = await uma('SELECT id, nome FROM usuarios WHERE email = $1', [d.email]);
  if (u) {
    const token = novoToken();
    await uma(`INSERT INTO recuperacoes VALUES ($1, $2, now() + interval '1 hour')`, [hash(token), u.id]);
    // O token vai depois do # para nunca aparecer em registro de servidor. Não espera o envio: o tempo revelaria quem tem conta.
    enviarEmail(d.email, 'Criar uma senha nova', `Olá, ${u.nome}.\n\nAbra este link para criar uma senha nova. Ele vale por 1 hora:\n${urlPublica()}/painel/nova-senha#${token}\n\nSe não foi você que pediu, ignore este e-mail.`)
      .catch((e) => console.error('Falha ao enviar e-mail de recuperação:', e.message));
  }
  res.json({ ok: true });
});
conta.post('/painel/nova-senha', limite, async (req, res) => {
  const d = z.object({ token: z.string().max(100), senha }).parse(req.body);
  const senhaHash = await criarSenha(d.senha);
  const usuarioId = await transacao(async (con) => {
    const r = await uma('DELETE FROM recuperacoes WHERE token_hash = $1 AND expira_em > now() RETURNING usuario_id', [hash(d.token)], con);
    if (!r) throw new Erro(400, 'Este link já foi usado ou venceu. Peça outro.');
    await con.query('UPDATE usuarios SET senha_hash = $2, email_verificado = true WHERE id = $1', [r.usuario_id, senhaHash]);
    await con.query('DELETE FROM recuperacoes WHERE usuario_id = $1', [r.usuario_id]);
    await con.query('DELETE FROM sessoes WHERE usuario_id = $1', [r.usuario_id]);
    return r.usuario_id;
  });
  await abrirSessao(res, usuarioId);
  res.json({ ok: true });
});

// Entrar com Google (OpenID Connect). Só aparece se GOOGLE_CLIENT_ID estiver no .env.
const RETORNO = () => `${urlPublica()}/api/google/retorno`;
conta.get('/google/entrar', async (req, res) => {
  if (!google) throw new Erro(404, 'Não encontrado.');
  const para = req.query.para === 'painel' ? 'painel' : 'cliente';
  const v = String(req.query.volta ?? '');
  const volta = /^\/(?!\/)[\w\-/?=&.]*$/.test(v) ? v : '/';
  const nonce = novoToken(16);
  const { estado, desafio } = await abrirAutorizacao('google', { para, volta, nonce });
  // Prende a ida a este navegador: ninguém consegue logar outra pessoa na própria conta.
  res.cookie('ida', estado, { httpOnly: true, sameSite: 'lax', secure: producao, path: '/api/google', maxAge: 600_000 });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: google.id, redirect_uri: RETORNO(), response_type: 'code', scope: 'openid email profile', state: estado, nonce,
    code_challenge: desafio, code_challenge_method: 'S256', prompt: 'select_account' })}`);
});
conta.get('/google/retorno', async (req, res) => {
  const estado = String(req.query.state ?? '');
  const ida = lerCookie(req, 'ida') === estado ? await fecharAutorizacao('google', estado) : undefined;
  res.clearCookie('ida', { path: '/api/google' });
  if (!google || !ida) return void res.redirect('/?google=erro');
  const falhou = () => res.redirect(`${ida.volta}${ida.volta.includes('?') ? '&' : '?'}google=erro`);
  if (!req.query.code) return void falhou();
  let p: any;
  try {
    const r = await fetch(`${google.api}/token`, { method: 'POST', signal: AbortSignal.timeout(15_000), body: new URLSearchParams({
      client_id: google.id, client_secret: google.segredo, code: String(req.query.code), code_verifier: ida.verificador,
      grant_type: 'authorization_code', redirect_uri: RETORNO() }) });
    const { id_token } = await r.json() as any;
    // Veio direto do Google por HTTPS, então basta conferir para quem e quando foi emitido.
    p = JSON.parse(Buffer.from(id_token.split('.')[1], 'base64url').toString());
    if (!['https://accounts.google.com', 'accounts.google.com'].includes(p.iss) || p.aud !== google.id || p.nonce !== ida.nonce || p.exp * 1000 < Date.now()) throw new Error('id_token recusado');
  } catch (e) {
    console.error('Login Google falhou:', (e as Error).message);
    return void falhou();
  }
  const nome = String(p.name ?? 'Cliente').slice(0, 60);
  if (ida.para === 'painel') {
    if (!p.email_verified) return void falhou();
    await abrirSessao(res, await usuarioDoGoogle(p.sub, String(p.email).toLowerCase(), nome));
  } else {
    const atual = await clienteAtual(req);
    let juntadas: Conversa[] = [];
    const id = await transacao(async (con) => {
      const existente = await uma('SELECT id FROM clientes WHERE google_sub = $1', [p.sub], con);
      if (existente) {
        // Traz junto os pedidos feitos neste aparelho antes de entrar.
        if (atual && !atual.google_sub && atual.id !== existente.id) {
          await con.query('UPDATE pedidos SET cliente_id = $1 WHERE cliente_id = $2', [existente.id, atual.id]);
          juntadas = await juntarConversas(atual.id, existente.id, con);
        }
        return existente.id;
      }
      if (atual && !atual.google_sub) return (await uma('UPDATE clientes SET google_sub = $2 WHERE id = $1 RETURNING id', [atual.id, p.sub], con))!.id;
      return (await uma(`INSERT INTO clientes (nome, telefone, google_sub) VALUES ($1, '', $2) RETURNING id`, [nome, p.sub], con))!.id;
    });
    avisarQueMudaram(juntadas);
    await abrirSessaoCliente(res, id);
  }
  res.redirect(ida.volta);
});

export function usuarioDoGoogle(sub: string, emailGoogle: string, nome: string): Promise<string> {
  return transacao(async (con) => {
    const porSub = await uma('SELECT id FROM usuarios WHERE google_sub = $1', [sub], con);
    if (porSub) return porSub.id;
    const porEmail = await uma('SELECT id, email_verificado FROM usuarios WHERE email = $1 FOR UPDATE', [emailGoogle], con);
    if (!porEmail) return (await uma('INSERT INTO usuarios (nome, email, google_sub, email_verificado) VALUES ($1,$2,$3,true) RETURNING id', [nome, emailGoogle, sub], con))!.id;
    // Alguém pode ter criado conta com o e-mail de outra pessoa. Quem prova ser o dono (via Google) assume,
    // e a senha e as sessões anteriores, nunca verificadas, deixam de valer.
    if (!porEmail.email_verificado) {
      await con.query('UPDATE usuarios SET senha_hash = NULL WHERE id = $1', [porEmail.id]);
      await con.query('DELETE FROM sessoes WHERE usuario_id = $1', [porEmail.id]);
    }
    await con.query('UPDATE usuarios SET google_sub = $2, email_verificado = true WHERE id = $1', [porEmail.id, sub]);
    return porEmail.id;
  });
}
