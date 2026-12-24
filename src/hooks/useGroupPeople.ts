import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';
import { cache } from '../lib/cache';
import { toast } from '../lib/toast';
import { addGroupMember, removeGroupMember, GroupMemberProfile } from '../lib/groups';
import { useBlockedUsers } from './useBlockedUsers';
import { usePeopleSearch, UserResult } from './usePeopleSearch';

/** A group's members with search, add and remove, applied at once and rolled back on failure. */
export function useGroupPeople(groupId: string, source: GroupMemberProfile[] | null) {
  const [members, setMembers] = useState(source ?? []);
  const { search, setSearch, status, users } = usePeopleSearch();
  const blocked = useBlockedUsers();

  useEffect(() => { if (source) setMembers(source); }, [source]);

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
  const results = users.filter(u => !memberIds.has(u.id) && !blocked.has(u.id));

  return { members, search, setSearch, status, results, add, remove };
}
