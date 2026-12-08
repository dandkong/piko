import { View, type ViewProps } from "react-native";

export type ChatSelectionQuoteProps = ViewProps & {
  enabled: boolean;
  onQuote: (text: string) => void;
};

export function ChatSelectionQuote({ enabled: _enabled, onQuote: _onQuote, ...viewProps }: ChatSelectionQuoteProps) {
  return <View {...viewProps} />;
}
