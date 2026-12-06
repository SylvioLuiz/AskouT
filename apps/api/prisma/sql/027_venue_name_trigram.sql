-- Aplicar depois da 026. Pode ser rodado de novo sem erro.
-- Busca de locais tolerante a erro de digitação ("buxicho" acha "Buxixo"): a API usa word_similarity() do pg_trgm.
-- Sem a extensão, a busca segue funcionando só com o nome exato (a API ignora a parte por trigramas).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
