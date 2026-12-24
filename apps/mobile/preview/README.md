# App preview (screenshots)

The real app screens, rendered in a browser with [react-native-web](https://necolas.github.io/react-native-web/)
and demo data from `mockApi.js`. Nothing talks to a server. It is for screenshots and quick
visual checks only; it is not shipped and does not replace testing on a phone.

| Command               | What it does                                                             |
| --------------------- | ------------------------------------------------------------------------ |
| `npm run preview`     | Opens the preview at http://localhost:5173 (add `?screen=Wallet`)        |
| `npm run screenshots` | Saves every screen in `shots.mjs` to `docs/screenshots/stage-13-mobile/` |

URL options: `screen` (any screen name), `params` (JSON), `theme=light`, `signedOut=1`,
`state` (JSON: `user`, `boot`, `placements`, `routes`, `offline` overrides).

Native modules (Keychain, NetInfo, Clipboard, WebView, AsyncStorage, react-native-config)
are replaced by the small stand-ins in `stubs/`. Push notifications, biometrics and the
payment checkout can only be seen on a device.
