-- Uma conversa por cliente em cada restaurante. As marcas guardam até qual mensagem cada lado recebeu e leu.
CREATE TABLE conversas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurante_id uuid NOT NULL REFERENCES restaurantes ON DELETE CASCADE,
  cliente_id uuid NOT NULL REFERENCES clientes ON DELETE CASCADE,
  mesa_id uuid REFERENCES mesas ON DELETE SET NULL,
  cliente_recebeu bigint NOT NULL DEFAULT 0,
  cliente_leu bigint NOT NULL DEFAULT 0,
  equipe_recebeu bigint NOT NULL DEFAULT 0,
  equipe_leu bigint NOT NULL DEFAULT 0,
  ultima_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (restaurante_id, cliente_id)
);
CREATE INDEX conversas_recentes ON conversas (restaurante_id, ultima_em DESC);
CREATE INDEX conversas_cliente ON conversas (cliente_id);
-- A foto fica aqui, e não na pasta pública: só quem está na conversa pode ver, e ela some junto com a mensagem.
CREATE TABLE mensagens (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversa_id uuid NOT NULL REFERENCES conversas ON DELETE CASCADE,
  autor text NOT NULL CHECK (autor IN ('cliente', 'equipe')),
  usuario_id uuid REFERENCES usuarios ON DELETE SET NULL,
  chave text NOT NULL,
  texto text NOT NULL DEFAULT '',
  foto bytea,
  foto_l int,
  foto_a int,
  criada_em timestamptz NOT NULL DEFAULT now(),
  CHECK (texto <> '' OR foto IS NOT NULL),
  UNIQUE (conversa_id, autor, chave)
);
CREATE INDEX mensagens_conversa ON mensagens (conversa_id, id DESC);
CREATE INDEX mensagens_antigas ON mensagens (criada_em);
