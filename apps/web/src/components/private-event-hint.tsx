import { useState } from 'react';
import { navigate } from '../router.tsx';
import { t } from '../lib/i18n/index.ts';
import { Button } from './ui.tsx';
import { Sheet } from './agenda.tsx';
import { CREATE_EVENT_PATH } from './create-chooser.tsx';

/**
 * Nada por perto (sem locais nem eventos na região): em vez de uma tela vazia, chama para criar um evento privado
 * com os amigos, com um "Como funciona" que explica o passo a passo.
 */
export function PrivateEventHint() {
  const [how, setHow] = useState(false);
  const create = () => navigate(`${CREATE_EVENT_PATH}&privado=1`);
  return (
    <section className="pehint" aria-labelledby="pehint-title">
      <h2 className="pehint__title" id="pehint-title">{t('Nada por perto? Crie o seu rolê')}</h2>
      <p className="pehint__text">{t('Monte um evento privado só entre você e seus amigos: um churrasco, um jogo, um bar no fim de semana.')}</p>
      <div className="pehint__actions">
        <Button small onClick={create}>{t('Criar evento privado')}</Button>
        <Button small variant="secondary" onClick={() => setHow(true)}>{t('Como funciona')}</Button>
      </div>
      {how ? (
        <Sheet title={t('Como funciona o evento privado')} onClose={() => setHow(false)}>
          <ol className="pehint__steps">
            <li>
              <strong>{t('Crie o evento')}</strong>
              <span>{t('Dê um nome, escolha o lugar e o horário. Não sabe a data? Faça uma votação com a turma.')}</span>
            </li>
            <li>
              <strong>{t('Convide os amigos')}</strong>
              <span>{t('Só quem você convidar vê o evento. Ele não aparece no Explorar nem para mais ninguém.')}</span>
            </li>
            <li>
              <strong>{t('Combinem tudo por lá')}</strong>
              <span>{t('Cada um confirma presença, e vocês dividem a lista de compras e as despesas no próprio evento.')}</span>
            </li>
            <li>
              <strong>{t('Depois, as fotos')}</strong>
              <span>{t('Quem foi coloca as fotos do rolê no álbum do evento, para a turma guardar.')}</span>
            </li>
          </ol>
          <Button full onClick={create}>{t('Criar evento privado')}</Button>
        </Sheet>
      ) : null}
    </section>
  );
}
