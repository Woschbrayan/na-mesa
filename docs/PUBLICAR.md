# Publicar na internet

O que só você pode fazer está marcado com **(você)**. Teste cada passo antes de imprimir placas:
o endereço dos QR Codes vem de `URL_PUBLICA`, então **escolha o domínio antes de imprimir**.

## No ar hoje (demonstração)

- Endereço: https://namesa.76-13-172-186.sslip.io, no servidor da Wosch, em `/root/projects/na-mesa`.
- Roda em Docker (`deploy/docker-compose.yml`), com banco próprio, em modo `PAGAMENTO=caixa` e cadastro de restaurantes fechado.
- O acesso ao painel está em `acesso-publicado.txt`, só neste computador.
- Atualizar: copiar os arquivos (sem `node_modules`, `.env`, `uploads` e `acesso-publicado.txt`) e, na pasta do servidor, rodar
  `docker compose --env-file .env -f deploy/docker-compose.yml up -d --build`.
- Trocar de domínio: apontar o DNS, mudar `URL_PUBLICA` no `.env`, criar o site no nginx, rodar o certbot e o comando acima. **Os QR Codes impressos antes param de valer.**
- Ainda falta: backup automático (o `backup.sh` abaixo é para banco fora do Docker).

## 1. Servidor

Precisa de um servidor Linux com Node 22, Postgres 16, nginx, certbot e PM2. Esta parte pede alguma prática com
terminal: se nunca fez, peça para alguém técnico acompanhar, porque o servidor vai guardar dados de clientes.

1. **(você)** Registrar o domínio e apontar para o servidor.
2. Copiar o projeto para o servidor, sem `node_modules`, `.env` e `uploads`, e rodar `npm ci` (completo, sem `--omit=dev`: o próximo passo usa essas ferramentas).
3. Criar o usuário e o banco. Ele pede uma senha: use só letras e números, porque símbolos como @ e # quebram o endereço do banco.

   ```
   sudo -u postgres createuser --pwprompt na_mesa
   sudo -u postgres createdb --owner=na_mesa na_mesa
   ```

4. Copiar `.env.example` para `.env` e preencher. O mínimo para começar:

   ```
   DATABASE_URL=postgres://na_mesa:SENHA@localhost/na_mesa
   URL_PUBLICA=https://seu-dominio
   PAGAMENTO=caixa
   CADASTRO_ABERTO=nao
   ```

   Proteja o arquivo: `chmod 600 .env`

   Com `CADASTRO_ABERTO=nao`, só o administrador cria restaurantes. Depois de criar a sua conta no site, rode
   `npm run admin -- seu-email` no servidor. Para entregar um restaurante a outra pessoa, ela cria
   a própria conta em `/painel` e você informa o e-mail dela em `/admin`, Editar. Tire a linha quando quiser abrir o cadastro.

5. Gerar as telas: `npm run build`
6. Ligar e fazer voltar sozinho se o servidor reiniciar:

   ```
   pm2 start deploy/ecosystem.config.cjs
   pm2 save
   pm2 startup
   ```

   O último comando mostra uma linha para você copiar e rodar.
7. Colocar o site no ar, com HTTPS. Antes, troque SEU-DOMINIO no arquivo copiado:

   ```
   sudo cp deploy/nginx.conf /etc/nginx/sites-available/na-mesa
   sudo nano /etc/nginx/sites-available/na-mesa
   sudo ln -s /etc/nginx/sites-available/na-mesa /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d seu-dominio
   ```

8. Conferir: `https://seu-dominio/saude` deve responder `{"ok":true}`.

Para atualizar depois: faça um backup, copie os arquivos novos e rode `npm ci && npm run build && pm2 restart na-mesa`.

As tabelas são criadas e atualizadas sozinhas quando o sistema liga.
Com `PAGAMENTO=caixa` já dá para fazer o piloto no quiosque sem Pix.

## 2. Backup

Agende `deploy/backup.sh` (o exemplo está no arquivo) e copie os backups para **fora** do servidor.
Rode uma vez na mão e confira se o arquivo apareceu. Backup nunca testado não é backup.
Para restaurar em um banco vazio:

```
sudo -u postgres createdb --owner=na_mesa na_mesa_novo
pg_restore --no-owner -d "postgres://na_mesa:SENHA@localhost/na_mesa_novo" banco-AAAAMMDD-HHMMSS.dump
```

Devolva as fotos com `tar -xzf fotos-AAAAMMDD-HHMMSS.tar.gz -C uploads`, rodado na pasta do projeto. Depois troque `na_mesa` por `na_mesa_novo` no fim da
`DATABASE_URL` do `.env` e rode `pm2 restart na-mesa`. O banco antigo continua guardado até você apagar.

## 3. Pix pelo Mercado Pago

O dinheiro cai na conta de cada restaurante e a sua comissão é separada no mesmo pagamento.

1. **(você)** Criar uma aplicação em "Suas integrações", no site de desenvolvedores do Mercado Pago, com o modelo de marketplace.
2. **(você)** Na aplicação, cadastrar:
   - endereço de retorno: `https://seu-dominio/api/mercadopago/retorno`
   - PKCE ligado e permissão `offline_access`, para o acesso se renovar sozinho
   - webhook: `https://seu-dominio/api/mercadopago/webhook`, evento "Pagamentos"
3. **(você)** Colocar no `.env`: `MP_CLIENT_ID`, `MP_CLIENT_SECRET`, `MP_WEBHOOK_SEGREDO` (assinatura secreta do webhook),
   `CHAVE_SEGREDOS` (gere com `openssl rand -hex 32`) e `PAGAMENTO=mercadopago`.
4. Reiniciar. Em cada restaurante: Ajustes, "Conectar Mercado Pago".
5. A comissão de cada restaurante é definida em `/admin`.

**Antes de abrir ao público, faça estes testes com dinheiro de verdade e valor baixo.** O código foi testado contra um
servidor que imita o Mercado Pago, não contra o real:

- [ ] pagar um pedido e ver ele entrar na fila sozinho
- [ ] conferir na conta do restaurante o valor recebido, a tarifa e a comissão
- [ ] cancelar um pedido pago e ver o dinheiro voltar
- [ ] conferir o que acontece com a sua comissão no estorno
- [ ] deixar um pedido expirar e confirmar que o código não aceita mais pagamento

A documentação do Mercado Pago mostra a comissão (`application_fee`) só com exemplo de cartão. Confirme com o suporte
deles que ela vale para Pix na sua aplicação.

## 4. Entrar com Google (opcional)

**(você)** No Google Cloud, criar um ID do cliente OAuth do tipo "Aplicativo da Web", com o retorno
`https://seu-dominio/api/google/retorno`. Preencher `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`. O botão aparece sozinho.

## 5. E-mail (opcional, recomendado)

Preencher `SMTP_URL` e `EMAIL_REMETENTE`. Sem isso, "Esqueci a senha" não aparece.

## 6. Você como administrador

Crie sua conta em `/painel` e rode no servidor: `npm run admin -- seu@email`. Depois abra `/admin`.

## Antes do primeiro cliente de verdade

- [ ] nome definitivo em `src/marca.ts`, `index.html` e `public/manifest.webmanifest`
- [ ] privacidade e termos revisados por um advogado, com razão social e contato (`src/paginas/Legal.tsx`)
- [ ] conversa com o contador sobre nota fiscal
- [ ] fotos reais no cardápio
- [ ] teste de sinal nos guarda-sóis mais distantes
- [ ] uma placa impressa lida por três celulares diferentes, no sol
