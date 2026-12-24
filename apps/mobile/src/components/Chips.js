import { Pressable, ScrollView, StyleSheet } from 'react-native';
import { T } from './ui';
import { RADIUS, SPACE, useTheme } from '../theme';

/** One-choice chips (amounts, networks). items: [{ value, label }] */
export default function Chips({ items, value, onChange, label, scroll = false, style }) {
  const { colors } = useTheme();
  const chips = items.map((it) => {
    const on = it.value === value;
    return (
      <Pressable
        key={String(it.value)}
        onPress={() => onChange(it.value)}
        accessibilityRole="radio"
        accessibilityState={{ checked: on }}
        accessibilityLabel={it.a11y || it.label}
        style={[
          styles.chip,
          {
            backgroundColor: on ? colors.primary : colors.surface2,
            borderColor: on ? colors.primary : colors.border,
          },
        ]}
      >
        <T style={{ fontWeight: '700' }} color={on ? colors.onPrimary : colors.text}>
          {it.label}
        </T>
      </Pressable>
    );
  });
  return scroll ? (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      horizontal
      style={style}
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      contentContainerStyle={styles.row}
    >
      {chips}
    </ScrollView>
  ) : (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      scrollEnabled={false}
      style={style}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      contentContainerStyle={[styles.row, { flexWrap: 'wrap' }]}
    >
      {chips}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: SPACE(2), paddingBottom: SPACE(1) },
  chip: {
    minHeight: 44,
    paddingHorizontal: SPACE(4),
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
});
