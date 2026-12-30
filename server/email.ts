import nodemailer from 'nodemailer';
import { producao, smtp, teste } from './config.ts';

const envio = smtp ? nodemailer.createTransport(smtp.url) : null;
/** Último e-mail, só para os testes automáticos lerem o link. */
export const caixaDeTeste: { para: string; texto: string }[] = [];

export async function enviarEmail(para: string, assunto: string, texto: string) {
  if (envio) return void await envio.sendMail({ from: smtp!.de, to: para, subject: assunto, text: texto });
  if (teste) return void caixaDeTeste.push({ para, texto });
  if (!producao) console.log(`\n[e-mail de teste, não enviado]\nPara: ${para}\nAssunto: ${assunto}\n${texto}\n`);
}
