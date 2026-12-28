import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { sessionStore } from '../lib/sessionStore';
import { findPeople } from '../lib/peopleSearch';

export interface UserResult { id: string; display_name: string | null; avatar_url: string | null }
export type SearchStatus = 'idle' | 'searching' | 'done' | 'failed';

const NOTHING: { status: SearchStatus; users: UserResult[] } = { status: 'idle', users: [] };

async function queryByName(pattern: string, limit: number): Promise<UserResult[]> {
  const { data, error } = await supabase
    .from('users')
    .select('id, display_name, avatar_url')
    .ilike('display_name', pattern)
    .neq('id', sessionStore.get()?.user?.id ?? '')
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

/** Search everyone by name, yourself and demo accounts left out. The caller filters blocked people. */
export function usePeopleSearch() {
  const [search, setSearchText] = useState('');
  const [found, setFound] = useState(NOTHING);
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(0); // a slow answer to an older query is dropped

  useEffect(() => () => clearTimeout(debounce.current), []);

  function setSearch(text: string) {
    setSearchText(text);
    clearTimeout(debounce.current);
    const call = ++latest.current;
    const query = text.trim();
    if (query.length < 2) { setFound(NOTHING); return; }
    setFound({ status: 'searching', users: [] });
    debounce.current = setTimeout(async () => {
      let next: typeof NOTHING;
      try {
        next = { status: 'done', users: await findPeople(queryByName, query) };
      } catch {
        next = { status: 'failed', users: [] };
      }
      if (call === latest.current) setFound(next);
    }, 300);
  }

  return { search, setSearch, status: found.status, users: found.users };
}
