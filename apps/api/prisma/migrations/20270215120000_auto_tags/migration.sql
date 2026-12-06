-- Marcações automáticas (aprovação dispensada), desligada por padrão.
ALTER TABLE "UserSettings" ADD COLUMN "autoTags" BOOLEAN NOT NULL DEFAULT false;
