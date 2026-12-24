import { cache } from '../cache';
import { fetchGroupPreview, joinGroup } from '../joinGroup';

const mockRpc = jest.fn();
jest.mock('../supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));
jest.mock('../sentry', () => ({ reportError: jest.fn() }));

const KEYS = ['groups', 'capsules', 'profile', 'home-invites'];
const seed = () => KEYS.forEach(k => cache.set(k, 1));
const cached = () => KEYS.filter(k => cache.get(k) !== null);

test('a preview is mapped, "not found" is null and a failed load throws', async () => {
  mockRpc.mockResolvedValueOnce({
    data: [{
      group_id: 'g', name: 'Owen Hall', owner_name: 'Sam', member_count: 142, is_full: false, opens_at: null,
      recurrence_interval: 'weekly', early_look: true, already_member: false, has_last: true, current_capsule_id: 'c',
    }],
    error: null,
  });
  expect(await fetchGroupPreview('owen-hall')).toEqual({
    groupId: 'g', name: 'Owen Hall', ownerName: 'Sam', memberCount: 142, isFull: false, opensAt: null,
    recurrence: 'weekly', earlyLook: true, alreadyMember: false, hasLast: true, currentCapsuleId: 'c',
  });
  expect(mockRpc).toHaveBeenCalledWith('group_join_preview', { p_code: 'owen-hall' });
  mockRpc.mockResolvedValueOnce({ data: [], error: null });
  expect(await fetchGroupPreview('nope')).toBeNull();
  mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
  await expect(fetchGroupPreview('owen-hall')).rejects.toBeTruthy();
});

test.each(['joined', 'already'])('%s clears the cached lists', async status => {
  seed();
  mockRpc.mockResolvedValueOnce({ data: [{ status, group_id: 'g', capsule_id: null }], error: null });
  expect(await joinGroup('abc')).toEqual({ status, groupId: 'g' });
  expect(cached()).toEqual([]);
});

test.each(['full', 'removed', 'not_found'])('%s is passed on and clears nothing', async status => {
  seed();
  const groupId = status === 'not_found' ? null : 'g';
  mockRpc.mockResolvedValueOnce({ data: [{ status, group_id: groupId, capsule_id: null }], error: null });
  expect(await joinGroup('abc')).toEqual(groupId ? { status, groupId } : { status });
  expect(cached()).toEqual(KEYS);
});

test('an error is "failed"', async () => {
  mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
  expect(await joinGroup('abc')).toEqual({ status: 'failed' });
  mockRpc.mockRejectedValueOnce(new Error('network'));
  expect(await joinGroup('abc')).toEqual({ status: 'failed' });
});
