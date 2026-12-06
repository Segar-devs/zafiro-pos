import { Ionicons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';

import { AppText } from '@/components/ui';
import { useTheme } from '@/theme';

interface PinDotsProps {
  length: number;
  filled: number;
}

export function PinDots({ length, filled }: PinDotsProps) {
  const theme = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'center',
        gap: theme.spacing.md,
        minHeight: 18,
      }}
    >
      {Array.from({ length }).map((_, index) => (
        <View
          key={index}
          style={{
            width: 14,
            height: 14,
            borderRadius: 7,
            backgroundColor:
              index < filled ? theme.colors.accent : theme.colors.surface2,
            borderWidth: 1,
            borderColor:
              index < filled ? theme.colors.accent : theme.colors.borderStrong,
          }}
        />
      ))}
    </View>
  );
}

interface PinPadProps {
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  disabled?: boolean;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'];

export function PinPad({ onDigit, onBackspace, disabled = false }: PinPadProps) {
  const theme = useTheme();
  return (
    <View
      style={{
        width: 280,
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: theme.spacing.md,
      }}
    >
      {KEYS.map((key, index) => {
        if (key === '') {
          return <View key={`empty-${index}`} style={{ width: 72, height: 72 }} />;
        }
        const isBackspace = key === 'back';
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={isBackspace ? 'Borrar último dígito' : key}
            disabled={disabled}
            onPress={() => {
              if (isBackspace) {
                onBackspace();
              } else {
                onDigit(key);
              }
            }}
            style={({ pressed }) => ({
              width: 72,
              height: 72,
              borderRadius: 36,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: isBackspace
                ? theme.colors.surface2
                : theme.colors.surface,
              borderWidth: 1,
              borderColor: theme.colors.border,
              opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
            })}
          >
            {isBackspace ? (
              <Ionicons name="backspace-outline" size={24} color={theme.colors.ink2} />
            ) : (
              <AppText variant="title" style={{ fontSize: 26 }}>
                {key}
              </AppText>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
