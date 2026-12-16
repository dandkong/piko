import * as Clipboard from "expo-clipboard";
import { Check, Copy } from "lucide-react-native";
import { memo, useEffect, useMemo, useState } from "react";
import { Image, Linking, Platform, ScrollView, StyleSheet, Text, View, type TextStyle, type ViewStyle } from "react-native";
import Markdown, {
  AstRenderer,
  renderRules as defaultRules,
  styles as defaultStyles,
  type ASTNode,
  type MarkdownStyles,
  type RenderRules,
} from "react-native-markdown-renderer";
import { colorWithOpacity, radii, useTheme, type ThemeColors, type ThemeStateColors } from "../theme";
import { useTranslation } from "../i18n";
import { IconButton } from "./IconButton";
import { authHeaders } from "../api/client";
import { contentMarkdown, isContentLink, isMarkdownImageUrl, prepareMarkdown } from "./markdown";

const monospace = Platform.OS === "ios" ? "Menlo" : "monospace";
const MIN_TABLE_CELL_WIDTH = 160;
const MAX_MARKDOWN_IMAGE_HEIGHT = 640;
const DEFAULT_IMAGE_ASPECT_RATIO = 3 / 2;

function firstTableRow(node: ASTNode): ASTNode | undefined {
  if (node.type === "tr") return node;
  for (const child of node.children) {
    const row = firstTableRow(child);
    if (row) return row;
  }
  return undefined;
}

function tableColumnCount(node: ASTNode): number {
  return firstTableRow(node)?.children.filter(child => child.type === "th" || child.type === "td").length || 1;
}
function stableMarkdownKeys(nodes: ASTNode[], parent = "md") {
  nodes.forEach((node, index) => {
    node.key = `${parent}/${index}:${node.type}`;
    stableMarkdownKeys(node.children, node.key);
  });
}

function createMarkdownTheme(colors: ThemeColors, stateColors: ThemeStateColors) {
const body = { color: colors.text, fontSize: 16, lineHeight: 24 };
const markdownStyles: MarkdownStyles = {
  root: { flexShrink: 1, minWidth: 0 },
  text: body,
  strong: { fontWeight: "600" },
  paragraph: { marginBottom: 8 },
  headingContainer: { marginTop: 6, marginBottom: 8 },
  heading1Container: { borderBottomWidth: 0, paddingBottom: 0 },
  heading2Container: { borderBottomWidth: 0, paddingBottom: 0 },
  heading: { color: colors.text, fontWeight: "600" },
  heading1: { fontSize: 22, lineHeight: 29 },
  heading2: { fontSize: 20, lineHeight: 27 },
  heading3: { fontSize: 18, lineHeight: 25 },
  heading4: { fontSize: 16, lineHeight: 24 },
  heading5: { fontSize: 16, lineHeight: 24 },
  heading6: { fontSize: 16, lineHeight: 24 },
  list: { marginBottom: 8 },
  listItem: { minWidth: 0 },
  listUnorderedItemIcon: { ...body, marginLeft: 2, marginRight: 8 },
  listOrderedItemIcon: { ...body, marginLeft: 2, marginRight: 8 },
  blockquote: { borderLeftWidth: 3, borderLeftColor: colorWithOpacity(colors.text, 0.4), paddingHorizontal: 12, marginBottom: 8 },
  codeInline: { color: colors.text, backgroundColor: colors.codeSurface, fontFamily: monospace, fontSize: 14, lineHeight: 24 },
  hr: { backgroundColor: colorWithOpacity(colors.text, 0.24), height: 1, marginVertical: 12 },
};

const resolvedMarkdownStyles: MarkdownStyles = {
  ...defaultStyles,
  ...Object.fromEntries(Object.entries(markdownStyles).map(([name, style]) => [
    name,
    StyleSheet.flatten([(defaultStyles as MarkdownStyles)[name] as any, style as any]) as any,
  ])) as MarkdownStyles,
};

const ui = StyleSheet.create({
  container: { minWidth: 0, flexShrink: 1, maxWidth: "100%" },
  // Paragraphs retain spacing between blocks without adding space below a reply.
  content: { marginBottom: -8 },
  code: { marginBottom: 8, backgroundColor: colors.codeSurface, borderRadius: radii.control, overflow: "hidden", maxWidth: "100%" },
  codeHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 12, paddingRight: 6, paddingTop: 4 },
  language: { color: colors.muted, fontSize: 12, flex: 1, minWidth: 0 },
  codeContent: { padding: 12, paddingTop: 4 },
  copyError: { color: colors.danger, fontSize: 12, paddingHorizontal: 12, paddingBottom: 8 },
  codeText: { color: colors.text, fontFamily: monospace, fontSize: 14, lineHeight: 21 },
  horizontal: { maxWidth: "100%", flexGrow: 0 },
  table: { marginBottom: 8, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: radii.control, overflow: "hidden", backgroundColor: colors.embeddedCard },
  row: { flexDirection: "row" },
  cell: { width: 160, flexShrink: 0, padding: 10, borderRightWidth: 1, borderBottomWidth: 1, borderColor: colors.lineStrong },
  headerCell: { backgroundColor: stateColors.selected },
  headerText: { ...body, fontWeight: "600" },
  link: { color: colors.blueDark, textDecorationLine: "underline" },
  imageAlt: { ...body, color: colors.muted },
  image: { alignSelf: "center", marginVertical: 4 },
  error: { fontSize: 13, color: colors.danger, marginTop: 8 },
});
return { body, resolvedMarkdownStyles, ui };
}

type MarkdownUiStyles = ReturnType<typeof createMarkdownTheme>["ui"];

function MarkdownCode({ node, ui }: { node: ASTNode; ui: MarkdownUiStyles }) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [feedback, setFeedback] = useState<"copied" | "failed" | null>(null);
  const language = node.sourceInfo.trim().split(/\s+/)[0];
  const code = node.content.replace(/\n$/, "");
  const copied = feedback === "copied";
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), feedback === "failed" ? 3500 : 1600);
    return () => clearTimeout(timer);
  }, [feedback]);

  return <View style={ui.code}>
    <View style={ui.codeHeader}>
      <Text numberOfLines={1} style={ui.language}>{language}</Text>
      <IconButton size="sm" variant="plain" label={t(copied ? "common.codeCopied" : "common.copyCode")} onPress={() => {
        setFeedback(null);
        void Clipboard.setStringAsync(code).then(
          ok => setFeedback(ok ? "copied" : "failed"),
          () => setFeedback("failed"),
        );
      }}>
        {copied ? <Check size={16} color={colors.text} /> : <Copy size={16} color={colors.muted} />}
      </IconButton>
    </View>
    <ScrollView horizontal style={ui.horizontal} contentContainerStyle={ui.codeContent}>
      <Text selectable style={[ui.codeText, Platform.OS === "web" && { whiteSpace: "pre" } as TextStyle]}>{code}</Text>
    </ScrollView>
    {feedback === "failed" && <Text accessibilityRole="alert" style={ui.copyError}>{t("common.copyCodeFailed")}</Text>}
  </View>;
}

function MarkdownImage({ source, alt, availableWidth, ui }: { source?: string; alt: string; availableWidth: number; ui: MarkdownUiStyles }) {
  const [aspectRatio, setAspectRatio] = useState(DEFAULT_IMAGE_ASPECT_RATIO);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!source) return;
    let active = true;
    // Use the cross-platform API: Web's delayed load event may no longer have
    // a target, and its nativeEvent does not contain React Native's source size.
    Image.getSize(source, (width, height) => {
      if (active && width > 0 && height > 0) setAspectRatio(width / height);
    }, () => {}); // The displayed Image owns the error/alt-text fallback.
    return () => { active = false; };
  }, [source]);
  if (!source || failed || availableWidth <= 0) {
    return <Text style={ui.imageAlt}>{`[${alt || "Image"}]`}</Text>;
  }

  const width = Math.min(availableWidth, MAX_MARKDOWN_IMAGE_HEIGHT * aspectRatio);
  const height = width / aspectRatio;
  return <Image
    testID="markdown-image"
    source={{ uri: source, headers: authHeaders(source) }}
    accessible={!!alt}
    accessibilityLabel={alt || undefined}
    resizeMode="contain"
    style={[ui.image, { width, height, maxWidth: availableWidth }]}
    onError={() => setFailed(true)}
  />;
}

export const MarkdownContent = memo(function MarkdownContent({ content, streaming = false, quoteSelectable = false }: {
  content: string;
  streaming?: boolean;
  quoteSelectable?: boolean;
}) {
  const { colors, stateColors } = useTheme();
  const { t } = useTranslation();
  const { body, resolvedMarkdownStyles, ui } = useMemo(
    () => createMarkdownTheme(colors, stateColors), [colors, stateColors],
  );
  const [linkError, setLinkError] = useState(false);
  const [containerWidth, setContainerWidth] = useState(0);
  const source = useMemo(() => prepareMarkdown(content, streaming), [content, streaming]);
  const rules = useMemo<RenderRules>(() => {
    const code: RenderRules[string] = (node) => <MarkdownCode key={node.key} node={node} ui={ui} />;
    const cell: RenderRules[string] = (node, children, parents) => {
      const table = parents.find(parent => parent.type === "table");
      const columns = table ? tableColumnCount(table) : 1;
      const width = Math.max(MIN_TABLE_CELL_WIDTH, containerWidth / columns);
      return (
        <View key={node.key} style={[ui.cell, { width }, node.type === "th" && ui.headerCell]}>
          <Text selectable style={[body, node.type === "th" && ui.headerText, {
            textAlign: node.attributes.style?.includes("right") ? "right" : node.attributes.style?.includes("center") ? "center" : "left",
          }]}>{children}</Text>
        </View>
      );
    };
    const link: RenderRules[string] = (node, children) => isContentLink(node.attributes.href) ? (
      <Text key={node.key} accessibilityRole="link" style={ui.link} onPress={() => {
        setLinkError(false);
        void Linking.openURL(node.attributes.href).catch(() => setLinkError(true));
      }}>{children}</Text>
    ) : <Text key={node.key}>{children}</Text>;
    return {
      textgroup: (node, children, _parents, styles) => (
        <Text key={node.key} selectable style={[
          styles.text as TextStyle,
          Platform.OS === "web" && {
            minWidth: 0,
            maxWidth: "100%",
            overflowWrap: "anywhere",
          } as TextStyle,
        ]}>{children}</Text>
      ),
      list_item: (node, children, parents, styles) => {
        // Use the nearest list: an ordered sublist may have a bullet-list ancestor.
        const list = parents.find((parent) => parent.type === "ordered_list" || parent.type === "bullet_list");
        const ordered = list?.type === "ordered_list";
        const start = Number(list?.attributes.start ?? 1);
        return (
          <View key={node.key} style={styles.listUnorderedItem as ViewStyle}>
            <Text selectable style={styles.listUnorderedItemIcon as TextStyle}>
              {ordered ? `${start + node.index}${node.markup}` : "·"}
            </Text>
            <View style={styles.listItem as ViewStyle}>{children}</View>
          </View>
        );
      },
      code_block: code,
      fence: code,
      table: (node, children) => {
        const columns = tableColumnCount(node);
        const cellWidth = Math.max(MIN_TABLE_CELL_WIDTH, containerWidth / columns);
        return (
          <ScrollView key={node.key} horizontal style={[ui.horizontal, { width: containerWidth || "100%" }]}>
            <View testID="markdown-table" style={[ui.table, { width: cellWidth * columns }]}>{children}</View>
          </ScrollView>
        );
      },
      tr: (node, children) => <View key={node.key} style={ui.row}>{children}</View>,
      th: cell,
      td: cell,
      link,
      blocklink: link,
      image: (node) => {
        const source = isMarkdownImageUrl(node.attributes.src) ? node.attributes.src : undefined;
        return <MarkdownImage
          key={`${node.key}:${source ?? "blocked"}`}
          source={source}
          alt={node.attributes.alt || node.content || "Image"}
          availableWidth={containerWidth}
          ui={ui}
        />;
      },
    };
  }, [containerWidth, body, ui]);
  const renderMarkdown = useMemo(() => {
    const renderer = new AstRenderer({ ...defaultRules, ...rules }, resolvedMarkdownStyles);
    return (nodes: ASTNode[]) => {
      stableMarkdownKeys(nodes);
      return (
        <View style={resolvedMarkdownStyles.root as ViewStyle}>
          {nodes.map(node => renderer.renderNode(node, []))}
        </View>
      );
    };
  }, [rules, resolvedMarkdownStyles]);
  return (
    <View {...(quoteSelectable ? { dataSet: { quoteSelectable: "" } } : {})} style={ui.container} onLayout={({ nativeEvent: { layout } }) => {
      setContainerWidth(current => Math.abs(current - layout.width) < 1 ? current : layout.width);
    }}>
      <View style={ui.content}>
        <Markdown markdownit={contentMarkdown} renderer={renderMarkdown}>{source}</Markdown>
      </View>
      {linkError && <Text accessibilityRole="alert" style={ui.error}>{t("common.linkFailed")}</Text>}
    </View>
  );
});
