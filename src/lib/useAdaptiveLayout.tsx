import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Capacitor } from "@capacitor/core";

export type LayoutMode = "desktop" | "pad" | "compact";
export type LayoutOverride = "auto" | "desktop" | "pad";

export interface AdaptiveLayoutInfo {
  /** 当前生效布局模式：desktop(宽屏桌面) | pad(平板横屏/紧凑桌面) | compact(窄屏/竖屏堆叠) */
  layoutMode: LayoutMode;
  /** 是否运行在 Capacitor Android / iOS 原生容器内 */
  isNativeApp: boolean;
  /** 是否以触控为主要交互方式（原生端或粗指针设备） */
  isTouchPrimary: boolean;
  /** 离线拍照是否优先唤起系统原生相机（避免 Android WebView getUserMedia 兼容性问题） */
  preferNativeCamera: boolean;
  /** 快捷判断 */
  isDesktopLayout: boolean;
  isPadLayout: boolean;
  isCompactLayout: boolean;
  /** 当前视口尺寸 */
  viewportWidth: number;
  viewportHeight: number;
  /** 用户/调试覆盖模式（默认 auto 自动适配） */
  layoutOverride: LayoutOverride;
  setLayoutOverride: (mode: LayoutOverride) => void;
}

const LAYOUT_OVERRIDE_STORAGE_KEY = "ultron_layout_override";
const COMPACT_BREAKPOINT = 960;
const DESKTOP_BREAKPOINT = 1280;

function readInitialOverride(isNativeApp: boolean): LayoutOverride {
  if (typeof window === "undefined") return "auto";
  try {
    const params = new URLSearchParams(window.location.search);
    const queryLayout = params.get("layout")?.toLowerCase();
    if (queryLayout === "pad" || queryLayout === "desktop" || queryLayout === "auto") {
      return queryLayout;
    }
    if (isNativeApp) return "auto";
    const saved = localStorage.getItem(LAYOUT_OVERRIDE_STORAGE_KEY);
    if (saved === "pad" || saved === "desktop" || saved === "auto") {
      return saved;
    }
  } catch {
    // ignore storage/URL errors
  }
  return "auto";
}

function detectTouchPrimary(isNativeApp: boolean): boolean {
  if (isNativeApp) return true;
  if (typeof window === "undefined") return false;
  try {
    if (window.matchMedia("(pointer: coarse)").matches) return true;
    if (window.matchMedia("(hover: none)").matches && navigator.maxTouchPoints > 0) return true;
  } catch {
    // ignore matchMedia errors
  }
  return false;
}

const DEFAULT_VALUE: AdaptiveLayoutInfo = {
  layoutMode: "desktop",
  isNativeApp: false,
  isTouchPrimary: false,
  preferNativeCamera: false,
  isDesktopLayout: true,
  isPadLayout: false,
  isCompactLayout: false,
  viewportWidth: 1440,
  viewportHeight: 900,
  layoutOverride: "auto",
  setLayoutOverride: () => {},
};

const AdaptiveLayoutContext = createContext<AdaptiveLayoutInfo>(DEFAULT_VALUE);

export const AdaptiveLayoutProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isNativeApp = useMemo(() => {
    try {
      return Capacitor.isNativePlatform();
    } catch {
      return false;
    }
  }, []);

  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== "undefined" ? window.innerWidth : 1440,
    height: typeof window !== "undefined" ? window.innerHeight : 900,
  }));

  const [isTouchPrimary, setIsTouchPrimary] = useState<boolean>(() => detectTouchPrimary(isNativeApp));
  const [layoutOverride, setLayoutOverrideState] = useState<LayoutOverride>(() =>
    readInitialOverride(isNativeApp),
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      setIsTouchPrimary(detectTouchPrimary(isNativeApp));
    };

    handleResize();
    window.addEventListener("resize", handleResize);
    window.addEventListener("orientationchange", handleResize);

    const coarseMq = window.matchMedia?.("(pointer: coarse)");
    const handleMediaChange = () => setIsTouchPrimary(detectTouchPrimary(isNativeApp));
    if (coarseMq?.addEventListener) {
      coarseMq.addEventListener("change", handleMediaChange);
    }

    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("orientationchange", handleResize);
      if (coarseMq?.removeEventListener) {
        coarseMq.removeEventListener("change", handleMediaChange);
      }
    };
  }, [isNativeApp]);

  const setLayoutOverride = useCallback((mode: LayoutOverride) => {
    setLayoutOverrideState(mode);
    try {
      localStorage.setItem(LAYOUT_OVERRIDE_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  }, []);

  const layoutMode = useMemo<LayoutMode>(() => {
    if (viewport.width < COMPACT_BREAKPOINT) {
      return "compact";
    }
    if (layoutOverride === "pad") return "pad";
    if (layoutOverride === "desktop") return "desktop";

    // 自动适配策略：原生 APK / 触控平板 / 中小宽屏窗口走 Pad 紧凑布局，宽屏桌面走 Desktop 布局
    if (isNativeApp || isTouchPrimary || viewport.width < DESKTOP_BREAKPOINT) {
      return "pad";
    }
    return "desktop";
  }, [viewport.width, layoutOverride, isNativeApp, isTouchPrimary]);

  const value = useMemo<AdaptiveLayoutInfo>(
    () => ({
      layoutMode,
      isNativeApp,
      isTouchPrimary,
      preferNativeCamera: isNativeApp || isTouchPrimary,
      isDesktopLayout: layoutMode === "desktop",
      isPadLayout: layoutMode === "pad",
      isCompactLayout: layoutMode === "compact",
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      layoutOverride,
      setLayoutOverride,
    }),
    [layoutMode, isNativeApp, isTouchPrimary, viewport.width, viewport.height, layoutOverride, setLayoutOverride],
  );

  return <AdaptiveLayoutContext.Provider value={value}>{children}</AdaptiveLayoutContext.Provider>;
};

export function useAdaptiveLayout(): AdaptiveLayoutInfo {
  return useContext(AdaptiveLayoutContext);
}
