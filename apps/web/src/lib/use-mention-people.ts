import { useEffect, useState } from 'react';
import { api } from '../client.ts';
import { useOptionalUser } from '../auth.tsx';
import { useDebounced } from '../hooks.ts';
import { filterMentionCandidates } from './mentions.ts';
import type { PublicProfile } from './types.ts';

const LIMIT = 6;
/** A busca geral do servidor só aceita 2 letras ou mais. */
const GLOBAL_MIN = 2;

/** Primeira página de quem a pessoa segue, guardada por conta: abre a lista na hora, já no "@" sozinho. */
const followingCache = new Map<string, Promise<PublicProfile[]>>();
function followingOf(userId: string): Promise<PublicProfile[]> {
  let cached = followingCache.get(userId);
  if (!cached) {
    cached = api
      .following(userId, { limit: 100, offset: 0 })
      .then((page) => page.items)
      .catch(() => {
        followingCache.delete(userId);
        return [];
      });
    followingCache.set(userId, cached);
  }
  return cached;
}

/** Junta as listas sem repetir pessoa, na ordem dada, até o limite. */
export function mergeMentionPeople(lists: readonly (readonly PublicProfile[])[], limit = LIMIT): PublicProfile[] {
  const seen = new Set<string>();
  const out: PublicProfile[] = [];
  for (const list of lists) {
    for (const person of list) {
      const key = person.username.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(person);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/**
 * Pessoas para completar a @menção em andamento (`query` undefined = não há menção sendo digitada).
 * Com "@" sozinho já mostra quem a pessoa segue; a partir da 1ª letra filtra essa lista na hora e completa com a busca
 * em quem ela segue no servidor (1+ letra) e com a busca geral (2+ letras).
 */
export function useMentionPeople(query: string | undefined): PublicProfile[] {
  const me = useOptionalUser();
  const myId = me?.id;
  const active = query !== undefined;
  const [following, setFollowing] = useState<PublicProfile[]>([]);
  const [remote, setRemote] = useState<{ q: string; people: PublicProfile[] }>({ q: '', people: [] });
  const debounced = useDebounced(query, 200);

  useEffect(() => {
    if (!active || !myId) return;
    let live = true;
    void followingOf(myId).then((people) => live && setFollowing(people));
    return () => {
      live = false;
    };
  }, [active, myId]);

  useEffect(() => {
    if (debounced === undefined || debounced.length === 0 || !myId) return;
    let live = true;
    const q = debounced;
    const followed = api
      .following(myId, { limit: LIMIT, offset: 0 }, q)
      .then((page) => page.items)
      .catch(() => [] as PublicProfile[]);
    const everyone = q.length >= GLOBAL_MIN ? api.searchProfiles(q, LIMIT).catch(() => [] as PublicProfile[]) : Promise.resolve([] as PublicProfile[]);
    void Promise.all([followed, everyone]).then(([a, b]) => live && setRemote({ q, people: mergeMentionPeople([a, b], LIMIT * 2) }));
    return () => {
      live = false;
    };
  }, [debounced, myId]);

  if (query === undefined) return [];
  const local = filterMentionCandidates(following, query, LIMIT);
  // Resultado do servidor só vale enquanto ainda bate com o que está digitado (o texto pode ter andado).
  const fresh = query.length > 0 && query.startsWith(remote.q) && remote.q.length > 0 ? filterMentionCandidates(remote.people, query, LIMIT * 2) : [];
  return mergeMentionPeople([local, fresh], LIMIT);
}
