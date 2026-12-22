import type { PrismaClient } from '@prisma/client';
import type { StoredForecast, WeatherForecastStore } from '../weather/weather-sources.ts';

/** Previsão do tempo do dia, uma linha por lugar (trocada no primeiro pedido de cada dia). */
export class PrismaWeatherForecastStore implements WeatherForecastStore {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async get(key: string): Promise<StoredForecast | undefined> {
    const row = await this.prisma.weatherForecastCache.findUnique({ where: { key } });
    return row ?? undefined;
  }

  async put(record: StoredForecast): Promise<void> {
    const data = { day: record.day, provider: record.provider, payload: record.payload, fetchedAt: record.fetchedAt };
    await this.prisma.weatherForecastCache.upsert({ where: { key: record.key }, create: { key: record.key, ...data }, update: data });
  }
}
