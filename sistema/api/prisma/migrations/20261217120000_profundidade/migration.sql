ALTER TABLE "imoveis" ADD COLUMN "profundidade" DECIMAL;
UPDATE "imoveis" SET "profundidade" = CAST(json_extract("medidas_terreno", '$.profundidade') AS REAL)
WHERE "categoria" = 'terreno' AND json_valid("medidas_terreno") AND json_extract("medidas_terreno", '$.profundidade') > 0;
