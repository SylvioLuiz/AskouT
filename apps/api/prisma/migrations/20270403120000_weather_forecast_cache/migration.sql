-- Previsão do tempo guardada por lugar e por dia (no máximo uma busca por dia em cada lugar)
CREATE TABLE "WeatherForecastCache" (
    "key" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WeatherForecastCache_pkey" PRIMARY KEY ("key")
);
