import { Linking, Pressable, Share, StyleSheet, View } from 'react-native';
import { T } from './ui';
import { SPACE, useTheme } from '../theme';

/**
 * Share a referral or marketer link to WhatsApp, Facebook, X, Telegram, SMS or email, or any
 * other app through "More". WhatsApp opens its chat picker, where several chats can be ticked.
 */
export function shareLinks(message, url) {
  const e = encodeURIComponent;
  return [
    {
      key: 'whatsapp',
      label: 'WhatsApp',
      app: `whatsapp://send?text=${e(message)}`,
      web: `https://wa.me/?text=${e(message)}`,
    },
    {
      key: 'facebook',
      label: 'Facebook',
      web: `https://www.facebook.com/sharer/sharer.php?u=${e(url)}`,
    },
    { key: 'x', label: 'X', web: `https://x.com/intent/post?text=${e(message)}` },
    {
      key: 'telegram',
      label: 'Telegram',
      app: `tg://msg?text=${e(message)}`,
      web: `https://t.me/share/url?url=${e(url)}&text=${e(message)}`,
    },
    { key: 'sms', label: 'SMS', app: `sms:?body=${e(message)}` },
    {
      key: 'email',
      label: 'Email',
      app: `mailto:?subject=${e('Join me on The Nine Energy')}&body=${e(message)}`,
    },
  ];
}

async function open(t) {
  try {
    await Linking.openURL(t.app || t.web);
  } catch {
    if (t.app && t.web) await Linking.openURL(t.web).catch(() => {});
  }
}

export default function ShareRow({ message, url }) {
  const { colors } = useTheme();
  const chip = ({ pressed }) => [
    styles.chip,
    {
      borderColor: colors.border,
      backgroundColor: colors.surface2 || colors.card,
      opacity: pressed ? 0.7 : 1,
    },
  ];
  return (
    <View style={{ marginTop: SPACE(4) }}>
      <T variant="muted" style={{ marginBottom: SPACE(2) }}>
        Share to
      </T>
      <View style={styles.row}>
        {shareLinks(message, url).map((t) => (
          <Pressable
            key={t.key}
            testID={`share-${t.key}`}
            accessibilityRole="button"
            onPress={() => open(t)}
            style={chip}
          >
            <T>{t.label}</T>
          </Pressable>
        ))}
        <Pressable
          testID="share-more"
          accessibilityRole="button"
          onPress={() => Share.share({ message })}
          style={chip}
        >
          <T>More…</T>
        </Pressable>
      </View>
      <T variant="small" style={{ marginTop: SPACE(2) }}>
        On WhatsApp you can tick several chats at once, or post it to your Status.
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE(2) },
  chip: {
    minHeight: 44,
    paddingHorizontal: SPACE(4),
    borderRadius: 22,
    borderWidth: 1,
    justifyContent: 'center',
  },
});
