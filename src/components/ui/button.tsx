import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { AppText } from './app-text';
import { useTheme } from '@/theme';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
type Size = 'md' | 'lg';

interface ButtonProps extends Omit<PressableProps, 'children' | 'style'> {
  label: string;
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Button({
  label,
  variant = 'primary',
  size = 'lg',
  loading = false,
  icon,
  fullWidth = false,
  disabled,
  style,
  ...rest
}: ButtonProps) {
  const theme = useTheme();
  const isDisabled = disabled || loading;

  const palette = {
    primary: { background: theme.colors.accent, text: theme.colors.onAccent, border: theme.colors.accent },
    secondary: { background: theme.colors.surface, text: theme.colors.ink, border: theme.colors.borderStrong },
    danger: { background: theme.colors.danger, text: '#FFFFFF', border: theme.colors.danger },
    ghost: { background: 'transparent', text: theme.colors.accent, border: 'transparent' },
  }[variant];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight: size === 'lg' ? 52 : 44,
          paddingHorizontal: size === 'lg' ? theme.spacing.xl : theme.spacing.lg,
          backgroundColor: palette.background,
          borderColor: palette.border,
          borderRadius: theme.radius.sm,
          opacity: isDisabled ? 0.5 : pressed ? 0.86 : 1,
        },
        fullWidth ? styles.full : null,
        style,
      ]}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color={palette.text} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={18} color={palette.text} /> : null}
          <AppText
            variant="label"
            style={{ color: palette.text, fontSize: 15 }}
            numberOfLines={1}
          >
            {label}
          </AppText>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
  },
  full: {
    alignSelf: 'stretch',
  },
});
