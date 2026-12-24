import { useRef, useState } from 'react';
import { FlatList, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Headphones, ShieldCheck, Zap } from '../../components/icons';
import PartnerStrip from '../../components/PartnerStrip';
import { Button, Logo, Screen, T } from '../../components/ui';
import { SPACE, useTheme } from '../../theme';

const SLIDES = [
  {
    key: 'power',
    icon: Zap,
    title: 'Powering your world',
    text: 'Buy electricity tokens, data, airtime and TV in seconds, at the best rates.',
  },
  {
    key: 'secure',
    icon: ShieldCheck,
    title: '100% secure',
    text: 'Your wallet is protected by your PIN, fingerprint or Face ID.',
  },
  {
    key: 'support',
    icon: Headphones,
    title: 'Help any time',
    text: 'Chat with our support team 24/7 if anything goes wrong.',
  },
];

/** First screen for signed-out visitors: a short carousel, then sign up or sign in. */
export default function Welcome({ navigation }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const list = useRef(null);
  const pageWidth = width - SPACE(10);
  return (
    <Screen scroll={false}>
      <Logo />
      <FlatList
        keyboardShouldPersistTaps="handled"
        ref={list}
        testID="welcome-carousel"
        data={SLIDES}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, marginTop: SPACE(10) }}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / pageWidth))}
        renderItem={({ item }) => {
          const Icon = item.icon;
          return (
            <View style={{ width: pageWidth, paddingRight: SPACE(2) }} accessible>
              <View
                style={[
                  styles.icon,
                  { backgroundColor: colors.surface2, borderColor: colors.border },
                ]}
              >
                <Icon size={40} color={colors.primary} />
              </View>
              <T variant="title" style={{ marginTop: SPACE(6) }}>
                {item.title}
              </T>
              <T variant="muted" style={{ marginTop: SPACE(3), fontSize: 17, lineHeight: 25 }}>
                {item.text}
              </T>
            </View>
          );
        }}
      />
      <View style={styles.dots} accessibilityLabel={`Slide ${index + 1} of ${SLIDES.length}`}>
        {SLIDES.map((s, i) => (
          <View
            key={s.key}
            style={[
              styles.dot,
              {
                backgroundColor: i === index ? colors.primary : colors.borderStrong,
                width: i === index ? 24 : 8,
              },
            ]}
          />
        ))}
      </View>
      <View style={{ flex: 1 }} />
      <PartnerStrip />
      <View style={{ height: SPACE(6) }} />
      <Button title="Get started" onPress={() => navigation.navigate('Signup')} />
      <Button
        title="I already have an account"
        variant="secondary"
        style={{ marginTop: SPACE(3) }}
        onPress={() => navigation.navigate('Login')}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  icon: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dots: { flexDirection: 'row', marginTop: SPACE(6), gap: SPACE(2) },
  dot: { height: 8, borderRadius: 4 },
});
