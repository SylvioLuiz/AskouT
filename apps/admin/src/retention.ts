import type { ProportionDiff, RetentionReport, ReturnRate } from './types.ts';

export const pct = (v: number | null, digits = 1): string => (v === null ? '—' : `${(v * 100).toFixed(digits).replace('.', ',')}%`);

/** 4200 -> "4,2 s"; 75000 -> "1 min 15 s". */
export function seconds(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 60_000) return `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
  const m = Math.floor(ms / 60_000);
  return `${m} min ${Math.round((ms % 60_000) / 1000)} s`;
}

/** Diferença em pontos percentuais entre duas taxas, ou null se faltar uma. */
export function pointsDiff(a: number | null, b: number | null): number | null {
  return a === null || b === null ? null : (a - b) * 100;
}

/** Amostra pequena demais para tirar conclusão. */
export const isThin = (r: Pick<ReturnRate, 'sample'>, min: number): boolean => r.sample < min;

/** Frase honesta sobre quem viu o bloco contra quem não viu. Nunca afirma causa. */
export function returnVerdict(withReco: ReturnRate, withoutReco: ReturnRate, min: number): string {
  if (isThin(withReco, min) || isThin(withoutReco, min)) return `Poucos dados (menos de ${min} dias de uso em algum dos grupos). Espere juntar mais antes de comparar.`;
  const d = pointsDiff(withReco.rate, withoutReco.rate);
  if (d === null) return 'Sem dados.';
  const abs = Math.abs(d).toFixed(1).replace('.', ',');
  if (Math.abs(d) < 2) return `Quem viu o bloco voltou quase igual a quem não viu (diferença de ${abs} ponto percentual).`;
  return `Quem viu o bloco voltou ${abs} pontos percentuais ${d > 0 ? 'mais' : 'menos'} que quem não viu. Isso não prova causa: quem usa mais o app também vê mais o bloco.`;
}

/** Frase da diferença tratamento − controle, em pontos percentuais, com o intervalo de 95%. Só afirma efeito com amostra suficiente. */
export function experimentVerdict(d: ProportionDiff | null, thin: boolean, min: number): string {
  if (d === null) return 'Sem dados nos dois grupos ainda.';
  const p = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1).replace('.', ',')}`;
  const range = `${p(d.diff)} pontos percentuais (intervalo de 95%: ${p(d.low)} a ${p(d.high)})`;
  if (thin) return `Poucos dados (menos de ${min} pessoas em algum grupo): ${range}. Ainda é palpite.`;
  if (!d.significant) return `Diferença de ${range}. O intervalo inclui zero: não dá para dizer que o bloco muda o retorno.`;
  return `Diferença de ${range}. O intervalo não inclui zero: com quem foi sorteado, ver o bloco ${d.diff > 0 ? 'aumentou' : 'diminuiu'} o retorno.`;
}

export type RetentionKind = 'd1' | 'd7';
export type RetentionTone = 'ok' | 'warn' | 'bad' | 'neutral';

/**
 * Faixas de retorno, a partir das referências usuais de apps sociais (D1 de 25% a 40%,
 * D7 de 10% a 20%). Acima do topo é bom, entre as duas é atenção, abaixo do piso é ruim.
 */
export const RETENTION_BANDS: Record<RetentionKind, { good: number; attention: number; label: string }> = {
  d1: { good: 0.4, attention: 0.25, label: 'Voltou no dia seguinte (D1)' },
  d7: { good: 0.2, attention: 0.1, label: 'Voltou 7 dias depois (D7)' },
};

/** Cor da taxa de retorno. Sem taxa ou com amostra pequena fica neutra, para não sugerir conclusão. */
export function retentionTone(kind: RetentionKind, r: Pick<ReturnRate, 'rate' | 'sample'>, min: number): RetentionTone {
  if (r.rate === null || isThin(r, min)) return 'neutral';
  const b = RETENTION_BANDS[kind];
  if (r.rate >= b.good) return 'ok';
  if (r.rate >= b.attention) return 'warn';
  return 'bad';
}

/** Pior cor entre as taxas que já têm leitura; neutra se nenhuma tem. */
export function worstTone(tones: readonly RetentionTone[]): RetentionTone {
  const read = tones.filter((t) => t !== 'neutral');
  if (read.length === 0) return 'neutral';
  if (read.includes('bad')) return 'bad';
  if (read.includes('warn')) return 'warn';
  return 'ok';
}

export const HEALTH_TITLE: Record<RetentionTone, string> = {
  ok: 'Retenção saudável',
  warn: 'Retenção pede atenção',
  bad: 'Retenção preocupante',
  neutral: 'Poucos dados ainda',
};

export type Trend = 'up' | 'down' | 'flat' | 'none';

/**
 * Direção de uma taxa entre dois períodos. Muda só se passar de `minPoints` pontos percentuais e
 * as duas amostras tiverem tamanho mínimo; senão é "estável" ou "sem comparação".
 */
export function rateTrend(cur: Pick<ReturnRate, 'rate' | 'sample'>, prev: Pick<ReturnRate, 'rate' | 'sample'> | undefined, min: number, minPoints = 2): { trend: Trend; points: number | null } {
  if (!prev || cur.rate === null || prev.rate === null || isThin(cur, min) || isThin(prev, min)) return { trend: 'none', points: null };
  const points = (cur.rate - prev.rate) * 100;
  return { trend: Math.abs(points) < minPoints ? 'flat' : points > 0 ? 'up' : 'down', points };
}

/** Direção de uma contagem: muda só a partir de 10% de diferença. */
export function countTrend(cur: number, prev: number | null | undefined, minRatio = 0.1): { trend: Trend; ratio: number | null } {
  if (prev === null || prev === undefined) return { trend: 'none', ratio: null };
  if (prev === 0) return { trend: cur > 0 ? 'up' : 'flat', ratio: null };
  const ratio = cur / prev - 1;
  return { trend: Math.abs(ratio) < minRatio ? 'flat' : ratio > 0 ? 'up' : 'down', ratio };
}

const num1 = (v: number) => v.toFixed(1).replace('.', ',');

/** "▲ 3,2 pp" / "▼ 12%" / "= estável". */
export function trendText(t: { trend: Trend; points?: number | null; ratio?: number | null }): string {
  if (t.trend === 'none') return 'sem comparação';
  if (t.trend === 'flat') return '= estável';
  const arrow = t.trend === 'up' ? '▲' : '▼';
  if (t.points !== undefined && t.points !== null) return `${arrow} ${num1(Math.abs(t.points))} pp`;
  if (t.ratio !== undefined && t.ratio !== null) return `${arrow} ${Math.round(Math.abs(t.ratio) * 100)}%`;
  return t.trend === 'up' ? '▲ subiu' : '▼ caiu';
}

export interface Takeaway {
  tone: RetentionTone;
  text: string;
}

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** Média de pessoas ativas por dia da semana (0 = domingo), ou null para dias que não apareceram no período. */
export function weekdayAverages(daily: RetentionReport['daily']): (number | null)[] {
  const sum = Array.from({ length: 7 }, () => 0);
  const count = Array.from({ length: 7 }, () => 0);
  for (const d of daily) {
    const w = new Date(`${d.day}T12:00:00Z`).getUTCDay();
    sum[w]! += d.activeUsers;
    count[w]! += 1;
  }
  return sum.map((s, i) => (count[i] ? s / count[i]! : null));
}

/** Faixa de 3 horas seguidas com mais gente (para escolher hora de push), ou null sem dados. */
export function peakHours(byHour: readonly number[]): { start: number; end: number } | null {
  if (byHour.every((v) => v === 0)) return null;
  let best = 0;
  let bestSum = -1;
  for (let h = 0; h < 24; h++) {
    const sum = byHour[h]! + byHour[(h + 1) % 24]! + byHour[(h + 2) % 24]!;
    if (sum > bestSum) { best = h; bestSum = sum; }
  }
  return { start: best, end: (best + 3) % 24 };
}

/** Frases curtas do que os números dizem, da mais importante para a menos. Nunca afirma além dos dados. */
export function retentionTakeaways(r: RetentionReport): Takeaway[] {
  const out: Takeaway[] = [];
  const min = r.minSample;
  const p = r.previous;
  const inLabel = `nos ${r.days} dias anteriores`;

  for (const kind of ['d1', 'd7'] as const) {
    const cur = r[kind].all;
    const name = kind === 'd1' ? 'voltam no dia seguinte' : 'voltam uma semana depois';
    const b = RETENTION_BANDS[kind];
    const tone = retentionTone(kind, cur, min);
    if (tone === 'neutral') continue;
    const where = tone === 'ok' ? `acima da referência de ${pct(b.good, 0)}` : tone === 'warn' ? `entre ${pct(b.attention, 0)} e ${pct(b.good, 0)}, dá para melhorar` : `abaixo de ${pct(b.attention, 0)}, sinal de alerta`;
    let text = `${pct(cur.rate, 0)} das vezes as pessoas ${name}: ${where}.`;
    const t = rateTrend(cur, p?.[kind], min);
    if (t.trend === 'up' || t.trend === 'down') text += ` ${t.trend === 'up' ? 'Subiu' : 'Caiu'} ${num1(Math.abs(t.points!))} pontos em relação aos ${r.days} dias anteriores.`;
    out.push({ tone: t.trend === 'down' && tone === 'ok' ? 'warn' : tone, text });
  }

  if (p) {
    const t = countTrend(r.uniqueUsers, p.uniqueUsers);
    if (t.trend === 'up') out.push({ tone: 'ok', text: `Mais gente usando: ${r.uniqueUsers} pessoas no período, contra ${p.uniqueUsers} ${inLabel}.` });
    else if (t.trend === 'down') out.push({ tone: 'bad', text: `Menos gente usando: ${r.uniqueUsers} pessoas no período, contra ${p.uniqueUsers} ${inLabel}.` });
  }

  if (r.flow && r.flow.stayed + r.flow.lost > 0) {
    const kept = r.flow.stayed / (r.flow.stayed + r.flow.lost);
    const tone: RetentionTone = r.flow.stayed + r.flow.lost < 10 ? 'neutral' : kept >= 0.6 ? 'ok' : kept >= 0.4 ? 'warn' : 'bad';
    out.push({ tone, text: `De quem usou ${inLabel}, ${r.flow.stayed} continuaram e ${r.flow.lost} sumiram (${pct(kept, 0)} ficaram).${r.flow.lost > 0 ? ' Vale um push ou convite chamando quem sumiu.' : ''}` });
  }

  const total = r.frequency.once + r.frequency.few + r.frequency.often;
  if (total >= 10) {
    const once = r.frequency.once / total;
    if (once >= 0.5) out.push({ tone: 'warn', text: `${pct(once, 0)} das pessoas apareceram só 1 dia no período. Falta um motivo para voltar.` });
    else if (r.frequency.often / total >= 0.3) out.push({ tone: 'ok', text: `${pct(r.frequency.often / total, 0)} das pessoas usaram o app 4 dias ou mais: tem um grupo fiel.` });
  }

  const reco = r.sources.RECO.ctr;
  const feed = r.sources.FEED.ctr;
  if (reco !== null && feed !== null && feed > 0 && r.sources.RECO.impressions >= 100 && r.sources.FEED.impressions >= 100) {
    const ratio = reco / feed;
    if (ratio >= 1.2) out.push({ tone: 'ok', text: `O bloco “Para você” é aberto ${num1(ratio)}× mais que o feed: as recomendações estão acertando.` });
    else if (ratio <= 0.8) out.push({ tone: 'warn', text: `O bloco “Para você” é aberto menos que o feed (${pct(reco)} contra ${pct(feed)}): as recomendações podem estar fracas.` });
  }

  const peak = peakHours(r.byHour);
  const wd = weekdayAverages(r.daily);
  const best = wd.reduce<number>((bi, v, i) => (v !== null && (wd[bi] === null || v > wd[bi]!) ? i : bi), 0);
  if (peak && wd[best]) out.push({ tone: 'neutral', text: `O app é mais usado ${WEEKDAYS[best] === 'sábado' || WEEKDAYS[best] === 'domingo' ? 'no' : 'na'} ${WEEKDAYS[best]} e entre ${peak.start}h e ${peak.end}h: bom momento para pushes e novidades.` });

  return out;
}
