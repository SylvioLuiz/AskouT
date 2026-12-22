-- Acessos dos sites somados por dia (contagem anônima, sem IP nem cookie)
CREATE TABLE "SiteVisitCount" (
    "site" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "dim" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,
    "sessions" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SiteVisitCount_pkey" PRIMARY KEY ("site","day","dim","key")
);
