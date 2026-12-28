export function usePushNotifications(_userId?: string) {}

export async function canAskForPush(): Promise<boolean> {
  return false;
}

export async function requestPushPermission(_userId: string): Promise<boolean> {
  return false;
}

export async function clearPushToken(_userId: string, _accessToken: string): Promise<void> {}
