# Plan: Live Activity redesign and widgets

Spec: `docs/superpowers/specs/2026-12-23-live-activity-widgets-design.md` (the contract; change it there first).

| # | Task | Files it owns |
|---|---|---|
| 1 | Pure TS + Tier 0 tests | `src/lib/widgetSnapshot*`, `src/lib/liveActivityPlan*`, `src/lib/deepLinkRoute*`, `src/lib/liveActivityAttributes.test.ts` |
| 2 | Native module, shared Swift, target config, icons | `modules/expo-live-activity/**`, `targets/liveactivity/{expo-target.config.js,Assets.xcassets,CapsuleWidgetData.swift}` |
| 3 | Live Activity and Dynamic Island | `targets/liveactivity/{CapsuleStyle,LiveActivityLogic,CapsuleLiveActivity}.swift` |
| 4 | Widgets, and a Swift contract test | `targets/liveactivity/{WidgetLogic,CapsuleWidgets}.swift`, `src/lib/widgetContract.test.ts` |
| 5 | Sync hook, sign-out, callers | `src/hooks/**`, `src/lib/sharedCovers.ts`, `App.tsx`, `CapsuleDetailScreen.tsx` |
| 6 | Docs | `docs/architecture/**`, `CLAUDE.md` |

Tasks 1 and 2 run together, then 3, 4 and 5 together, then 6. The orchestrator commits after each.

Checks: `npm run test:lib`, `npm run test:components`, `npm run typecheck`; `expo prebuild` and a simulator build; every state rendered and compared with Figma.
