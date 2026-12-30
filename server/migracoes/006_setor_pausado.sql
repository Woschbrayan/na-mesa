-- A cozinha costuma parar antes do bar. Setor pausado não recebe pedido novo; o resto continua vendendo.
ALTER TABLE restaurantes ADD COLUMN setor_pausado text CHECK (setor_pausado IN ('cozinha', 'bar'));
