/** The sign-out question. Unsent items stay on the phone for that account. */
export function signOutMessage(pending: number): string {
  const back = "You'll need to sign in again to see your capsules.";
  if (pending === 0) return back;
  return pending === 1
    ? `${back} 1 item hasn't uploaded yet. It stays on this phone and continues when you sign back in.`
    : `${back} ${pending} items haven't uploaded yet. They stay on this phone and continue when you sign back in.`;
}
