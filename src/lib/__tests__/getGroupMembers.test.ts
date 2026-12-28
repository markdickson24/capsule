import { getGroupMembers } from '../groups';

let mockAnswer: any;
jest.mock('../supabase', () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => Promise.resolve(mockAnswer) }) }) },
}));

test('a failed read throws, so it is never cached as an empty group', async () => {
  mockAnswer = { data: null, error: { message: 'TypeError: Network request failed', code: '' } };
  await expect(getGroupMembers('g1')).rejects.toMatchObject({ message: 'TypeError: Network request failed' });
  mockAnswer = { data: [{ user_id: 'a' }], error: null };
  expect(await getGroupMembers('g1')).toEqual([{ user_id: 'a' }]);
});
