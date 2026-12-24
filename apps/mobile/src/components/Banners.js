import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { Megaphone, X } from './icons';
import { Button, T } from './ui';
import { imageUri, openCta, seenThisSession, track, usePlacements } from '../lib/placements';
import { RADIUS, SPACE, useTheme } from '../theme';

export function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.().then(setReduce, () => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduce);
    return () => sub?.remove?.();
  }, []);
  return reduce;
}

/** Record one impression per banner per mount. */
function useImpression(id) {
  useEffect(() => {
    if (id) track(id, 'impression');
  }, [id]);
}

const TONES = { info: 'info', warning: 'warning', success: 'success' };

/** Scrolling text across the top of home. Stands still when the phone asks for less motion. */
export function Marquee() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const { data } = usePlacements();
  const items = data?.marquee || [];
  const reduce = useReduceMotion();
  const x = useRef(new Animated.Value(0)).current;
  const [w, setW] = useState({ box: 0, text: 0 });
  const first = items[0];
  useImpression(first?.id);
  const speed = { slow: 30, normal: 50, fast: 80 }[first?.style?.speed || 'normal'];
  useEffect(() => {
    if (reduce || !w.text || !w.box) return undefined;
    x.setValue(w.box);
    const loop = Animated.loop(
      Animated.timing(x, {
        toValue: -w.text,
        duration: ((w.box + w.text) / speed) * 1000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [reduce, w, speed, x]);
  if (!first) return null;
  const text = items
    .map((m) => m.title || m.body)
    .filter(Boolean)
    .join('     •     ');
  const bg = first.style?.background || colors.surface2;
  const fg = first.style?.color || colors.text;
  return (
    <Pressable
      onPress={() => openCta(navigation, first)}
      disabled={!first.cta}
      accessibilityRole={first.cta ? 'link' : 'text'}
      accessibilityLabel={text}
      onLayout={(e) => setW((s) => ({ ...s, box: e.nativeEvent.layout.width }))}
      style={[styles.marquee, { backgroundColor: bg, borderColor: colors.border }]}
      testID="marquee"
    >
      <Megaphone size={16} color={colors.primary} style={{ marginHorizontal: SPACE(2.5) }} />
      <View style={{ flex: 1, overflow: 'hidden' }}>
        <Animated.View
          style={{ flexDirection: 'row', transform: [{ translateX: reduce ? 0 : x }] }}
        >
          <T
            numberOfLines={1}
            color={fg}
            style={{ fontWeight: '600' }}
            onLayout={(e) => setW((s) => ({ ...s, text: e.nativeEvent.layout.width }))}
          >
            {text}
          </T>
        </Animated.View>
      </View>
    </Pressable>
  );
}

/** Notice bar (maintenance windows, outages, news). Closing it hides it for this account. */
export function Announcements() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const { data } = usePlacements();
  const [closed, setClosed] = useState(() => new Set());
  const a = (data?.announcements || []).find((x) => !closed.has(x.id));
  useImpression(a?.id);
  if (!a) return null;
  const tone = colors[TONES[a.style?.tone] || 'info'];
  return (
    <View
      style={[styles.announce, { borderColor: tone, backgroundColor: colors.surface1 }]}
      accessibilityRole="alert"
      testID="announcement"
    >
      <View style={{ flex: 1 }}>
        {a.title && <T style={{ fontWeight: '700' }}>{a.title}</T>}
        {a.body && <T variant="muted">{a.body}</T>}
        {a.cta && (
          <T
            color={colors.primaryInk}
            style={{ fontWeight: '700', marginTop: SPACE(1) }}
            onPress={() => openCta(navigation, a)}
            accessibilityRole="link"
          >
            {a.cta.text}
          </T>
        )}
      </View>
      {a.dismissible && (
        <Pressable
          onPress={() => {
            track(a.id, 'dismiss');
            setClosed((s) => new Set(s).add(a.id));
          }}
          accessibilityRole="button"
          accessibilityLabel="Close notice"
          hitSlop={12}
        >
          <X size={20} color={colors.muted} />
        </Pressable>
      )}
    </View>
  );
}

function BannerCard({ banner, width, height }) {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const uri = imageUri(banner.image);
  return (
    <Pressable
      onPress={() => openCta(navigation, banner)}
      disabled={!banner.cta}
      accessibilityRole={banner.cta ? 'link' : 'image'}
      accessibilityLabel={
        [banner.title, banner.body, banner.image?.alt].filter(Boolean).join('. ') || 'Promotion'
      }
      style={[
        styles.card,
        // Text-only banners grow to fit their words; pictures keep the set shape.
        { width, backgroundColor: colors.surface2, borderColor: colors.border },
        uri ? { height } : { minHeight: height },
      ]}
    >
      {uri && <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />}
      {(banner.title || banner.body || banner.cta) && (
        <View style={[styles.cardText, uri && styles.cardShade]}>
          {banner.title && (
            <T variant="heading" color="#FFFFFF" numberOfLines={2}>
              {banner.title}
            </T>
          )}
          {banner.body && (
            <T color="#FFFFFFE6" numberOfLines={2}>
              {banner.body}
            </T>
          )}
          {banner.cta && (
            <View style={[styles.ctaPill, { backgroundColor: colors.primary }]}>
              <T color={colors.onPrimary} style={{ fontWeight: '700' }}>
                {banner.cta.text}
              </T>
            </View>
          )}
        </View>
      )}
    </Pressable>
  );
}

/** Promo slider on home: swipe between slides; moves on by itself unless motion is reduced. */
export function HeroSlider() {
  const { colors } = useTheme();
  const { data } = usePlacements();
  const slides = data?.hero?.dashboard || [];
  const { width: screen } = useWindowDimensions();
  const width = Math.min(screen, 600) - SPACE(10);
  const height = Math.round(width * 0.5);
  const [index, setIndex] = useState(0);
  const ref = useRef(null);
  const reduce = useReduceMotion();
  useImpression(slides[index]?.id);
  useEffect(() => {
    if (reduce || slides.length < 2) return undefined;
    const t = setInterval(() => {
      setIndex((i) => {
        const next = (i + 1) % slides.length;
        ref.current?.scrollTo({ x: next * (width + SPACE(3)), animated: true });
        return next;
      });
    }, 7000);
    return () => clearInterval(t);
  }, [reduce, slides.length, width]);
  if (!slides.length) return null;
  return (
    <View style={{ marginTop: SPACE(5) }} testID="hero-slider">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        ref={ref}
        horizontal
        pagingEnabled={false}
        snapToInterval={width + SPACE(3)}
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) =>
          setIndex(Math.round(e.nativeEvent.contentOffset.x / (width + SPACE(3))))
        }
        contentContainerStyle={{ gap: SPACE(3) }}
      >
        {slides.map((b) => (
          <BannerCard key={b.id} banner={b} width={width} height={height} />
        ))}
      </ScrollView>
      {slides.length > 1 && (
        <View style={styles.dots} accessibilityLabel={`Slide ${index + 1} of ${slides.length}`}>
          {slides.map((b, i) => (
            <View
              key={b.id}
              style={[
                styles.dotItem,
                {
                  backgroundColor: i === index ? colors.primary : colors.borderStrong,
                  width: i === index ? 20 : 8,
                },
              ]}
            />
          ))}
        </View>
      )}
    </View>
  );
}

/** One inline banner for a placement (app_home, purchase_success, receipt). */
export function InlineBanner({ placement, style }) {
  const { data } = usePlacements();
  const { width: screen } = useWindowDimensions();
  const b = data?.inline?.[placement]?.[0];
  useImpression(b?.id);
  if (!b) return null;
  const width = Math.min(screen, 600) - SPACE(10);
  const h =
    b.image?.width && b.image?.height
      ? Math.round((width * b.image.height) / b.image.width)
      : Math.round(width / 3);
  return (
    <View style={[{ marginTop: SPACE(5) }, style]} testID={`inline-${placement}`}>
      <BannerCard banner={b} width={width} height={Math.max(90, Math.min(h, width))} />
    </View>
  );
}

/** Home pop-up: the highest-priority eligible flyer, at most once per app session. */
export function PopupFlyer() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const qc = useQueryClient();
  const { data } = usePlacements();
  const { width: screen } = useWindowDimensions();
  const [b, setB] = useState(undefined);
  useEffect(() => {
    if (b !== undefined || !data) return;
    const next =
      (data.popups || []).find(
        (p) => p.frequency?.kind === 'always' || !seenThisSession.has(p.id),
      ) || null;
    setB(next);
    if (next) {
      track(next.id, 'impression');
      seenThisSession.add(next.id);
    }
  }, [data, b]);
  if (!b) return null;
  const close = (type) => {
    if (type) track(b.id, type);
    setB(null);
    setTimeout(() => qc.invalidateQueries({ queryKey: ['placements'] }), 2000);
  };
  const uri = imageUri(b.image);
  const width = Math.min(screen - SPACE(10), 420);
  const imgH =
    b.image?.width && b.image?.height
      ? Math.min(Math.round((width * b.image.height) / b.image.width), 420)
      : Math.round(width * 0.6);
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={() => close('dismiss')}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.popup,
            { width, backgroundColor: colors.surface1, borderColor: colors.border },
          ]}
          accessibilityViewIsModal
          testID="popup"
        >
          {uri && (
            <Image
              source={{ uri }}
              style={{ width, height: imgH }}
              resizeMode="cover"
              accessibilityLabel={b.image?.alt || ''}
            />
          )}
          <View style={{ padding: SPACE(5) }}>
            {b.title && <T variant="heading">{b.title}</T>}
            {b.body && (
              <T variant="muted" style={{ marginTop: SPACE(1) }}>
                {b.body}
              </T>
            )}
            {b.cta && (
              <Button
                title={b.cta.text}
                style={{ marginTop: SPACE(4) }}
                onPress={() => {
                  setB(null);
                  openCta(navigation, b);
                }}
              />
            )}
            {b.allowNeverAgain && (
              <Button
                title="Don’t show this again"
                variant="ghost"
                style={{ marginTop: SPACE(1) }}
                onPress={() => close('never')}
              />
            )}
          </View>
          {b.dismissible !== false && (
            <Pressable
              onPress={() => close('dismiss')}
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={10}
              style={[styles.close, { backgroundColor: colors.bg }]}
            >
              <X size={20} color={colors.text} />
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  marquee: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    marginTop: SPACE(4),
    overflow: 'hidden',
  },
  announce: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACE(3),
    borderWidth: 1,
    borderLeftWidth: 4,
    borderRadius: RADIUS.card,
    padding: SPACE(3.5),
    marginTop: SPACE(4),
  },
  card: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  cardText: { padding: SPACE(4), gap: SPACE(1) },
  cardShade: { backgroundColor: 'rgba(0,0,0,0.55)' },
  ctaPill: {
    alignSelf: 'flex-start',
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE(4),
    paddingVertical: SPACE(1.5),
    marginTop: SPACE(2),
  },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: SPACE(3) },
  dotItem: { height: 8, borderRadius: 4 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  popup: { borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
  close: {
    position: 'absolute',
    top: SPACE(3),
    right: SPACE(3),
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
