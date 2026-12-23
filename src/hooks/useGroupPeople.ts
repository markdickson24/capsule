import { useEffect, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import { supabase } from '../lib/supabase';
import { sessionStore } from '../lib/sessionStore';
import { cache } from '../lib/cache';
import { toast } from '../lib/toast';
import { isDemoAccountId } from '../lib/demoAccounts';
import { addGroupMember, removeGroupMember, GroupMemberProfile } from '../lib/groups';
import { useBlockedUsers } from './useBlockedUsers';

export interface UserResult { id: string; display_name: string | null; avatar_url: string | null }
export type SearchStatus = 'idle' | 'searching' | 'done' | 'failed';

const NOTHING: { status: SearchStatus; users: UserResult[] } = { status: 'idle', users: [] };

/** A group's members with search, add and remove, applied at once and rolled back on failure. */
export function useGroupPeople(groupId: string, source: GroupMemberProfile[] | null) {
  const [members, setMembers] = useState(source ?? []);
  const [search, setSearchText] = useState('');
  const [found, setFound] = useState(NOTHING);
  const blocked = useBlockedUsers();
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(0); // a slow answer to an older query is dropped

  useEffect(() => { if (source) setMembers(source); }, [source]);
  useEffect(() => () => clearTimeout(debounce.current), []);

  function setSearch(text: string) {
    setSearchText(text);
    clearTimeout(debounce.current);
    const call = ++latest.current;
    const query = text.trim();
    if (query.length < 2) { setFound(NOTHING); return; }
    setFound({ status: 'searching', users: [] });
    debounce.current = setTimeout(async () => {
      const { data, error } = await supabase
        .from('users')
        .select('id, display_name, avatar_url')
        .ilike('display_name', `%${query}%`)
        .neq('id', sessionStore.get()?.user?.id ?? '')
        .limit(15);
      if (call !== latest.current) return;
      if (error) { setFound({ status: 'failed', users: [] }); return; }
      setFound({ status: 'done', users: (data ?? []).filter((u: UserResult) => !isDemoAccountId(u.id)) });
    }, 300);
  }

  function invalidate() {
    cache.invalidate('groups', `group:${groupId}`, `group-members:${groupId}`);
  }

  async function add(user: UserResult) {
    Keyboard.dismiss();
    setSearch('');
    setMembers(prev => [...prev, { user_id: user.id, joined_at: new Date().toISOString(), users: { display_name: user.display_name, avatar_url: user.avatar_url } }]);
    const { error } = await addGroupMember(groupId, user.id);
    if (error) {
      setMembers(prev => prev.filter(m => m.user_id !== user.id));
      toast.error("Couldn't add that member — try again.");
      return;
    }
    invalidate();
  }

  async function remove(userId: string) {
    const removed = members.find(m => m.user_id === userId);
    setMembers(prev => prev.filter(m => m.user_id !== userId));
    const { error } = await removeGroupMember(groupId, userId);
    if (error) {
      if (removed) setMembers(prev => prev.some(m => m.user_id === userId) ? prev : [...prev, removed]);
      toast.error("Couldn't remove that member — try again.");
      return;
    }
    invalidate();
  }

  const memberIds = new Set(members.map(m => m.user_id));
  const results = found.users.filter(u => !memberIds.has(u.id) && !blocked.has(u.id));

  return { members, search, setSearch, status: found.status, results, add, remove };
}
