import { Prisma } from '@prisma/client';

/**
 * Texto da coluna sem acento e em minúsculas, como o `fold()` da busca: "Feira Mística" vira "feira mistica".
 * `normalize(..., NFC)` junta o acento separado (texto colado do Instagram/iPhone às vezes vem com o acento como
 * caractere à parte) e as maiúsculas acentuadas também viram minúsculas sem acento, mesmo se o banco não souber
 * baixar a caixa delas.
 */
export function foldedSql(column: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`translate(lower(normalize(${column}, NFC)), 'áàâãäåéèêëíìîïóòôõöúùûüçñýÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑÝ', 'aaaaaaeeeeiiiiooooouuuucnyaaaaaaeeeeiiiiooooouuuucny')`;
}
