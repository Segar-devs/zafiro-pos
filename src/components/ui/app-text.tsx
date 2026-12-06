import { Text, type TextProps } from 'react-native';

import { useTheme } from '@/theme';
import type { colors, typography } from '@/theme/tokens';

type Variant = keyof typeof typography;
type ColorKey = keyof typeof colors;

interface AppTextProps extends TextProps {
  variant?: Variant;
  color?: ColorKey;
  muted?: boolean;
  center?: boolean;
}

export function AppText({
  variant = 'body',
  color = 'ink',
  muted = false,
  center = false,
  style,
  ...rest
}: AppTextProps) {
  const theme = useTheme();
  return (
    <Text
      style={[
        theme.typography[variant],
        { color: theme.colors[muted ? 'ink2' : color] },
        center ? { textAlign: 'center' } : null,
        style,
      ]}
      {...rest}
    />
  );
}
