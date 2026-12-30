-- Para limitar conversas novas por mesa e deixar a equipe silenciar quem abusa.
ALTER TABLE conversas ADD COLUMN criada_em timestamptz NOT NULL DEFAULT now(), ADD COLUMN silenciada boolean NOT NULL DEFAULT false;
