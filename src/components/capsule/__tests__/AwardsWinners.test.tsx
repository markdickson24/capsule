import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import AwardsWinners from '../AwardsWinners';

const category = (id: string, label: string, target_type: 'person' | 'media') => ({ id, label, target_type });
const won = (category_id: string, target_user_id: string | null, target_media_id: string | null) =>
  ({ category_id, target_user_id, target_media_id, vote_count: 2 });
const photo = (id: string, uploaderId: string, isVideo = false) =>
  ({ id, uploaderId, url: `https://x/${id}`, thumbUrl: `https://x/${id}`, cacheKey: `${id}:full`, isVideo });

const awards = {
  phase: 'winners',
  live: [
    category('hero', 'Best shot', 'media'),
    category('mine', 'Life of the party', 'person'),
    category('theirs', 'Early bird', 'person'),
    category('video', 'Best video', 'media'),
  ],
  winners: [won('hero', null, 'p1'), won('mine', 'me', null), won('theirs', 'sam', null), won('video', null, 'v1')],
} as any;

async function open(onShareAward?: jest.Mock) {
  const onOpenPhoto = jest.fn();
  sessionStore.set({ user: { id: 'me' } } as any);
  await render(
    <AllProviders>
      <AwardsWinners
        awards={awards}
        members={[{ id: 'me', name: 'Me', avatarUrl: null }, { id: 'sam', name: 'Sam', avatarUrl: null }]}
        photos={[photo('p1', 'me'), photo('v1', 'me', true)]}
        onOpenPhoto={onOpenPhoto}
        onShareAward={onShareAward}
      />
    </AllProviders>,
  );
  return onOpenPhoto;
}

test('a share button only on the awards I won, and it never presses the card', async () => {
  const share = jest.fn();
  const onOpenPhoto = await open(share);
  // My photo (the big card) and my person award; not Sam's, not my video.
  const buttons = screen.getAllByLabelText('Share your award');
  expect(buttons).toHaveLength(2);
  await fireEvent.press(buttons[0]);
  expect(share).toHaveBeenLastCalledWith({ label: 'Best shot', lead: 'My friends voted my photo', photoId: 'p1' });
  await fireEvent.press(buttons[1]);
  expect(share).toHaveBeenLastCalledWith({ label: 'Life of the party', lead: 'My friends voted me', photoId: null });
  expect(onOpenPhoto).not.toHaveBeenCalled();
});

test('no buttons when there is nothing to share with', async () => {
  await open();
  expect(screen.queryByLabelText('Share your award')).toBeNull();
});
