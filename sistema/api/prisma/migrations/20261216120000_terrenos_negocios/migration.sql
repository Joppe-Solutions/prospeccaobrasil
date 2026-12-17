-- AlterTable
ALTER TABLE "imoveis" ADD COLUMN "area_recuo" DECIMAL;
ALTER TABLE "imoveis" ADD COLUMN "medidas_terreno" TEXT;
ALTER TABLE "imoveis" ADD COLUMN "perimetro" DECIMAL;

-- AlterTable
ALTER TABLE "oportunidades" ADD COLUMN "proposta_aluguel" DECIMAL;
ALTER TABLE "oportunidades" ADD COLUMN "proposta_cdu" DECIMAL;
ALTER TABLE "oportunidades" ADD COLUMN "proposta_metodo" TEXT;

-- CreateTable
CREATE TABLE "negocios" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "empresa_id" INTEGER NOT NULL,
    "imovel_id" INTEGER NOT NULL,
    "parceiro_id" INTEGER,
    "tipo" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "fechamento" TEXT,
    "percentual" DECIMAL NOT NULL,
    "aliquota" DECIMAL NOT NULL,
    "receitas" JSONB NOT NULL,
    "despesas" JSONB NOT NULL,
    "versao" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "negocios_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "negocios_imovel_id_fkey" FOREIGN KEY ("imovel_id") REFERENCES "imoveis" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "negocios_parceiro_id_fkey" FOREIGN KEY ("parceiro_id") REFERENCES "parceiros" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "revisoes_negocios" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "negocio_id" INTEGER NOT NULL,
    "criado_em" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usuario_id" INTEGER NOT NULL,
    "dados" JSONB NOT NULL,
    CONSTRAINT "revisoes_negocios_negocio_id_fkey" FOREIGN KEY ("negocio_id") REFERENCES "negocios" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "aliquotas" (
    "tipo" TEXT NOT NULL PRIMARY KEY,
    "percentual" DECIMAL NOT NULL
);

