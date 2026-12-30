-- Estoque por quantidade. NULL = sem contagem. "contado" marca o que saiu do estoque, para devolver só isso se cancelar.
ALTER TABLE itens ADD COLUMN estoque int CHECK (estoque >= 0);
ALTER TABLE pedido_itens ADD COLUMN contado boolean NOT NULL DEFAULT false;
