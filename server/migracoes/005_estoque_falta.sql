-- Pedidos já feitos podem pedir mais do que a contagem achou. O saldo negativo guarda essa falta, para um cancelamento não inventar estoque.
ALTER TABLE itens DROP CONSTRAINT itens_estoque_check;
