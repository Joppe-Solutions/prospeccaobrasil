ALTER TABLE "imoveis" ADD COLUMN "area_construida" DECIMAL;
ALTER TABLE "imovel_documentos" ADD COLUMN "publicar" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "negocios" ADD COLUMN "base_imposto" TEXT NOT NULL DEFAULT 'total';
