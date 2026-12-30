-- Tipo da casa: muda capa padrão, ícone e filtro da página inicial.
ALTER TABLE restaurantes ADD COLUMN tipo text NOT NULL DEFAULT 'restaurante'
  CHECK (tipo IN ('restaurante', 'bar', 'quiosque', 'lanchonete', 'pizzaria', 'cafeteria', 'japones', 'doceria'));
-- Quem abre pelo site, sem ler o QR Code, pode dizer em que mesa está. Só no Pix: a equipe não vê nada antes de pagar.
ALTER TABLE restaurantes ADD COLUMN escolher_lugar boolean NOT NULL DEFAULT true;
ALTER TABLE pedidos ADD COLUMN sem_qr boolean NOT NULL DEFAULT false;
