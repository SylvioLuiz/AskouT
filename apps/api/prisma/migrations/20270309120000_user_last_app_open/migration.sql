-- Última vez que a pessoa abriu o app (web ou celular), para a gestão ver em Pessoas.
ALTER TABLE "User" ADD COLUMN "lastAppOpenAt" TIMESTAMP(3);
