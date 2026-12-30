-- Fotos do lugar, mostradas na página do restaurante
ALTER TABLE restaurantes ADD COLUMN fotos jsonb NOT NULL DEFAULT '[]';
