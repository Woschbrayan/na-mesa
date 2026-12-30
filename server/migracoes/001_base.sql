-- Dinheiro sempre em centavos (inteiro). Toda tabela operacional carrega restaurante_id.
CREATE TABLE IF NOT EXISTS usuarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  email text NOT NULL UNIQUE,
  senha_hash text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessoes (
  token_hash text PRIMARY KEY,
  usuario_id uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  expira_em timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS restaurantes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  nome text NOT NULL,
  descricao text NOT NULL DEFAULT '',
  endereco text NOT NULL DEFAULT '',
  telefone text NOT NULL DEFAULT '',
  capa_url text,
  aberto boolean NOT NULL DEFAULT false,
  aceita_caixa boolean NOT NULL DEFAULT true,
  taxa_servico_pct int NOT NULL DEFAULT 10 CHECK (taxa_servico_pct BETWEEN 0 AND 20),
  ultimo_numero int NOT NULL DEFAULT 0,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS membros (
  restaurante_id uuid NOT NULL REFERENCES restaurantes ON DELETE CASCADE,
  usuario_id uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  papel text NOT NULL CHECK (papel IN ('dono', 'equipe')),
  PRIMARY KEY (restaurante_id, usuario_id)
);
-- Cliente é identificado pelo aparelho (cookie). O telefone NÃO dá acesso a nada,
-- porque não é verificado: digitar o número de outra pessoa não mostra os pedidos dela.
CREATE TABLE IF NOT EXISTS clientes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  telefone text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS categorias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurante_id uuid NOT NULL REFERENCES restaurantes ON DELETE CASCADE,
  nome text NOT NULL,
  ordem int NOT NULL DEFAULT 0,
  UNIQUE (id, restaurante_id)
);
CREATE TABLE IF NOT EXISTS itens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurante_id uuid NOT NULL REFERENCES restaurantes ON DELETE CASCADE,
  categoria_id uuid NOT NULL,
  nome text NOT NULL,
  descricao text NOT NULL DEFAULT '',
  preco_centavos int NOT NULL CHECK (preco_centavos > 0),
  foto_url text,
  setor text NOT NULL CHECK (setor IN ('cozinha', 'bar')),
  alcoolico boolean NOT NULL DEFAULT false,
  disponivel boolean NOT NULL DEFAULT true,
  minutos_preparo int NOT NULL DEFAULT 10 CHECK (minutos_preparo BETWEEN 1 AND 180),
  arquivado boolean NOT NULL DEFAULT false,
  criado_em timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (categoria_id, restaurante_id) REFERENCES categorias (id, restaurante_id)
);
CREATE TABLE IF NOT EXISTS mesas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurante_id uuid NOT NULL REFERENCES restaurantes ON DELETE CASCADE,
  nome text NOT NULL,
  token text NOT NULL UNIQUE,
  ativa boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, restaurante_id),
  UNIQUE (restaurante_id, nome)
);
CREATE TABLE IF NOT EXISTS pedidos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurante_id uuid NOT NULL REFERENCES restaurantes,
  mesa_id uuid NOT NULL,
  cliente_id uuid NOT NULL REFERENCES clientes,
  numero int NOT NULL,
  status text NOT NULL DEFAULT 'aguardando_pagamento'
    CHECK (status IN ('aguardando_pagamento', 'em_andamento', 'entregue', 'cancelado', 'expirado')),
  subtotal_centavos int NOT NULL,
  taxa_centavos int NOT NULL,
  total_centavos int NOT NULL,
  metodo text NOT NULL CHECK (metodo IN ('pix', 'caixa')),
  pagamento_status text NOT NULL DEFAULT 'pendente'
    CHECK (pagamento_status IN ('pendente', 'pago', 'estornado')),
  pagamento_ref text UNIQUE,
  pix_copia_cola text,
  chave text NOT NULL,
  motivo_cancelamento text,
  finalizado_por uuid REFERENCES usuarios,
  recebido_por uuid REFERENCES usuarios,
  criado_em timestamptz NOT NULL DEFAULT now(),
  expira_em timestamptz NOT NULL,
  pago_em timestamptz,
  finalizado_em timestamptz,
  UNIQUE (restaurante_id, numero),
  UNIQUE (cliente_id, chave),
  FOREIGN KEY (mesa_id, restaurante_id) REFERENCES mesas (id, restaurante_id)
);
CREATE INDEX IF NOT EXISTS pedidos_restaurante_status ON pedidos (restaurante_id, status, criado_em);
CREATE TABLE IF NOT EXISTS pedido_itens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id uuid NOT NULL REFERENCES pedidos ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES itens,
  nome text NOT NULL,
  preco_centavos int NOT NULL,
  quantidade int NOT NULL CHECK (quantidade BETWEEN 1 AND 50),
  observacao text NOT NULL DEFAULT '',
  setor text NOT NULL,
  alcoolico boolean NOT NULL
);
CREATE INDEX IF NOT EXISTS pedido_itens_pedido ON pedido_itens (pedido_id);
-- Um pedido vira até dois preparos (bar e cozinha), que andam e são entregues separados.
CREATE TABLE IF NOT EXISTS preparos (
  pedido_id uuid NOT NULL REFERENCES pedidos ON DELETE CASCADE,
  setor text NOT NULL CHECK (setor IN ('cozinha', 'bar')),
  status text NOT NULL DEFAULT 'novo' CHECK (status IN ('novo', 'preparando', 'pronto', 'entregue')),
  minutos_previstos int NOT NULL,
  pronto_em timestamptz,
  entregue_em timestamptz,
  PRIMARY KEY (pedido_id, setor)
);
CREATE TABLE IF NOT EXISTS chamados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurante_id uuid NOT NULL REFERENCES restaurantes ON DELETE CASCADE,
  mesa_id uuid NOT NULL REFERENCES mesas,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atendido_em timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS chamado_aberto_por_mesa ON chamados (mesa_id) WHERE atendido_em IS NULL;
