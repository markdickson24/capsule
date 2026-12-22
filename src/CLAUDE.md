# App code rules

Each rule exists because breaking it caused a real bug. Full story: [ui-and-theme](../docs/architecture/ui-and-theme.md).

- Never `Alert.alert` for a decision — it no-ops on web. Use `<ConfirmModal>`; show errors inline.
- Don't use `KeyboardAvoidingView` (broken under the New Architecture); track keyboard height manually. Some older screens (auth, reset password, profile, onboarding) still use it; don't copy them.
- `SafeAreaView` comes from `react-native-safe-area-context`; wrap `<Modal>` content in its own `SafeAreaProvider`.
- No percentage widths inside a ScrollView on iOS — use `flex: 1` + `aspectRatio`.
- Remote images use `expo-image`. `expo-file-system` comes from `expo-file-system/legacy`, native-only.
- Colors come from `useTheme()` — never hardcode the accent in app screens. Text on an accent background uses `onAccentColor` (threshold 0.38 is deliberate). `#555555` is decoration only; readable text is `#888888` or brighter.
- Icon-only touchables need `accessibilityRole="button"` + `accessibilityLabel`.
- A `PanResponder` inside a `<Modal>` needs `onStartShouldSetPanResponder`: Modal claims any touch left unclaimed at touch down, so a move-only responder never fires.
- Hooks (including the animation hooks) go before any early return. Never mix native and JS drivers on one `Animated.Value`.
- Haptics through `src/lib/haptics.ts`; external links through `openLink` (`src/lib/openLink.ts`).
- A failed user-initiated mutation must `toast.error(...)` (`toast.show` draws a success checkmark).
- People-search surfaces filter `blockStore.has(id)` and `isDemoAccountId(id)`; member/media/reaction lists don't filter demo accounts.
