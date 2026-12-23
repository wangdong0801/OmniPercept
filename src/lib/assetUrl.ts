const KNOWN_PUBLIC_PREFIXES = [
  "dezhou-6s-samples/",
  "dezhou-6s-archive/",
  "dezhou-6s-archive-seed.json",
  "img/",
  "ezuikit_static/",
];

/**
 * 获取当前 Vite 构建注入的基础路径（Web 生产为 `/ai/`，Capacitor APK 为 `/`），并保证以 `/` 结尾。
 */
export function getPublicBaseUrl(): string {
  const raw = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.BASE_URL || "/";
  return raw.endsWith("/") ? raw : `${raw}/`;
}

/**
 * 统一解析静态资源路径，兼容 Web 子路径部署（如 `/ai/`）与 Capacitor 根路径部署（`/`）。
 * 同时支持修复跨环境缓存在 IndexedDB / localStorage 中的历史资源路径（例如从 `/` 切到 `/ai/`）。
 */
export function resolvePublicAssetUrl(rawUrl?: string | null): string {
  if (!rawUrl) return "";
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";

  if (
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("capacitor://") ||
    trimmed.startsWith("file://")
  ) {
    return trimmed;
  }

  const base = getPublicBaseUrl();

  // 检查是否命中已知 public 静态资产路径（可能带有历史 `/ai/` 或 `/` 前缀）
  const normalizedNoLeading = trimmed.replace(/^(\/ai\/|\/|\.\/)+/, "");
  if (KNOWN_PUBLIC_PREFIXES.some((prefix) => normalizedNoLeading.startsWith(prefix))) {
    return `${base}${normalizedNoLeading}`;
  }

  // 其他以 `/` 开头的绝对路径保持原样，相对路径拼接当前 base
  if (trimmed.startsWith("/")) {
    return trimmed;
  }
  return `${base}${trimmed.replace(/^\.?\//, "")}`;
}
