import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { distanceMeters, flashNoteProblem, flashRemainingShare, formatClock, formatCountdown, formatAge, formatApprox, formatDistance, formatKm, formatRemaining, formatTravel, placeName, placeFit, meetupStep, sortByFairness, suggestedFirst, geolocationMessage, minutesLeft } from './flash.ts';

describe('distanceMeters', () => {
  it('é zero para o mesmo ponto', () => {
    assert.equal(distanceMeters({ lat: -23.55, lng: -46.63 }, { lat: -23.55, lng: -46.63 }), 0);
  });
  it('Praça da Sé até a Avenida Paulista (MASP) fica em torno de 2,6 km', () => {
    const d = distanceMeters({ lat: -23.5503, lng: -46.6339 }, { lat: -23.5614, lng: -46.6559 });
    assert.ok(d > 2400 && d < 2800, String(d));
  });
  it('um grau de latitude vale cerca de 111 km', () => {
    const d = distanceMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
    assert.ok(Math.abs(d - 111_195) < 300, String(d));
  });
  it('é simétrica', () => {
    const a = { lat: -23.5, lng: -46.6 };
    const b = { lat: -22.9, lng: -43.2 };
    assert.equal(distanceMeters(a, b), distanceMeters(b, a));
  });
});

describe('formatDistance', () => {
  it('perto: passos de 10 m, nunca 0 m', () => {
    assert.equal(formatDistance(3), '10 m');
    assert.equal(formatDistance(84), '80 m');
  });
  it('médio: passos de 50 m', () => assert.equal(formatDistance(430), '450 m'));
  it('km com vírgula e uma casa até 10 km', () => {
    assert.equal(formatDistance(1240), '1,2 km');
    assert.equal(formatDistance(15_400), '15 km');
  });
  it('valor inválido vira traço', () => assert.equal(formatDistance(Number.NaN), '—'));
});

describe('tempo', () => {
  it('minutesLeft arredonda para cima e não fica negativo', () => {
    const now = Date.parse('2026-10-13T12:00:00Z');
    assert.equal(minutesLeft('2026-10-13T12:00:01Z', now), 1);
    assert.equal(minutesLeft('2026-10-13T11:59:00Z', now), 0);
    assert.equal(minutesLeft('lixo', now), 0);
  });
  it('formatRemaining', () => {
    assert.equal(formatRemaining(0), 'acabou');
    assert.equal(formatRemaining(5), '5 min');
    assert.equal(formatRemaining(60), '1 h');
    assert.equal(formatRemaining(95), '1 h 35 min');
  });
  it('formatAge usa o relógio do servidor', () => {
    const now = '2026-10-13T12:00:00Z';
    assert.equal(formatAge('2026-10-13T11:59:58Z', now), 'agora');
    assert.equal(formatAge('2026-10-13T11:59:30Z', now), 'há 30 s');
    assert.equal(formatAge('2026-10-13T11:56:00Z', now), 'há 4 min');
  });
});

describe('recado e permissões', () => {
  it('recado até 60 caracteres', () => {
    assert.equal(flashNoteProblem('a'.repeat(60)), undefined);
    assert.ok(flashNoteProblem('a'.repeat(61)));
  });
  it('mensagens de geolocalização', () => {
    assert.match(geolocationMessage(1, true), /bloqueada/);
    assert.match(geolocationMessage(undefined, false), /https/);
    assert.match(geolocationMessage(2, true), /sinal/);
  });
});

describe('contagem regressiva', () => {
  it('formata o tempo e a parte restante', () => {
    assert.equal(formatCountdown(118 * 60_000), '1h 58min');
    assert.equal(formatCountdown(65 * 60_000), '1h 05min');
    assert.equal(formatCountdown(42 * 60_000 + 7_000), '42min 07s');
    assert.equal(formatCountdown(0), 'acabou');
    const start = '2026-10-16T10:00:00Z';
    const end = '2026-10-16T12:00:00Z';
    assert.equal(flashRemainingShare(start, end, Date.parse('2026-10-16T10:30:00Z')), 0.75);
    assert.equal(flashRemainingShare(start, end, Date.parse('2026-10-16T13:00:00Z')), 0);
    assert.equal(flashRemainingShare(null, end, Date.parse(start)), 0);
  });
});

describe('formatKm', () => {
  it('mostra sempre em km', () => {
    assert.equal(formatKm(800), '0,8 km');
    assert.equal(formatKm(2000), '2 km');
    assert.equal(formatKm(2600), '2,6 km');
    assert.equal(formatKm(14600), '15 km');
  });
  it('nunca mostra 0 km e recusa valor inválido', () => {
    assert.equal(formatKm(20), '0,1 km');
    assert.equal(formatKm(-1), '—');
    assert.equal(formatKm(Number.NaN), '—');
  });
});

describe('formatTravel', () => {
  it('arredonda para minutos, nunca menos de 1', () => {
    assert.equal(formatTravel(20), '1 min');
    assert.equal(formatTravel(700), '12 min');
    assert.equal(formatTravel(4000), '1 h 7 min');
    assert.equal(formatTravel(7200), '2 h');
  });
});

describe('lugares entre os dois', () => {
  const item = (key: string, me: number, them: number, venueName = 'Bar', title = 'Bar') => ({ key, distanceFromMeM: me, distanceFromThemM: them, venueName, title }) as never;
  it('ordena pelo mais justo: quem fica mais longe de um dos dois perde posição', () => {
    const sorted = sortByFairness([item('a', 100, 2000), item('b', 900, 1000), item('c', 300, 400)]);
    assert.deepEqual(sorted.map((i: { key: string }) => i.key), ['c', 'b', 'a']);
  });
  it('usa o nome do local, não o título do evento; sem local, o título', () => {
    assert.equal(placeName({ venueName: 'Bar do Zé', title: 'Samba' }), 'Bar do Zé');
    assert.equal(placeName({ venueName: '  ', title: 'Praça' }), 'Praça');
  });
});

describe('formatApprox', () => {
  it('só a distância, deixando claro que é aproximada', () => {
    assert.equal(formatApprox({ km: 0, minutes: 5, mode: 'walk' }), 'menos de 1 km');
    assert.equal(formatApprox({ km: 12, minutes: 35, mode: 'car' }), 'aprox. 12 km');
  });
  it('versão curta para caber embaixo da foto', () => {
    assert.equal(formatApprox({ km: 0, minutes: 5, mode: 'walk' }, true), '<1 km');
    assert.equal(formatApprox({ km: 3, minutes: 10, mode: 'car' }, true), '~3 km');
  });
});

describe('formatClock', () => {
  it('mostra minutos e segundos, e horas quando passa de 1 h', () => {
    assert.equal(formatClock(2398_000), '39:58');
    assert.equal(formatClock(5400_000), '1:30:00');
    assert.equal(formatClock(59_500), '1:00');
    assert.equal(formatClock(0), '0:00');
  });
});

describe('placeFit', () => {
  const me = { lat: -23.5503, lng: -46.6339 }; // Sé
  const them = { lat: -23.5614, lng: -46.6559 }; // MASP
  it('lugar entre os dois fica "no caminho"', () => {
    assert.equal(placeFit(me, them, { lat: -23.556, lng: -46.645 }).fit, 'ON_WAY');
  });
  it('lugar do lado de quem está longe diz para quem fica mais longe', () => {
    const r = placeFit(me, them, { lat: -23.52, lng: -46.6 }); // perto de mim, longe dela
    assert.equal(r.fit, 'FAR_THEM');
    assert.ok(r.themM > r.meM);
    assert.equal(placeFit(me, them, { lat: -23.6, lng: -46.7 }).fit, 'FAR_ME');
  });
});

describe('meetupStep', () => {
  const a = { lat: -23.5503, lng: -46.6339 };
  const b = { lat: -23.5614, lng: -46.6559 };
  it('sem lugar combinado é combinar; com lugar, a caminho', () => {
    assert.equal(meetupStep({ me: a, them: b, destination: null }), 'PLAN');
    assert.equal(meetupStep({ me: a, them: null, destination: b }), 'GOING');
  });
  it('os dois a menos de 150 m: juntos', () => {
    assert.equal(meetupStep({ me: a, them: { lat: a.lat + 0.0005, lng: a.lng }, destination: b }), 'TOGETHER');
  });
});

describe('suggestedFirst', () => {
  const place = (key: string, venueName: string, lat: number) =>
    ({ key, source: 'GOOGLE', title: venueName, venueName, category: null, startsAt: null, endsAt: null, sample: false, lat, lng: -46.63, rating: null, ratingCount: null, photoPath: null, photoAuthor: null, mapsUri: null, distanceFromMeM: 100, distanceFromThemM: 100, distanceFromMidM: 50 }) as const;
  const card = (externalId: string, venueName: string, lat: number) => ({ source: 'GOOGLE' as const, title: venueName, venueName, lat, lng: -46.63, startsAt: null, endsAt: null, sample: false, externalId });
  it('põe os já sugeridos no topo, marca de quem é e inclui o que veio da busca', () => {
    const items = [place('a', 'Bar A', -23.5), place('b', 'Bar B', -23.51)];
    const out = suggestedFirst(items, [{ card: card('x', 'Buscado', -23.6), mine: true }, { card: card('outra-chave', 'Bar B', -23.51), mine: false }], { lat: -23.5, lng: -46.63 }, undefined);
    assert.deepEqual(out.items.map((i) => i.key), ['x', 'b', 'a']);
    assert.deepEqual([...out.mine], ['x']);
    assert.deepEqual([...out.theirs], ['b']);
    assert.ok((out.items[0]?.distanceFromMeM ?? 0) > 10_000);
  });
  it('sem sugestões, mantém a ordem', () => {
    const items = [place('a', 'Bar A', -23.5), place('b', 'Bar B', -23.51)];
    assert.deepEqual(suggestedFirst(items, [], undefined, undefined).items.map((i) => i.key), ['a', 'b']);
  });
});
