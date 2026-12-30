-- CreateTable
CREATE TABLE "apresentacoes_segmento" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "imovel_id" INTEGER NOT NULL,
    "segmento" TEXT NOT NULL,
    "concorrentes" TEXT,
    "gerado_em" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "criado_em" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "apresentacoes_segmento_imovel_id_fkey" FOREIGN KEY ("imovel_id") REFERENCES "imoveis" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "apresentacoes_segmento_imovel_id_segmento_key" ON "apresentacoes_segmento"("imovel_id", "segmento");
