import { Pressable, StyleSheet } from 'react-native';

import { AppText } from './app-text';
import { useTheme } from '@/theme';

interface ChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
}

export function Chip({ label, selected = false, onPress }: ChipProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight: 44,
          paddingHorizontal: theme.spacing.md,
          borderRadius: theme.radius.pill,
          borderColor: selected ? theme.colors.accent : theme.colors.border,
          backgroundColor: selected ? theme.colors.accentSoft : theme.colors.surface,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <AppText
        variant="label"
        style={{ color: selected ? theme.colors.onAccentSoft : theme.colors.ink2 }}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
