import { fetchJoinPreview } from '../joinCapsule';

let mockAnswer: { data: unknown; error: unknown };
jest.mock('../supabase', () => ({ supabase: { rpc: () => Promise.resolve(mockAnswer) } }));
jest.mock('../sentry', () => ({ reportError: jest.fn() }));

describe('fetchJoinPreview', () => {
  // No signal: supabase-js resolves with `error` set, it does not throw.
  it('throws when the lookup fails', async () => {
    mockAnswer = { data: null, error: { message: 'TypeError: Network request failed' } };
    await expect(fetchJoinPreview('cap-1')).rejects.toMatchObject({ message: 'TypeError: Network request failed' });
  });

  // A mangled link: the id is not a uuid, so retrying can never help.
  it('is null for an id that is not a uuid', async () => {
    mockAnswer = { data: null, error: { code: '22P02' } };
    await expect(fetchJoinPreview('nope')).resolves.toBeNull();
  });

  it('is null when there is no such capsule', async () => {
    mockAnswer = { data: [], error: null };
    await expect(fetchJoinPreview('cap-1')).resolves.toBeNull();
  });

  it('returns the preview', async () => {
    mockAnswer = { data: [{ id: 'cap-1', title: 'Beach trip', member_count: 2 }], error: null };
    await expect(fetchJoinPreview('cap-1')).resolves.toMatchObject({ id: 'cap-1', title: 'Beach trip', memberCount: 2 });
  });
});
