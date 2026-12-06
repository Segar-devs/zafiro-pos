import { useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { AppText } from './app-text';
import { useTheme } from '@/theme';

interface FieldProps extends TextInputProps {
  label?: string;
  hint?: string;
  error?: string;
}

export function Field({ label, hint, error, style, onFocus, onBlur, ...rest }: FieldProps) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);

  return (
    <View style={{ gap: theme.spacing.xs }}>
      {label ? (
        <AppText variant="label" muted>
          {label}
        </AppText>
      ) : null}
      <TextInput
        placeholderTextColor={theme.colors.ink3}
        selectionColor={theme.colors.accent}
        style={[
          styles.input,
          {
            minHeight: 48,
            borderColor: error
              ? theme.colors.danger
              : focused
                ? theme.colors.accent
                : theme.colors.borderStrong,
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.sm,
            color: theme.colors.ink,
            paddingHorizontal: theme.spacing.md,
            ...theme.typography.body,
          },
          style,
        ]}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        {...rest}
      />
      {error ? (
        <AppText variant="caption" color="danger">
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="caption" muted>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
  },
});
