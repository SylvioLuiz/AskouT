import { useState } from 'react';
import { api } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { pct } from '../retention.ts';
import type { NowNudgeOverview } from '../types.ts';
import { ActionDialog, Badge, Loadable } from '../ui.tsx';
import type { ActionSpec } from '../ui.tsx';

const DAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

function conversion(s: { sent: number; turnedOn: number }): string {
  return s.sent === 0 ? 'nenhum enviado' : `${s.sent} enviados · ${s.turnedOn} ligaram o NOW (${pct(s.turnedOn / s.sent)})`;
}

/** "Quem topa hoje?": quando sai, se está ligado e quantos ligaram o NOW depois. */
export function NowNudgeCard() {
  const state = useAsync(() => api.nowNudges(), []);
  const [action, setAction] = useState<ActionSpec>();

  function toggle(n: NowNudgeOverview) {
    const enabled = !n.enabled;
    setAction({
      title: enabled ? 'Ligar o “Quem topa hoje?”' : 'Desligar o “Quem topa hoje?”',
      description: enabled ? <p>O convite volta a sair nos horários de pico para quem pode receber.</p> : <p>Ninguém recebe o convite até você ligar de novo.</p>,
      confirmLabel: enabled ? 'Ligar' : 'Desligar',
      danger: !enabled,
      run: () => api.setNowNudges(enabled),
    });
  }

  return (
    <Loadable state={state} empty="Sem dados." isEmpty={() => false}>
      {(n) => (
        <div className="card" style={{ maxWidth: 560 }}>
          <span className="card__label">“Quem topa hoje?” (convite para ligar o NOW)</span>
          <p style={{ margin: '4px 0' }}>
            <Badge tone={n.enabled ? 'ok' : 'neutral'}>{n.enabled ? 'Ligado' : 'Desligado'}</Badge>
          </p>
          <p className="small">
            Sai {n.slots.map((s) => `${s.weekday === 0 || s.weekday === 6 ? 'no' : 'na'} ${DAYS[s.weekday]} às ${s.hour}h`).join(', ')}
            {n.fromData ? ' (horários com mais gente ligando o NOW nas últimas 4 semanas).' : ' (horários padrão: ainda tem pouco NOW para calcular).'}
          </p>
          <p className="small">Últimos 7 dias: {conversion(n.last7)}. Últimos 28 dias: {conversion(n.last28)}.</p>
          <p className="muted small">
            No máximo {n.rules.maxPerWeek} por semana e {n.rules.minGapHours} h entre um e outro, só para quem abriu o app nos últimos {n.rules.activeDays} dias, tem amigos e não ligou o NOW no dia. Cada pessoa pode desligar em Notificações. “Ligaram” conta quem ligou o NOW em até {n.rules.conversionHours} h depois do convite.
          </p>
          <button type="button" className={n.enabled ? 'btn btn--danger' : 'btn btn--primary'} onClick={() => toggle(n)}>{n.enabled ? 'Desligar' : 'Ligar'}</button>
          {action ? <ActionDialog spec={action} onClose={() => setAction(undefined)} onDone={() => state.reload()} /> : null}
        </div>
      )}
    </Loadable>
  );
}
