# apps/mobile — The Nine Energy (iOS + Android)

Reserved for **Stage 13**. This will be a **bare React Native CLI** app (no Expo),
JavaScript + JSDoc, consuming the same `/api/v1` and `@nine/shared` package as the web.

It is intentionally **not** an npm workspace yet, so installing the web/API does not pull
React Native toolchains onto the hPanel server. It will be added to the workspace (with
Metro `watchFolders` pointing at `packages/shared`) when Stage 13 starts.
