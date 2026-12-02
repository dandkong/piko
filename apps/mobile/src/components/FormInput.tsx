import { useState } from "react";
import { Platform, StyleSheet, TextInput, type TextInputProps, type TextStyle } from "react-native";
import { controlSizes, radii, useTheme, useThemeStyles, type ThemeColors } from "../theme";

const webStyle = { outlineStyle: "none" } as unknown as TextStyle;

/** Shared text field for forms and dialogs. Chat composers have their own surface. */
export function FormInput({ style, multiline, onFocus, onBlur, ...props }: TextInputProps) {
  const { colors } = useTheme();
  const styles = useThemeStyles(createStyles);
  const [focused, setFocused] = useState(false);
  const editable = props.editable !== false;
  return <TextInput
    placeholderTextColor={colors.muted}
    underlineColorAndroid="transparent"
    {...props}
    multiline={multiline}
    textAlignVertical={multiline ? "top" : "center"}
    onFocus={event => { setFocused(true); onFocus?.(event); }}
    onBlur={event => { setFocused(false); onBlur?.(event); }}
    style={[styles.field, Platform.OS === "web" && webStyle, style, focused && editable && styles.focused]}
  />;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  field: {
    minHeight: controlSizes.sm,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.control,
    backgroundColor: colors.controlSurface,
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  focused: { borderColor: colors.lineStrong },
});
