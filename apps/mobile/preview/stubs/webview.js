import { createElement } from 'react';
import { Text, View } from 'react-native';
// A grey box with the address: the preview never loads third-party pages.
export function WebView({ source, style }) {
  return createElement(
    View,
    {
      style: [
        { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1b1b1b' },
        style,
      ],
    },
    createElement(
      Text,
      { style: { color: '#9a9a9a', padding: 24, textAlign: 'center' } },
      `Web page:\n${source?.uri}`,
    ),
  );
}
export default WebView;
