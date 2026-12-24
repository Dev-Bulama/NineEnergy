import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Check, ChevronDown, Search } from './icons';
import Sheet from './Sheet';
import { T } from './ui';
import { RADIUS, SPACE, useTheme } from '../theme';

/**
 * A field that opens a list in a bottom sheet. options: [{ value, label, detail? }].
 * Long lists (data plans, bouquets) get a search box.
 */
export default function Select({
  label,
  value,
  options,
  onChange,
  placeholder = 'Choose',
  error,
  hint,
  required,
  testID,
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const current = options.find((o) => o.value === value);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s
      ? options.filter((o) => `${o.label} ${o.detail || ''}`.toLowerCase().includes(s))
      : options;
  }, [options, q]);
  return (
    <View style={{ marginBottom: SPACE(4) }}>
      {label && (
        <T variant="label">
          {label}
          {required && <T color={colors.danger}> *</T>}
        </T>
      )}
      <Pressable
        testID={testID}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label || 'Choose'}: ${current ? current.label : 'not chosen'}`}
        style={[
          styles.box,
          { backgroundColor: colors.surface2, borderColor: error ? colors.danger : colors.border },
        ]}
      >
        <View style={{ flex: 1 }}>
          <T color={current ? colors.text : colors.subtle} numberOfLines={2}>
            {current ? current.label : placeholder}
          </T>
          {current?.detail && <T variant="small">{current.detail}</T>}
        </View>
        <ChevronDown size={20} color={colors.muted} />
      </Pressable>
      {error ? (
        <T variant="small" color={colors.danger} style={{ marginTop: SPACE(1) }}>
          {error}
        </T>
      ) : hint ? (
        <T variant="small" style={{ marginTop: SPACE(1) }}>
          {hint}
        </T>
      ) : null}
      <Sheet open={open} onClose={() => setOpen(false)} title={label || placeholder}>
        {options.length > 8 && (
          <View
            style={[
              styles.search,
              { backgroundColor: colors.surface2, borderColor: colors.border },
            ]}
          >
            <Search size={18} color={colors.muted} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder="Search"
              placeholderTextColor={colors.subtle}
              accessibilityLabel="Search"
              style={{
                flex: 1,
                color: colors.text,
                fontSize: 16,
                paddingVertical: SPACE(2.5),
                marginLeft: SPACE(2),
              }}
            />
          </View>
        )}
        <FlatList
          data={shown}
          keyExtractor={(o) => String(o.value)}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <Pressable
              onPress={() => {
                onChange(item.value);
                setOpen(false);
                setQ('');
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: item.value === value }}
              style={[styles.row, { borderColor: colors.border }]}
            >
              <View style={{ flex: 1 }}>
                <T>{item.label}</T>
                {item.detail && <T variant="small">{item.detail}</T>}
              </View>
              {item.value === value && <Check size={20} color={colors.primary} />}
            </Pressable>
          )}
          ListEmptyComponent={<T variant="muted">Nothing matches “{q}”.</T>}
        />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: SPACE(3.5),
    paddingVertical: SPACE(2),
    flexDirection: 'row',
    alignItems: 'center',
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: SPACE(3),
    marginBottom: SPACE(3),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: SPACE(2),
  },
});
