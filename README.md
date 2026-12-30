# Na Mesa (nome provisório)

Pedido e pagamento por QR Code para restaurantes, bares, lanchonetes, pizzarias, cafés e quiosques.

- A ideia, as decisões e o que falta: [docs/PROJETO.md](docs/PROJETO.md)
- Treinar a equipe: [docs/EQUIPE.md](docs/EQUIPE.md)
- Colocar na internet, ligar o Pix, o Google e o e-mail: [docs/PUBLICAR.md](docs/PUBLICAR.md)

## Rodar

Precisa de Node 22 e Postgres ligado. Na primeira vez:

```bash
npm install
npm run db:criar
npm run db:demo
```

Depois, sempre:

```bash
npm run dev
```

- Cliente: http://localhost:5210
- Painel: http://localhost:5210/painel (login de teste em `server/demo.ts`)
- No painel, em **Mesas**, clique em uma placa e em "Abrir como cliente nesta mesa".
- Página para vender aos restaurantes: http://localhost:5210/para-restaurantes
- Administração da plataforma: `npm run admin -- dono@teste.local` e abra http://localhost:5210/admin

`npm run db:demo` apaga e recria **só** os seis restaurantes de teste (quiosque, lanchonete, restaurante, bar, cafeteria e japonês), com QR Codes novos.
`npm run db:turno -- 40` simula 40 clientes pedindo ao mesmo tempo no quiosque de teste.

## Testar no celular

Com o celular e o computador no mesmo Wi-Fi:

```bash
npm run dev:celular
```

Abra o painel, vá em **Mesas** e leia um QR Code na tela. Neste modo, qualquer pessoa na mesma
rede consegue abrir o sistema: use só em rede de confiança.

## Conferir

```bash
npm test
npm run build
```

## Impressora de comandas

No tablet ou computador ligado à impressora térmica de 80 mm, escolha Tudo, Cozinha ou Bar e toque no botão da impressora
em Pedidos: cada pedido novo desse setor sai sozinho. O navegador abre a janela de impressão a cada comanda; para sair direto, abra o Chrome
com a opção `--kiosk-printing`. Ligue um aparelho por setor, senão sai comanda repetida.

## Onde fica cada coisa

| Caminho | Conteúdo |
|---|---|
| `server/migracoes/` | Tabelas do banco. Nunca edite um arquivo já publicado: crie o próximo número |
| `server/pedidos.ts` | Regras do pedido: criar, pagar, preparar, cancelar, devolver, expirar |
| `server/conversas.ts` | Regras do chat |
| `server/provedores/` | Pix: Mercado Pago e simulado, com o mesmo contrato |
| `server/rotas-*.ts` | API: cliente, painel, contas, Mercado Pago, administração |
| `server/tests/` | Testes, cada arquivo com seu próprio banco |
| `src/cliente`, `src/painel`, `src/paginas` | Telas |
| `src/conversa.tsx`, `src/chat.css` | Chat usado pelo cliente e pela equipe |
| `src/movimento.tsx`, `src/movimento.css` | Animações, avisos e perguntas de confirmação |
| `src/tipos.ts`, `public/capas/` | Tipos de casa e a foto de exemplo de cada um |
| `src/marca.ts` | Nome do produto |
| `deploy/` | Publicação e backup |
| `uploads/` | Fotos enviadas (fora do Git; incluídas no backup) |
