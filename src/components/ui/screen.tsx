import { ScrollView, View, type ViewProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

import { FadeIn } from './motion';

interface ScreenProps extends ViewProps {
  scroll?: boolean;
  padded?: boolean;
}

export function Screen({ scroll = false, padded = true, style, children, ...rest }: ScreenProps) {
  const theme = useTheme();
  const content = (
    <FadeIn style={scroll ? undefined : { flex: 1 }}>
      <View
        style={[
          { flex: scroll ? undefined : 1, gap: theme.spacing.lg },
          padded ? { paddingHorizontal: theme.layout.screenPadding } : null,
          style,
        ]}
        {...rest}
      >
        {children}
      </View>
    </FadeIn>
  );

  return (
    <SafeAreaView
      edges={['top']}
      style={{ flex: 1, backgroundColor: theme.colors.bg }}
    >
      {scroll ? (
        <ScrollView
          contentContainerStyle={{
            paddingVertical: theme.spacing.lg,
            paddingBottom: theme.spacing.huge,
            gap: theme.spacing.lg,
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {content}
        </ScrollView>
      ) : (
        <View style={{ flex: 1, paddingVertical: theme.spacing.sm }}>{content}</View>
      )}
    </SafeAreaView>
  );
}
