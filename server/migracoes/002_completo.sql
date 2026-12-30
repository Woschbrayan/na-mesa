-- Contas: entrar com Google, recuperar senha, administrador da plataforma
ALTER TABLE usuarios ALTER COLUMN senha_hash DROP NOT NULL;
ALTER TABLE usuarios ADD COLUMN google_sub text UNIQUE;
ALTER TABLE usuarios ADD COLUMN email_verificado boolean NOT NULL DEFAULT false;
ALTER TABLE usuarios ADD COLUMN admin boolean NOT NULL DEFAULT false;
CREATE TABLE recuperacoes (
  token_hash text PRIMARY KEY,
  usuario_id uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  expira_em timestamptz NOT NULL
);
-- Ida e volta de login externo (Google) e de conexão com o Mercado Pago
CREATE TABLE autorizacoes (
  estado_hash text PRIMARY KEY,
  tipo text NOT NULL,
  dados jsonb NOT NULL,
  expira_em timestamptz NOT NULL
);
-- Cliente pode ter mais de um aparelho quando entra com Google
ALTER TABLE clientes ADD COLUMN google_sub text UNIQUE;
CREATE TABLE sessoes_cliente (
  token_hash text PRIMARY KEY,
  cliente_id uuid NOT NULL REFERENCES clientes ON DELETE CASCADE,
  criado_em timestamptz NOT NULL DEFAULT now()
);
INSERT INTO sessoes_cliente (token_hash, cliente_id) SELECT token_hash, id FROM clientes;
ALTER TABLE clientes DROP COLUMN token_hash;

ALTER TABLE restaurantes ADD COLUMN horarios jsonb;
ALTER TABLE restaurantes ADD COLUMN fuso text NOT NULL DEFAULT 'America/Sao_Paulo';
ALTER TABLE restaurantes ADD COLUMN suspenso boolean NOT NULL DEFAULT false;
-- Comissão da plataforma em centésimos de por cento (250 = 2,5%)
ALTER TABLE restaurantes ADD COLUMN comissao_bp int NOT NULL DEFAULT 0 CHECK (comissao_bp BETWEEN 0 AND 3000);
ALTER TABLE restaurantes ADD COLUMN mp_usuario text;
ALTER TABLE restaurantes ADD COLUMN mp_acesso_cifrado text;
ALTER TABLE restaurantes ADD COLUMN mp_renovacao_cifrada text;
ALTER TABLE restaurantes ADD COLUMN mp_expira_em timestamptz;

-- Adicionais e variações: [{id, nome, minimo, maximo, opcoes: [{id, nome, preco_centavos, disponivel}]}]
ALTER TABLE itens ADD COLUMN grupos jsonb NOT NULL DEFAULT '[]';
ALTER TABLE itens ADD COLUMN ordem int NOT NULL DEFAULT 0;
UPDATE itens i SET ordem = n.n FROM (SELECT id, row_number() OVER (PARTITION BY categoria_id ORDER BY criado_em) AS n FROM itens) n WHERE n.id = i.id;
ALTER TABLE pedido_itens ADD COLUMN opcoes jsonb NOT NULL DEFAULT '[]';

-- Pedido lançado pela equipe não tem cadastro de cliente
ALTER TABLE pedidos ALTER COLUMN cliente_id DROP NOT NULL;
ALTER TABLE pedidos ADD COLUMN cliente_nome text NOT NULL DEFAULT '';
ALTER TABLE pedidos ADD COLUMN lancado_por uuid REFERENCES usuarios;
ALTER TABLE pedidos ADD COLUMN comissao_centavos int NOT NULL DEFAULT 0;
ALTER TABLE pedidos ADD COLUMN nota int CHECK (nota BETWEEN 1 AND 5);
ALTER TABLE pedidos ADD COLUMN comentario text;
ALTER TABLE pedidos ADD COLUMN estorno_tentativas int NOT NULL DEFAULT 0;
ALTER TABLE pedidos ADD COLUMN estorno_erro text;
ALTER TABLE pedidos ADD COLUMN estorno_proxima timestamptz;
ALTER TABLE pedidos ADD COLUMN conferido_em timestamptz;
ALTER TABLE pedidos DROP CONSTRAINT pedidos_pagamento_status_check;
ALTER TABLE pedidos ADD CONSTRAINT pedidos_pagamento_status_check
  CHECK (pagamento_status IN ('pendente', 'pago', 'estorno_pendente', 'estornado'));
UPDATE pedidos p SET cliente_nome = c.nome FROM clientes c WHERE c.id = p.cliente_id;
CREATE UNIQUE INDEX pedidos_equipe_chave ON pedidos (restaurante_id, chave) WHERE cliente_id IS NULL;
CREATE INDEX pedidos_estorno ON pedidos (estorno_proxima) WHERE pagamento_status = 'estorno_pendente';
CREATE INDEX pedidos_pago_em ON pedidos (restaurante_id, pago_em);

-- Quantas pessoas abriram o cardápio na mesa (só contagem, sem identificar ninguém)
CREATE TABLE visitas (
  restaurante_id uuid NOT NULL REFERENCES restaurantes ON DELETE CASCADE,
  dia date NOT NULL,
  aberturas int NOT NULL DEFAULT 0,
  PRIMARY KEY (restaurante_id, dia)
);
CREATE TABLE auditoria (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  restaurante_id uuid NOT NULL REFERENCES restaurantes ON DELETE CASCADE,
  usuario_id uuid REFERENCES usuarios,
  acao text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auditoria_restaurante ON auditoria (restaurante_id, criado_em DESC);
