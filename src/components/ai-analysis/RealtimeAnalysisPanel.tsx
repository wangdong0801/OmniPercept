import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import {
  AlertCircle,
  BrainCircuit,
  Camera,
  ChevronDown,
  Mic,
  Radio,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Video,
  X,
  Zap,
} from "lucide-react";
import { EZUIKitPlayer } from "ezuikit-js";
import { AnimatePresence, motion } from "motion/react";
import { AiWorkspaceTab, RealtimeStreamConfig, RecordingConfig, RecordingTask } from "../../types";
import { RecordingConfigModal } from "./RecordingConfigModal";
import {
  DEFAULT_EZVIZ_APP_KEY,
  DEFAULT_EZVIZ_APP_SECRET,
  getEzvizDevices,
  getEzvizToken,
} from "../../utils/ezvizService";
import { useI18n } from "../../lib/i18n";
import { useAdaptiveLayout } from "../../lib/useAdaptiveLayout";

const DEFAULT_STREAM_URL = "ezopen://open.ys7.com/GG1317579/1.hd.live";

type RealtimeStatus = "idle" | "connecting" | "ready" | "error";

interface EzvizDevice {
  label: string;
  value: string;
}

const shouldBlockCaptureDownload = (anchor: HTMLAnchorElement) => {
  const href = anchor.getAttribute("href") || "";
  return (
    anchor.hasAttribute("download") ||
    href.startsWith("blob:") ||
    href.startsWith("data:image/") ||
    /\.(png|jpe?g|webp|bmp)(\?|$)/i.test(href)
  );
};

const withCaptureDownloadSuppressed = async <T,>(task: () => Promise<T>) => {
  const originalClick = HTMLAnchorElement.prototype.click;
  const originalDispatchEvent = EventTarget.prototype.dispatchEvent;
  const originalWindowOpen = window.open;
  const clickGuard = (event: MouseEvent) => {
    const target = event.target;
    const anchor = target instanceof Element ? target.closest("a") : null;
    if (anchor instanceof HTMLAnchorElement && shouldBlockCaptureDownload(anchor)) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    }
  };

  HTMLAnchorElement.prototype.click = function patchedClick(this: HTMLAnchorElement) {
    if (shouldBlockCaptureDownload(this)) {
      return;
    }
    return originalClick.call(this);
  };

  EventTarget.prototype.dispatchEvent = function patchedDispatchEvent(this: EventTarget, event: Event) {
    if (event.type === "click" && this instanceof HTMLAnchorElement && shouldBlockCaptureDownload(this)) {
      return true;
    }
    return originalDispatchEvent.call(this, event);
  };

  window.open = ((url?: string | URL | undefined, target?: string, features?: string) => {
    const nextUrl = typeof url === "string" ? url : url?.toString() || "";
    if (
      nextUrl.startsWith("blob:") ||
      nextUrl.startsWith("data:image/") ||
      /\.(png|jpe?g|webp|bmp)(\?|$)/i.test(nextUrl)
    ) {
      return null;
    }
    return originalWindowOpen.call(window, url as string | URL | undefined, target, features);
  }) as typeof window.open;

  document.addEventListener("click", clickGuard, true);

  try {
    return await task();
  } finally {
    HTMLAnchorElement.prototype.click = originalClick;
    EventTarget.prototype.dispatchEvent = originalDispatchEvent;
    window.open = originalWindowOpen;
    document.removeEventListener("click", clickGuard, true);
  }
};

const blobToDataUrl = (blob: Blob) =>
  new Promise<string | null>((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });

const normalizeCapturedImage = async (captureData: unknown): Promise<string | null> => {
  if (!captureData) return null;
  if (typeof captureData === "string") {
    if (captureData.startsWith("data:image/") || captureData.startsWith("http")) {
      return captureData;
    }
    return `data:image/jpeg;base64,${captureData}`;
  }
  if (captureData instanceof Blob) {
    return blobToDataUrl(captureData);
  }

  const anyData = captureData as any;
  if (typeof anyData.data === "string") {
    return normalizeCapturedImage(anyData.data);
  }
  if (typeof anyData.base64 === "string") {
    return normalizeCapturedImage(anyData.base64);
  }
  if (typeof anyData.data?.base64 === "string") {
    return normalizeCapturedImage(anyData.data.base64);
  }
  if (typeof anyData.data?.picUrl === "string") {
    return anyData.data.picUrl;
  }
  if (typeof anyData.dataUrl === "string") {
    return anyData.dataUrl;
  }

  return null;
};

const isBlankImage = async (imageSrc: string) =>
  new Promise<boolean>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const sampleCanvas = document.createElement("canvas");
        const width = Math.max(1, Math.min(img.naturalWidth || img.width || 1, 64));
        const height = Math.max(1, Math.min(img.naturalHeight || img.height || 1, 64));
        sampleCanvas.width = width;
        sampleCanvas.height = height;
        const ctx = sampleCanvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          resolve(false);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const { data } = ctx.getImageData(0, 0, width, height);
        for (let i = 0; i < data.length; i += 16) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a > 0 && (r !== 0 || g !== 0 || b !== 0)) {
            resolve(false);
            return;
          }
        }
        resolve(true);
      } catch {
        resolve(false);
      }
    };
    img.onerror = () => resolve(false);
    img.src = imageSrc;
  });

export interface RealtimeAnalysisPanelHandle {
  captureScreenshot: () => Promise<string | null>;
  getContainerRect: () => DOMRect | null;
  startRecording: (options?: { video?: boolean; audio?: boolean; duration?: number }) => Promise<void>;
  stopRecording: () => Promise<string | null>;
}

interface RealtimeAnalysisPanelProps {
  config: RealtimeStreamConfig;
  status: RealtimeStatus;
  error: string | null;
  connectVersion: number;
  activeTab: AiWorkspaceTab;
  activeRecordingTask: RecordingTask | null;
  nextTriggerTime?: number | null;
  countdown?: number | null;
  onTabChange: (tab: AiWorkspaceTab) => void;
  onConfigChange: (config: RealtimeStreamConfig) => void;
  onStatusChange: (status: RealtimeStatus, error?: string | null) => void;
  onConnect: () => void;
  onSaveRecordingTask: (config: RecordingConfig) => void;
  onStopRecordingTask: () => void;
  onManualCapture?: (image: string, rect: DOMRect | null) => void;
  onManualVideo?: (url: string, rect: DOMRect | null) => void;
  onManualAudio?: (url: string, rect: DOMRect | null) => void;
}

export const RealtimeAnalysisPanel = React.forwardRef<RealtimeAnalysisPanelHandle, RealtimeAnalysisPanelProps>(
  (
    {
      config,
      status,
      error,
      connectVersion,
      activeTab,
      activeRecordingTask,
      countdown,
      onTabChange,
      onConfigChange,
      onStatusChange,
      onConnect,
      onSaveRecordingTask,
      onStopRecordingTask,
      onManualCapture,
      onManualVideo,
      onManualAudio,
    },
    ref,
  ) => {
    const { tr } = useI18n();
    const { isDesktopLayout, isTouchPrimary } = useAdaptiveLayout();
    const useHorizontalDock = isDesktopLayout && !isTouchPrimary;

    const playerContainerRef = useRef<HTMLDivElement>(null);
    const playerRef = useRef<EZUIKitPlayer | null>(null);
    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const recordedChunksRef = useRef<Blob[]>([]);
    const recordingTimerRef = useRef<number | null>(null);
    const recordingMimeTypeRef = useRef<string>("video/mp4");
    const resizeObserverRef = useRef<ResizeObserver | null>(null);
    const mutationObserverRef = useRef<MutationObserver | null>(null);
    const fullscreenChangeHandlerRef = useRef<(() => void) | null>(null);
    const windowResizeHandlerRef = useRef<(() => void) | null>(null);
    const resizeTimeoutRef = useRef<number | null>(null);
    const fullscreenTimersRef = useRef<number[]>([]);
    const initSeqRef = useRef(0);
    const statusRef = useRef<RealtimeStatus>(status);
    useEffect(() => {
      statusRef.current = status;
    }, [status]);

    // 手动录制相关状态
    const [isManualVideoRecording, setIsManualVideoRecording] = useState(false);
    const [isManualAudioRecording, setIsManualAudioRecording] = useState(false);
    const [isGlobalRecording, setIsGlobalRecording] = useState(false);
    const [manualVideoDuration, setManualVideoDuration] = useState(0);
    const [manualAudioDuration, setManualAudioDuration] = useState(0);
    const manualVideoTimerRef = useRef<number | null>(null);
    const manualAudioTimerRef = useRef<number | null>(null);

    const resolveRecordingConfig = useCallback(() => {
      if (activeRecordingTask?.config) return activeRecordingTask.config;
      const draft = localStorage.getItem("recording_config_draft");
      if (!draft) return null;
      try {
        return JSON.parse(draft) as RecordingConfig;
      } catch {
        return null;
      }
    }, [activeRecordingTask]);

    const internalCaptureScreenshot = useCallback(async () => {
      if (status !== "ready") return null;

      try {
        console.log("[RealtimePanel] Starting robust capture (No-Download Mode)...");
        const sdkPlayer = playerRef.current as any;

        // 1. 优先使用 SDK 官方截图
        if (sdkPlayer && typeof sdkPlayer.capturePicture === "function") {
          try {
            const sdkCapture = await withCaptureDownloadSuppressed(async () => sdkPlayer.capturePicture());
            const image = await normalizeCapturedImage(sdkCapture);
            if (image && !(await isBlankImage(image))) {
              return image;
            }
          } catch (e) {
            console.warn("[RealtimePanel] SDK capturePicture failed:", e);
          }
        }

        // 2. 内部原生截图
        const internalPlayer = sdkPlayer?._player || sdkPlayer?.jessibuca;
        if (internalPlayer && typeof internalPlayer.screenshot === "function") {
          try {
            const internalCapture = internalPlayer.screenshot();
            const image = await normalizeCapturedImage(internalCapture);
            if (image && !(await isBlankImage(image))) {
              return image;
            }
          } catch (e) {
            console.warn("[RealtimePanel] SDK internal screenshot failed:", e);
          }
        }

        // 3. Canvas 兜底
        const doCanvasCapture = () => {
          if (!playerContainerRef.current) return null;
          const videos = Array.from(playerContainerRef.current.querySelectorAll("video")) as HTMLVideoElement[];
          const canvases = Array.from(playerContainerRef.current.querySelectorAll("canvas")) as HTMLCanvasElement[];
          const allSources = [...videos, ...canvases].filter((el): el is HTMLVideoElement | HTMLCanvasElement => {
            const rect = el.getBoundingClientRect();
            return rect.width > 100 && rect.height > 100 && getComputedStyle(el).display !== "none";
          });
          allSources.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);

          return allSources.map((source) => {
            try {
              const tempCanvas = document.createElement("canvas");
              const width = (source as any).videoWidth || (source as any).width || source.clientWidth;
              const height = (source as any).videoHeight || (source as any).height || source.clientHeight;
              tempCanvas.width = width;
              tempCanvas.height = height;
              const ctx = tempCanvas.getContext("2d", { alpha: false });
              if (!ctx) return null;
              ctx.drawImage(source as any, 0, 0, width, height);
              return tempCanvas.toDataURL("image/png");
            } catch (e) {
              console.warn("[RealtimePanel] Canvas capture candidate failed:", e);
              return null;
            }
          });
        };

        let candidates = doCanvasCapture();
        if (!candidates?.length) {
          await new Promise((resolve) => setTimeout(resolve, 200));
          candidates = doCanvasCapture();
        }

        let result: string | null = null;
        for (const candidate of candidates || []) {
          if (!candidate) continue;
          if (!(await isBlankImage(candidate))) {
            result = candidate;
            break;
          }
        }
        return result;
      } catch (err) {
        console.error("[RealtimePanel] Global capture error:", err);
        return null;
      }
    }, [status]);

    const internalStartRecording = useCallback(
      async (options?: { video?: boolean; audio?: boolean; duration?: number }) => {
        if (!playerContainerRef.current || status !== "ready") return;

        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
          console.warn("[RealtimePanel] Recording already in progress");
          return;
        }

        const videoEnabled = options?.video !== false;
        const audioEnabled = options?.audio === true;
        const duration = options?.duration;

        const container = playerContainerRef.current;
        const candidates = Array.from(container.querySelectorAll("video, canvas")) as Array<
          HTMLVideoElement | HTMLCanvasElement
        >;
        const visibleCandidates = candidates.filter((el) => {
          const rect = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          return rect.width > 50 && rect.height > 50 && style.display !== "none" && style.visibility !== "hidden";
        });
        visibleCandidates.sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight);
        const source = visibleCandidates[0] || null;

        if (!source) {
          console.warn("[RealtimePanel] Recording aborted: no capture source found");
          return;
        }

        try {
          let stream: MediaStream | null = null;
          if ((source as any).captureStream) {
            stream = (source as any).captureStream();
          } else if ((source as any).msCaptureStream) {
            stream = (source as any).msCaptureStream();
          }

          if (!stream) return;

          if (audioEnabled && stream.getAudioTracks().length === 0) {
            try {
              const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
              const micTrack = micStream.getAudioTracks()[0];
              if (micTrack) {
                stream.addTrack(micTrack);
              }
            } catch (micErr) {
              console.warn("[RealtimePanel] Mic access failed:", micErr);
            }
          }

          if (!videoEnabled) {
            stream.getVideoTracks().forEach((track) => {
              track.stop();
              stream?.removeTrack(track);
            });
          }
          if (!audioEnabled) {
            stream.getAudioTracks().forEach((track) => {
              track.stop();
              stream?.removeTrack(track);
            });
          }

          if (stream.getTracks().length === 0) return;

          recordedChunksRef.current = [];
          const mimeType = MediaRecorder.isTypeSupported("video/mp4;codecs=avc1,mp4a.40.2")
            ? "video/mp4;codecs=avc1,mp4a.40.2"
            : MediaRecorder.isTypeSupported("video/mp4;codecs=avc1")
              ? "video/mp4;codecs=avc1"
              : MediaRecorder.isTypeSupported("video/mp4")
                ? "video/mp4"
                : MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
                  ? "video/webm;codecs=vp9"
                  : MediaRecorder.isTypeSupported("video/webm;codecs=vp8")
                    ? "video/webm;codecs=vp8"
                    : "video/webm";

          recordingMimeTypeRef.current = mimeType;

          const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2500000 });

          recorder.ondataavailable = (event) => {
            if (event.data && event.data.size > 0) {
              recordedChunksRef.current.push(event.data);
            }
          };

          recorder.start(1000);
          mediaRecorderRef.current = recorder;
          setIsGlobalRecording(true);

          if (duration && duration > 0) {
            if (recordingTimerRef.current) window.clearTimeout(recordingTimerRef.current);
            recordingTimerRef.current = window.setTimeout(() => {
              if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
                mediaRecorderRef.current.stop();
              }
            }, duration * 1000);
          }
        } catch (err) {
          console.error("[RealtimePanel] Start recording failed:", err);
        }
      },
      [status],
    );

    const internalStopRecording = useCallback(async () => {
      if (recordingTimerRef.current) {
        window.clearTimeout(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }

      const recorder = mediaRecorderRef.current;
      return new Promise<string | null>((resolve) => {
        const finalize = () => {
          if (recorder && recorder.stream) {
            recorder.stream.getTracks().forEach((track) => track.stop());
          }

          if (recordedChunksRef.current.length > 0) {
            const actualMime = recorder?.mimeType || recordingMimeTypeRef.current || "video/mp4";
            const cleanMime = actualMime.split(";")[0];
            const blob = new Blob(recordedChunksRef.current, { type: cleanMime });
            const url = URL.createObjectURL(blob);
            resolve(url);
          } else {
            resolve(null);
          }
          mediaRecorderRef.current = null;
          setIsGlobalRecording(false);
        };

        if (!recorder || recorder.state === "inactive") {
          finalize();
          return;
        }
        recorder.onstop = finalize;
        recorder.stop();
      });
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        captureScreenshot: internalCaptureScreenshot,
        getContainerRect: () => playerContainerRef.current?.getBoundingClientRect() || null,
        startRecording: async (options?: { video?: boolean; audio?: boolean; duration?: number }) => {
          const recConfig = resolveRecordingConfig();
          if (!recConfig) return;
          await internalStartRecording({
            video: options?.video ?? recConfig.videoEnabled,
            audio: options?.audio ?? recConfig.audioEnabled,
            duration: options?.duration ?? recConfig.duration,
          });
        },
        stopRecording: internalStopRecording,
      }),
      [internalCaptureScreenshot, internalStartRecording, internalStopRecording, resolveRecordingConfig],
    );

    // 手动控制逻辑
    const handleManualCaptureClick = async () => {
      if (status !== "ready") return;
      const image = await internalCaptureScreenshot();
      if (image && onManualCapture) {
        onManualCapture(image, playerContainerRef.current?.getBoundingClientRect() || null);
      }
    };

    const handleManualVideoToggle = async () => {
      if (status !== "ready") return;

      if (isManualVideoRecording) {
        setIsManualVideoRecording(false);
        if (manualVideoTimerRef.current) {
          window.clearInterval(manualVideoTimerRef.current);
          manualVideoTimerRef.current = null;
        }
        const url = await internalStopRecording();
        if (url && onManualVideo) {
          onManualVideo(url, playerContainerRef.current?.getBoundingClientRect() || null);
        }
        setManualVideoDuration(0);
      } else {
        setIsManualVideoRecording(true);
        setManualVideoDuration(0);
        internalStartRecording({ video: true, audio: true });

        manualVideoTimerRef.current = window.setInterval(() => {
          setManualVideoDuration((prev) => prev + 1);
        }, 1000);
      }
    };

    const handleManualAudioToggle = async () => {
      if (status !== "ready") return;

      if (isManualAudioRecording) {
        setIsManualAudioRecording(false);
        if (manualAudioTimerRef.current) {
          window.clearInterval(manualAudioTimerRef.current);
          manualAudioTimerRef.current = null;
        }
        const url = await internalStopRecording();
        if (url && onManualAudio) {
          onManualAudio(url, playerContainerRef.current?.getBoundingClientRect() || null);
        }
        setManualAudioDuration(0);
      } else {
        setIsManualAudioRecording(true);
        setManualAudioDuration(0);
        internalStartRecording({ video: false, audio: true });

        manualAudioTimerRef.current = window.setInterval(() => {
          setManualAudioDuration((prev) => prev + 1);
        }, 1000);
      }
    };

    useEffect(() => {
      return () => {
        if (manualVideoTimerRef.current) window.clearInterval(manualVideoTimerRef.current);
        if (manualAudioTimerRef.current) window.clearInterval(manualAudioTimerRef.current);
      };
    }, []);

    const [tempUrl, setTempUrl] = useState(config.streamUrl);
    const [tempToken, setTempToken] = useState(config.accessToken);
    const [ezvizAppKey, setEzvizAppKey] = useState(
      localStorage.getItem("EZVIZ_APP_KEY")?.trim() || process.env.EZVIZ_APP_KEY || DEFAULT_EZVIZ_APP_KEY,
    );
    const [ezvizAppSecret, setEzvizAppSecret] = useState(
      localStorage.getItem("EZVIZ_APP_SECRET")?.trim() || process.env.EZVIZ_APP_SECRET || DEFAULT_EZVIZ_APP_SECRET,
    );
    const [isFetchingToken, setIsFetchingToken] = useState(false);
    const [showSettings, setShowSettings] = useState(false);
    const [showRecordingModal, setShowRecordingModal] = useState(false);
    const [showEnableConfirm, setShowEnableConfirm] = useState(false);
    const [showDisableConfirm, setShowDisableConfirm] = useState(false);
    const [showNotReadyWarning, setShowNotReadyWarning] = useState(false);
    const [deviceList, setDeviceList] = useState<EzvizDevice[]>([]);
    const [isFetchingDevices, setIsFetchingDevices] = useState(false);
    const hasAutoConnectedRef = useRef(false);

    useEffect(() => {
      setTempUrl(config.streamUrl);
      setTempToken(config.accessToken);
    }, [config.streamUrl, config.accessToken]);

    const mapOnlineDevices = (devices: any[]): EzvizDevice[] =>
      devices
        .filter((item: any) => item.status === 1)
        .map((item: any) => ({
          label: item.deviceName || item.name || item.deviceSerial || "未知设备",
          value:
            item.url ||
            item.liveUrl ||
            `ezopen://open.ys7.com/${item.deviceSerial || item.serial}/${item.channelNo || 1}.hd.live`,
        }));

    const fetchDeviceList = useCallback(
      async (token: string) => {
        if (!token || token.length < 20) return;
        setIsFetchingDevices(true);
        try {
          const devices = await getEzvizDevices(token);
          const onlineList = Array.isArray(devices) ? mapOnlineDevices(devices) : [];
          if (onlineList.length > 0) {
            setDeviceList(onlineList);
            return;
          }
          console.warn("[RealtimePanel] No online devices found from EZVIZ API.");
          setDeviceList([]);
        } catch (err: any) {
          console.warn("[RealtimePanel] Failed to fetch device list with current token, trying token refresh:", err?.message || err);
          if (ezvizAppKey && ezvizAppSecret) {
            try {
              const tokenData = await getEzvizToken(ezvizAppKey, ezvizAppSecret);
              if (tokenData?.accessToken) {
                setTempToken(tokenData.accessToken);
                const retryDevices = await getEzvizDevices(tokenData.accessToken);
                const retryOnlineList = Array.isArray(retryDevices) ? mapOnlineDevices(retryDevices) : [];
                if (retryOnlineList.length > 0) {
                  setDeviceList(retryOnlineList);
                  return;
                }
              }
            } catch (refreshErr: any) {
              console.warn("[RealtimePanel] Token refresh & retry failed:", refreshErr?.message || refreshErr);
            }
          }
          const mockDevices: EzvizDevice[] = [
            {
              label: "1号监控点-核心区 (模拟)",
              value: "ezopen://open.ys7.com/GG1317579/1.hd.live",
            },
            {
              label: "2号监控点-外围防护 (模拟)",
              value: "ezopen://open.ys7.com/GG1317580/1.hd.live",
            },
          ];
          setDeviceList(mockDevices);
        } finally {
          setIsFetchingDevices(false);
        }
      },
      [ezvizAppKey, ezvizAppSecret],
    );

    useEffect(() => {
      if (tempToken && tempToken.length > 20) {
        fetchDeviceList(tempToken);
        const interval = setInterval(() => fetchDeviceList(tempToken), 30000);
        return () => clearInterval(interval);
      }
    }, [tempToken, fetchDeviceList]);

    const handleRefreshEzvizToken = useCallback(async () => {
      if (!ezvizAppKey || !ezvizAppSecret) return;
      setIsFetchingToken(true);
      try {
        const data = await getEzvizToken(ezvizAppKey, ezvizAppSecret);
        if (data && data.accessToken) {
          setTempToken(data.accessToken);
        }
      } catch (err: any) {
        console.warn("[RealtimePanel] Failed to refresh token:", err?.message || err);
      } finally {
        setIsFetchingToken(false);
      }
    }, [ezvizAppKey, ezvizAppSecret]);

    useEffect(() => {
      if (ezvizAppKey && ezvizAppSecret && (!tempToken || tempToken.length < 20)) {
        handleRefreshEzvizToken();
      }
    }, [ezvizAppKey, ezvizAppSecret, tempToken, handleRefreshEzvizToken]);

    // 进入页面时自动连接：优先复用上次选中的在线设备，其次默认“龙游机器狗”，最后选首台在线设备
    useEffect(() => {
      if (hasAutoConnectedRef.current) return;
      if (deviceList.length === 0) return;

      const effectiveToken = tempToken || config.accessToken;
      if (!effectiveToken || effectiveToken.length < 20) return;

      const matchedOnline = config.streamUrl ? deviceList.find((d) => d.value === config.streamUrl) : undefined;
      const preferredDog = deviceList.find((d) => d.label.includes("龙游机器狗"));
      const targetDevice = matchedOnline || preferredDog || deviceList[0];

      hasAutoConnectedRef.current = true;
      const needsConfigUpdate =
        config.streamUrl !== targetDevice.value || config.accessToken !== effectiveToken;

      if (needsConfigUpdate) {
        console.log("[RealtimePanel] Auto-loading online video:", targetDevice.label);
        const nextConfig = {
          ...config,
          streamUrl: targetDevice.value,
          accessToken: effectiveToken,
        };
        onConfigChange(nextConfig);
        localStorage.setItem("ai_analysis_stream_config", JSON.stringify(nextConfig));
        onConnect();
      } else if (connectVersion === 0) {
        console.log("[RealtimePanel] Auto-connecting saved online video:", targetDevice.label);
        onConnect();
      }
    }, [deviceList, config, tempToken, connectVersion, onConfigChange, onConnect]);

    const isPlayerFullscreen = (container: HTMLElement, player: any): boolean => {
      const fsEl =
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement;
      if (fsEl && (fsEl === container || container.contains(fsEl) || fsEl.contains(container))) {
        return true;
      }
      if (
        container.classList.contains("ezplayer-fullscreen") ||
        container.classList.contains("ezplayer-global-fullscreen")
      ) {
        return true;
      }
      if (player?.isCurrentFullscreen || player?.isFullscreen) {
        return true;
      }
      return false;
    };

    const applySmallWindowSize = () => {
      const container = playerContainerRef.current;
      const player = playerRef.current;
      if (!container || !player) return;

      if (isPlayerFullscreen(container, player)) {
        return;
      }

      const measureTarget = container.parentElement || container;
      const rect = measureTarget.getBoundingClientRect();
      const width = Math.round(measureTarget.clientWidth || rect.width || 0);
      const height = Math.round(measureTarget.clientHeight || rect.height || 0);
      if (!width || !height) return;

      try {
        if (typeof (player as any).reSize === "function") {
          (player as any).reSize(width, height);
        } else if (typeof (player as any).resize === "function") {
          (player as any).resize(width, height);
        }

        container.style.position = "relative";
        container.style.width = "100%";
        container.style.height = "100%";

        const dpr = (player as any).dpr || window.devicePixelRatio || 1;
        const wasmplayer = (player as any).jSPlugin?.player?.wasmplayer;
        if (typeof wasmplayer?.JSPlayM4_SetCanvasSize === "function") {
          wasmplayer.JSPlayM4_SetCanvasSize(Math.round(width * dpr), Math.round(height * dpr));
        }
      } catch (e) {
        console.error("[RealtimePanel] syncPlayerSize error:", e);
      }
    };

    const syncPlayerSize = () => {
      applySmallWindowSize();
      if (resizeTimeoutRef.current) {
        window.clearTimeout(resizeTimeoutRef.current);
      }
      resizeTimeoutRef.current = window.setTimeout(() => {
        applySmallWindowSize();
      }, 150);
    };

    const scheduleFullscreenExitSync = () => {
      fullscreenTimersRef.current.forEach((t) => window.clearTimeout(t));
      fullscreenTimersRef.current = [];
      applySmallWindowSize();
      window.requestAnimationFrame(() => applySmallWindowSize());
      fullscreenTimersRef.current.push(
        window.setTimeout(() => applySmallWindowSize(), 120),
        window.setTimeout(() => applySmallWindowSize(), 350),
      );
    };

    const destroyPlayer = () => {
      resizeObserverRef.current?.disconnect();
      mutationObserverRef.current?.disconnect();
      resizeObserverRef.current = null;
      mutationObserverRef.current = null;
      if (fullscreenChangeHandlerRef.current) {
        document.removeEventListener("fullscreenchange", fullscreenChangeHandlerRef.current);
        document.removeEventListener("webkitfullscreenchange", fullscreenChangeHandlerRef.current);
        fullscreenChangeHandlerRef.current = null;
      }
      if (windowResizeHandlerRef.current) {
        window.removeEventListener("resize", windowResizeHandlerRef.current);
        windowResizeHandlerRef.current = null;
      }
      if (resizeTimeoutRef.current) {
        window.clearTimeout(resizeTimeoutRef.current);
        resizeTimeoutRef.current = null;
      }
      fullscreenTimersRef.current.forEach((t) => window.clearTimeout(t));
      fullscreenTimersRef.current = [];
      const player = playerRef.current;
      if (!player) return;
      try {
        player.stop?.();
      } catch {}
      try {
        player.destroy?.();
      } catch {}
      playerRef.current = null;
      const container = playerContainerRef.current;
      if (container) container.innerHTML = "";
    };

    useEffect(() => {
      return () => destroyPlayer();
    }, []);

    useEffect(() => {
      if (!connectVersion) return;

      const seq = ++initSeqRef.current;
      const { streamUrl, accessToken } = config;
      const container = playerContainerRef.current;
      if (!container) return;

      destroyPlayer();
      onStatusChange("connecting", null);

      const boot = async () => {
        await new Promise((resolve) => window.setTimeout(resolve, 100));
        if (seq !== initSeqRef.current) return;

        try {
          container.id = "ai-analysis-ezviz-container";
          container.innerHTML = "";

          const template =
            streamUrl.toLowerCase().includes(".playback") || streamUrl.toLowerCase().includes(".record")
              ? "pcRec"
              : "pcLive";

          const player = new EZUIKitPlayer({
            id: container.id,
            url: streamUrl,
            accessToken,
            template,
            plugin: ["talk", "ptz"],
            autoplay: true,
            muted: true,
            audio: false,
            volumeOptions: { muted: true },
            useWebCodecs: false,
            scaleMode: 1,
            showPt: true,
            width: container.clientWidth > 0 ? container.clientWidth : 1280,
            height: container.clientHeight > 0 ? container.clientHeight : 720,
            handleSuccess: () => {
              if (seq !== initSeqRef.current) return;
              window.setTimeout(() => syncPlayerSize(), 0);
              window.setTimeout(() => syncPlayerSize(), 120);
              window.setTimeout(() => syncPlayerSize(), 360);
            },
            handleError: (playerError: unknown) => {
              if (seq !== initSeqRef.current) return;
              console.error("[RealtimePanel] EZUIKit error:", playerError);
              const message = JSON.stringify(playerError || {});
              onStatusChange(
                "error",
                message.includes("Janus") || message.includes("WebSocket")
                  ? tr("WebRTC 连接失败，建议在设置中尝试切换协议。", "WebRTC connection failed; try switching protocol in settings.")
                  : tr("播放器连接失败，请检查流地址与 Token 是否有效。", "Player connection failed; please verify stream URL and token."),
              );
            },
          } as any);

          playerRef.current = player;

          const ready = () => {
            if (seq !== initSeqRef.current) return;
            onStatusChange("ready", null);
            syncPlayerSize();
            window.setTimeout(() => syncPlayerSize(), 150);
            window.setTimeout(() => syncPlayerSize(), 350);
          };

          try {
            const firstFrameDisplay = EZUIKitPlayer.EVENTS?.firstFrameDisplay;
            if (firstFrameDisplay && player.eventEmitter?.on) {
              player.eventEmitter.on(firstFrameDisplay, ready);
            }
          } catch {}

          try {
            if (player.eventEmitter?.on) {
              player.eventEmitter.on("play", ready);
            }
          } catch {}

          const resizeObserver = new ResizeObserver(() => {
            window.requestAnimationFrame(() => syncPlayerSize());
          });
          resizeObserver.observe(container);
          if (container.parentElement) {
            resizeObserver.observe(container.parentElement);
          }
          resizeObserverRef.current = resizeObserver;

          const mutationObserver = new MutationObserver(() => {
            window.requestAnimationFrame(() => syncPlayerSize());
          });
          mutationObserver.observe(container, { childList: true, subtree: true });
          mutationObserverRef.current = mutationObserver;

          const handleFullscreenChange = () => {
            const c = playerContainerRef.current;
            const p = playerRef.current;
            if (!c || !p) return;
            if (!isPlayerFullscreen(c, p)) {
              scheduleFullscreenExitSync();
            }
          };
          document.addEventListener("fullscreenchange", handleFullscreenChange);
          document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
          fullscreenChangeHandlerRef.current = handleFullscreenChange;

          try {
            (player as any).on?.("fullscreenChange", (evt: any) => {
              if (!evt?.isCurrentFullscreen && !evt?.isFullscreen) {
                scheduleFullscreenExitSync();
              }
            });
            (player as any).on?.("exitFullscreen", () => {
              scheduleFullscreenExitSync();
            });
          } catch {}

          const handleWindowResize = () => {
            window.requestAnimationFrame(() => syncPlayerSize());
          };
          window.addEventListener("resize", handleWindowResize);
          windowResizeHandlerRef.current = handleWindowResize;

          window.setTimeout(() => {
            if (seq === initSeqRef.current && statusRef.current !== "ready") {
              ready();
            }
          }, 2400);
        } catch (playerError: any) {
          console.error("Failed to initialize player:", playerError);
          onStatusChange("error", `${tr("播放器初始化失败：", "Player initialization failed: ")}${playerError?.message || tr("未知错误", "Unknown error")}`);
        }
      };

      boot();

      return () => {
        if (seq === initSeqRef.current) destroyPlayer();
      };
    }, [config, connectVersion]);

    const handleSaveConfig = () => {
      const nextConfig = {
        streamUrl: tempUrl.trim(),
        accessToken: tempToken.trim(),
      };
      onConfigChange(nextConfig);
      localStorage.setItem("ai_analysis_stream_config", JSON.stringify(nextConfig));
      localStorage.setItem("EZVIZ_APP_KEY", ezvizAppKey.trim());
      localStorage.setItem("EZVIZ_APP_SECRET", ezvizAppSecret.trim());
      onConnect();
    };

    const handleToggleAutoAnalysis = () => {
      if (activeRecordingTask) {
        setShowDisableConfirm(true);
      } else {
        if (status !== "ready") {
          setShowNotReadyWarning(true);
          return;
        }
        setShowEnableConfirm(true);
      }
    };

    const touchBtnStyle = isTouchPrimary ? { minHeight: "44px" } : undefined;
    const touchIconStyle = isTouchPrimary ? { minWidth: "44px", minHeight: "44px" } : undefined;

    return (
      <div className={isDesktopLayout ? "h-full flex flex-col" : "flex-1 min-h-0 flex flex-col gap-2 text-xs"}>
        {/* Top Toolbar: Desktop Web 保留原版大圆角切换 + 自动分析胶囊 + 圆形设置按钮，Pad 保留紧凑单行工具栏 */}
        {isDesktopLayout ? (
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between border-b border-slate-800/50 pb-4 mb-3 shrink-0">
            <div className="flex flex-wrap items-center justify-between w-full gap-3">
              <div className="flex items-center gap-2 rounded-2xl border border-slate-800 bg-slate-950/60 p-1">
                <button
                  type="button"
                  disabled={!!activeRecordingTask}
                  onClick={() => onTabChange("offline")}
                  className={`rounded-xl px-4 py-2 text-xs font-semibold transition-all disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed ${
                    activeTab === "offline"
                      ? "bg-blue-600 text-white shadow-md shadow-blue-900/20"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                  title={activeRecordingTask ? tr("自动分析运行中，禁用模式切换", "Auto-analysis running; mode switch disabled") : tr("离线分析", "Offline Analysis")}
                >
                  <span className="flex items-center gap-1.5">
                    <Camera className="h-3.5 w-3.5" />
                    {tr("离线分析", "Offline Analysis")}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!!activeRecordingTask}
                  onClick={() => onTabChange("realtime")}
                  className={`rounded-xl px-4 py-2 text-xs font-semibold transition-all disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed ${
                    activeTab === "realtime"
                      ? "bg-blue-600 text-white shadow-md shadow-blue-900/20"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                  title={activeRecordingTask ? tr("自动分析运行中，禁用模式切换", "Auto-analysis running; mode switch disabled") : tr("实时分析", "Live Analysis")}
                >
                  <span className="flex items-center gap-1.5">
                    <Radio className="h-3.5 w-3.5" />
                    {tr("实时分析", "Live Analysis")}
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-3">
                {/* 自动分析开关 */}
                <div
                  onClick={handleToggleAutoAnalysis}
                  className="flex items-center gap-2.5 px-3 py-1.5 rounded-2xl border border-slate-800 bg-slate-950/60 backdrop-blur-sm cursor-pointer select-none hover:border-slate-700 transition-colors"
                >
                  {activeRecordingTask && countdown !== null && countdown !== undefined && (
                    <div className="flex items-center gap-2 pr-2 mr-1 border-r border-slate-800">
                      <div className="flex items-center gap-1.5">
                        <Zap className="h-3 w-3 fill-blue-500 text-blue-500 animate-pulse" />
                        <span className="font-mono text-xs font-black text-blue-400 tabular-nums">
                          {countdown < 0 ? tr("时段外", "Paused") : `${countdown}s`}
                        </span>
                      </div>
                    </div>
                  )}
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    {tr("自动分析", "Auto Scan")}
                  </span>
                  <div
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-all duration-300 focus:outline-none pointer-events-none ${
                      activeRecordingTask ? "bg-blue-600 shadow-[0_0_10px_rgba(37,99,235,0.4)]" : "bg-slate-700"
                    }`}
                  >
                    <span
                      className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform duration-300 ${
                        activeRecordingTask ? "translate-x-5" : "translate-x-1"
                      }`}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowRecordingModal(true)}
                    disabled={!!activeRecordingTask}
                    className={`p-2 rounded-full border transition-all shadow-lg disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed ${
                      activeRecordingTask
                        ? "bg-red-950/60 border-red-800 text-red-400"
                        : "bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700"
                    }`}
                    title={activeRecordingTask ? tr("自动分析运行中，禁用配置修改", "Auto-analysis running; config locked") : tr("自动分析配置", "Auto Task Parameters")}
                  >
                    <SlidersHorizontal className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowSettings(true)}
                    disabled={!!activeRecordingTask}
                    className="p-2 rounded-full bg-slate-800 border border-slate-700 text-slate-100 hover:bg-slate-700 transition-all shadow-lg disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                    title={activeRecordingTask ? tr("自动分析运行中，禁用监控配置", "Auto-analysis running; settings locked") : tr("监控配置", "Stream Settings")}
                  >
                    <Settings className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/60 shrink-0">
            <div className="flex items-center bg-slate-950/70 p-0.5 rounded-lg border border-slate-800/80 h-8 shrink-0">
              <button
                type="button"
                disabled={!!activeRecordingTask}
                onClick={() => onTabChange("offline")}
                title={activeRecordingTask ? tr("自动分析运行中，禁用模式切换", "Auto-analysis running; mode switch disabled") : tr("离线分析", "Offline Analysis")}
                className={`h-full px-3 rounded-md text-xs font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 cursor-pointer ${
                  activeTab === "offline"
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Camera className="h-3.5 w-3.5" />
                {tr("离线分析", "Offline Analysis")}
              </button>
              <button
                type="button"
                disabled={!!activeRecordingTask}
                onClick={() => onTabChange("realtime")}
                title={activeRecordingTask ? tr("自动分析运行中，禁用模式切换", "Auto-analysis running; mode switch disabled") : tr("实时分析", "Live Analysis")}
                className={`h-full px-3 rounded-md text-xs font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 cursor-pointer ${
                  activeTab === "realtime"
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Radio className="h-3.5 w-3.5" />
                {tr("实时分析", "Live Analysis")}
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div
                onClick={handleToggleAutoAnalysis}
                className="flex items-center gap-2 px-2.5 h-8 rounded-lg border border-slate-800/80 bg-slate-950/70 hover:border-slate-700 transition-colors cursor-pointer select-none"
              >
                {activeRecordingTask && countdown !== null && countdown !== undefined && (
                  <div className="flex items-center gap-1 pr-1.5 border-r border-slate-800">
                    <Zap className="h-3 w-3 fill-blue-500 text-blue-500 animate-pulse" />
                    <span className="font-mono text-[11px] font-bold text-blue-400 tabular-nums">
                      {countdown < 0 ? tr("时段外", "Paused") : `${countdown}s`}
                    </span>
                  </div>
                )}
                <span className="text-[11px] font-medium text-slate-300">{tr("自动分析", "Auto Scan")}</span>
                <div
                  className={`relative inline-flex h-4 w-7 items-center rounded-full transition-all pointer-events-none ${
                    activeRecordingTask ? "bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.45)]" : "bg-slate-700"
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                      activeRecordingTask ? "translate-x-3.5" : "translate-x-0.5"
                    }`}
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowRecordingModal(true)}
                disabled={!!activeRecordingTask}
                title={activeRecordingTask ? tr("自动分析运行中，禁用配置修改", "Auto-analysis running; config locked") : tr("自动任务参数", "Auto Task Parameters")}
                className={`h-8 w-8 rounded-lg border transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer active:scale-95 ${
                  activeRecordingTask
                    ? "bg-red-950/50 border-red-800/70 text-red-400"
                    : "bg-slate-950/70 border-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setShowSettings(true)}
                disabled={!!activeRecordingTask}
                title={activeRecordingTask ? tr("自动分析运行中，禁用监控配置", "Auto-analysis running; settings locked") : tr("监控流配置", "Stream Settings")}
                className="h-8 w-8 rounded-lg border border-slate-800/80 bg-slate-950/70 text-slate-300 hover:bg-slate-800 hover:text-white transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer active:scale-95"
              >
                <Settings className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Video Container & Floating Controls */}
        <div
          className={
            isDesktopLayout
              ? "rounded-2xl relative overflow-hidden flex-grow flex flex-col min-h-[320px]"
              : "relative overflow-hidden rounded-xl border border-slate-800 bg-black flex-1 min-h-[240px]"
          }
        >
          <div
            className={
              isDesktopLayout
                ? "relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 flex-grow flex flex-col min-h-0"
                : "w-full h-full relative"
            }
          >
            <div className={isDesktopLayout ? "relative w-full h-full min-h-0 flex-1" : "h-full w-full"}>
              <div ref={playerContainerRef} className="h-full w-full" />
            </div>

            {/* Status Display Overlays */}
            {status !== "ready" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 p-6 text-center z-10 select-none">
                {!isDesktopLayout && (
                  <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-950/60 text-blue-400">
                    {status === "connecting" ? (
                      <RefreshCw className="h-6 w-6 animate-spin" />
                    ) : status === "error" ? (
                      <AlertCircle className="h-6 w-6 text-red-400" />
                    ) : (
                      <Radio className="h-6 w-6" />
                    )}
                  </div>
                )}
                <div className="space-y-2 max-w-sm">
                  <div className="text-sm font-bold text-slate-100 tracking-wide font-sans">
                    {status === "connecting"
                      ? tr("正在连接监控视频", "Connecting Live Stream")
                      : status === "error"
                        ? tr("监控连接失败", "Stream Connection Failed")
                        : tr("监控未连接", "Stream Disconnected")}
                  </div>
                  <p className="text-xs leading-relaxed text-slate-400 font-sans">
                    {status === "connecting"
                      ? tr("系统正在努力建立安全监控流连接，请稍候...", "Initializing player and connecting live inspection stream...")
                      : status === "error"
                        ? error || tr("无法获取实时视频流数据，请确认配置或网络连接。", "Stream connection failed. Check settings or refresh Token.")
                        : tr("请点击右上角设置图标，配置正确的萤石监控流地址。", "Click Settings in the top-right to configure your EZVIZ stream URL.")}
                  </p>
                  {status === "error" && (
                    <p className="text-[10px] text-amber-500/80 font-medium pt-1">
                      {tr("提示：请确保填写的 AppKey, Secret 和流地址均有效且匹配", "Tip: Ensure AppKey, AppSecret, and stream URL are valid.")}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Floating Action Controls: Desktop Web 原版右上角胶囊，Pad 端右侧竖向抓拍条 */}
            {useHorizontalDock ? (
              <div className="absolute right-3 top-3 flex items-center gap-2 z-20">
                {(isManualVideoRecording || isManualAudioRecording) && (
                  <div className="flex items-center gap-2 rounded-full bg-red-600/90 px-3 py-1.5 text-[10px] font-bold text-white shadow-lg backdrop-blur-md">
                    <div className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                    <span>{isManualVideoRecording ? "REC" : "AUDIO"}</span>
                    <span className="font-mono">
                      {isManualVideoRecording
                        ? `${Math.floor(manualVideoDuration / 60).toString().padStart(2, "0")}:${(manualVideoDuration % 60).toString().padStart(2, "0")}`
                        : `${Math.floor(manualAudioDuration / 60).toString().padStart(2, "0")}:${(manualAudioDuration % 60).toString().padStart(2, "0")}`}
                    </span>
                  </div>
                )}
                {activeRecordingTask && (
                  <div className="flex items-center gap-2 rounded-full border border-red-900/50 bg-red-950/40 px-3 py-1.5 backdrop-blur-md">
                    <div className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                    <span className="text-[10px] font-bold text-red-400 uppercase tracking-wider">
                      {tr("正在自动分析", "Auto Analyzing")}
                    </span>
                  </div>
                )}

                <div className="flex items-center gap-1 rounded-full bg-slate-800/80 p-1 border border-slate-700/50 backdrop-blur-sm shadow-lg">
                  <button
                    type="button"
                    onClick={handleManualCaptureClick}
                    disabled={status !== "ready" || !!activeRecordingTask}
                    className="p-1.5 rounded-full text-slate-100 hover:bg-slate-700 transition-all disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                    title={activeRecordingTask ? tr("自动分析运行中，禁用手动截图", "Auto-analysis running; snapshot disabled") : tr("手动截图", "Capture Snapshot")}
                  >
                    <Camera className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleManualVideoToggle}
                    disabled={status !== "ready" || !!activeRecordingTask || (isGlobalRecording && !isManualVideoRecording)}
                    className={`p-1.5 rounded-full transition-all disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed ${
                      isManualVideoRecording ? "bg-red-600 text-white animate-pulse" : "text-slate-100 hover:bg-slate-700"
                    }`}
                    title={
                      activeRecordingTask
                        ? tr("自动分析运行中，禁用手动录像", "Auto-analysis running; video record disabled")
                        : isManualVideoRecording
                          ? tr("停止录像", "Stop Recording")
                          : tr("开始录像", "Start Recording")
                    }
                  >
                    <Video className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleManualAudioToggle}
                    disabled={status !== "ready" || !!activeRecordingTask || (isGlobalRecording && !isManualAudioRecording)}
                    className={`p-1.5 rounded-full transition-all disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed ${
                      isManualAudioRecording ? "bg-red-600 text-white animate-pulse" : "text-slate-100 hover:bg-slate-700"
                    }`}
                    title={
                      activeRecordingTask
                        ? tr("自动分析运行中，禁用手动录音", "Auto-analysis running; audio record disabled")
                        : isManualAudioRecording
                          ? tr("停止录音", "Stop Audio")
                          : tr("开始录音", "Record Audio")
                    }
                  >
                    <Mic className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ) : (
              <>
                {(isManualVideoRecording || isManualAudioRecording) && (
                  <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-red-600/90 px-2.5 py-1 text-[9px] font-bold text-white shadow-lg backdrop-blur-md z-15">
                    <div className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                    <span>{isManualVideoRecording ? "REC" : "AUDIO"}</span>
                    <span className="font-mono">
                      {isManualVideoRecording
                        ? `${Math.floor(manualVideoDuration / 60).toString().padStart(2, "0")}:${(manualVideoDuration % 60).toString().padStart(2, "0")}`
                        : `${Math.floor(manualAudioDuration / 60).toString().padStart(2, "0")}:${(manualAudioDuration % 60).toString().padStart(2, "0")}`}
                    </span>
                  </div>
                )}

                {activeRecordingTask && (
                  <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full border border-red-900/50 bg-red-950/60 px-2.5 py-1 backdrop-blur-md z-15">
                    <div className="h-1.5 w-1.5 rounded-full bg-red-500 animate-pulse" />
                    <span className="text-[9px] font-bold text-red-400 uppercase tracking-wider">
                      {tr("自动任务运行中", "Auto Task Running")}
                    </span>
                  </div>
                )}

                <div className="absolute right-2 top-1/2 -translate-y-1/2 flex flex-col items-center gap-1 rounded-xl bg-slate-900/65 p-1 border border-slate-700/40 backdrop-blur-md shadow-xl z-20">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.9 }}
                    onClick={handleManualCaptureClick}
                    disabled={status !== "ready" || !!activeRecordingTask}
                    className="w-8 h-8 rounded-lg bg-slate-950/55 hover:bg-slate-800/80 text-slate-100 flex items-center justify-center transition-colors disabled:opacity-30 cursor-pointer"
                    title={tr("手动截图", "Capture Snapshot")}
                  >
                    <Camera className="h-4 w-4 text-blue-400" />
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.9 }}
                    onClick={handleManualVideoToggle}
                    disabled={status !== "ready" || !!activeRecordingTask || (isGlobalRecording && !isManualVideoRecording)}
                    className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors disabled:opacity-30 cursor-pointer ${
                      isManualVideoRecording
                        ? "bg-red-600 text-white animate-pulse"
                        : "bg-slate-950/55 text-slate-100 hover:bg-slate-800/80"
                    }`}
                    title={tr("手动录像", "Record Video")}
                  >
                    <Video className={`h-4 w-4 ${isManualVideoRecording ? "text-white" : "text-emerald-400"}`} />
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.9 }}
                    onClick={handleManualAudioToggle}
                    disabled={status !== "ready" || !!activeRecordingTask || (isGlobalRecording && !isManualAudioRecording)}
                    className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors disabled:opacity-30 cursor-pointer ${
                      isManualAudioRecording
                        ? "bg-red-600 text-white animate-pulse"
                        : "bg-slate-950/55 text-slate-100 hover:bg-slate-800/80"
                    }`}
                    title={tr("手动录音", "Record Audio")}
                  >
                    <Mic className={`h-4 w-4 ${isManualAudioRecording ? "text-white" : "text-amber-400"}`} />
                  </motion.button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Stream Settings Modal */}
        <AnimatePresence>
          {showSettings && (
            <div className="fixed inset-0 z-[160] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowSettings(false)}
                className="absolute inset-0 bg-black/75 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 15 }}
                className="relative w-full max-w-[500px] rounded-3xl border border-slate-800 bg-[#0f172a] shadow-2xl flex flex-col overflow-hidden max-h-[88vh]"
              >
                <div className="flex items-center justify-between border-b border-slate-800 p-4 sm:p-5 bg-slate-900/50">
                  <div className="flex items-center gap-2">
                    <div className="rounded-lg bg-blue-500/10 p-1.5">
                      <Settings className="h-4 w-4 text-blue-400" />
                    </div>
                    <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-100">
                      {tr("监控流配置", "Stream Settings")}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowSettings(false)}
                    className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-white flex items-center justify-center cursor-pointer"
                    style={touchIconStyle}
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-6">
                  <section className="space-y-4">
                    <div>
                      <h3 className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2">
                        {tr("萤石云开发者凭证", "EZVIZ Developer Credentials")}
                      </h3>
                      <div className="space-y-3 rounded-2xl border border-slate-800/50 bg-slate-950/40 p-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <label className="text-[10px] text-slate-500 uppercase">App Key</label>
                            <input
                              type="text"
                              value={ezvizAppKey}
                              onChange={(e) => setEzvizAppKey(e.target.value)}
                              placeholder="AppKey"
                              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 font-mono text-[11px] text-slate-100 placeholder:text-slate-700 focus:border-blue-500/50 focus:outline-none"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <label className="text-[10px] text-slate-500 uppercase">App Secret</label>
                            <input
                              type="password"
                              value={ezvizAppSecret}
                              onChange={(e) => setEzvizAppSecret(e.target.value)}
                              placeholder="Secret"
                              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 font-mono text-[11px] text-slate-100 placeholder:text-slate-700 focus:border-blue-500/50 focus:outline-none"
                            />
                          </div>
                        </div>
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          onClick={handleRefreshEzvizToken}
                          disabled={isFetchingToken || !ezvizAppKey || !ezvizAppSecret}
                          className="flex w-full items-center justify-center gap-2 rounded-xl border border-blue-900/30 bg-blue-950/20 hover:bg-blue-900/35 py-2.5 text-[11px] font-bold uppercase tracking-wider text-blue-400 transition-colors disabled:opacity-50 cursor-pointer"
                          style={touchBtnStyle}
                        >
                          <RefreshCw className={`h-4 w-4 ${isFetchingToken ? "animate-spin" : ""}`} />
                          {isFetchingToken
                            ? tr("正在获取 Token...", "Fetching Token...")
                            : tr("自动获取并刷新 Access Token", "Auto Fetch & Refresh Access Token")}
                        </motion.button>
                      </div>
                    </div>

                    <div>
                      <h3 className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2">
                        {tr("监控镜头与在线设备", "Cameras & Online Devices")}
                      </h3>
                      <div className="space-y-4 rounded-2xl border border-slate-800/50 bg-slate-950/40 p-4">
                        <div className="space-y-1.5">
                          <label className="text-[10px] text-slate-500 uppercase">
                            {tr("选择镜头设备", "Select Camera")}
                          </label>
                          <div className="relative">
                            <select
                              value={tempUrl}
                              onChange={(e) => setTempUrl(e.target.value)}
                              className="w-full appearance-none rounded-xl border border-slate-800 bg-slate-950 pl-10 pr-16 py-2.5 font-mono text-[11px] text-slate-100 focus:outline-none focus:border-blue-500/50"
                              style={touchBtnStyle}
                            >
                              {deviceList.length === 0 ? (
                                <option value={DEFAULT_STREAM_URL}>
                                  {tr("默认测试流", "Default Test Stream")} ({DEFAULT_STREAM_URL})
                                </option>
                              ) : (
                                deviceList.map((dev, idx) => (
                                  <option key={idx} value={dev.value}>
                                    {dev.label}
                                  </option>
                                ))
                              )}
                            </select>
                            <Video className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                            <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => tempToken && fetchDeviceList(tempToken)}
                                disabled={isFetchingDevices || !tempToken}
                                className="p-1 rounded text-slate-500 hover:text-blue-400 cursor-pointer"
                                title={tr("刷新设备列表", "Refresh device list")}
                              >
                                <RefreshCw className={`h-4 w-4 ${isFetchingDevices ? "animate-spin" : ""}`} />
                              </button>
                              <ChevronDown className="h-4 w-4 text-slate-500 pointer-events-none" />
                            </div>
                          </div>
                          {isFetchingDevices && (
                            <div className="flex items-center gap-2 text-[10px] text-blue-400 animate-pulse pt-1">
                              <RefreshCw className="h-3 w-3 animate-spin" />
                              {tr("正在刷新设备列表...", "Refreshing device list...")}
                            </div>
                          )}
                        </div>

                        <div className="flex gap-2.5 pt-2">
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.96 }}
                            onClick={() => setShowSettings(false)}
                            className="flex-1 rounded-xl border border-slate-800 bg-slate-900 hover:bg-slate-800 py-2.5 text-xs font-bold text-slate-400 hover:text-slate-200 cursor-pointer"
                            style={touchBtnStyle}
                          >
                            {tr("取消", "Cancel")}
                          </motion.button>
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.96 }}
                            onClick={() => {
                              handleSaveConfig();
                              setShowSettings(false);
                            }}
                            className="flex-[2] rounded-xl bg-blue-600 hover:bg-blue-500 py-2.5 text-xs font-bold text-white shadow-md shadow-blue-500/20 cursor-pointer"
                            style={touchBtnStyle}
                          >
                            {tr("保存并连接", "Save & Connect")}
                          </motion.button>
                        </div>
                      </div>
                    </div>
                  </section>

                  {error && (
                    <div className="flex items-start gap-2 rounded-xl border border-red-900/50 bg-red-950/30 p-3.5 text-xs text-red-300">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Enable Auto Inspection Confirm Dialog (with preset summary card) */}
        <AnimatePresence>
          {showEnableConfirm && (
            <div className="fixed inset-0 flex items-center justify-center p-4 z-[170]">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowEnableConfirm(false)}
                className="absolute inset-0 bg-black/70 backdrop-blur-sm z-[110]"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 12 }}
                className="relative w-full max-w-[420px] rounded-3xl border border-slate-800 bg-[#0f172a] overflow-hidden shadow-2xl z-[170]"
              >
                <div className="flex items-center justify-between border-b border-slate-800 p-4 sm:p-5 bg-slate-900/40">
                  <div className="flex items-center gap-2">
                    <div className="rounded-lg bg-blue-500/10 p-1.5">
                      <BrainCircuit className="h-4 w-4 text-blue-400" />
                    </div>
                    <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-100">
                      {tr("开启自动周期巡检", "Enable Auto Inspection")}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowEnableConfirm(false)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="p-5 space-y-4">
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {tr(
                      "确定开启自动任务吗？系统将按照设定的时间间隔和规则，自动进行画面采集并推送至 AI 引擎深度研判。",
                      "Start auto inspection? The system will periodically capture frames and send them to the AI engine.",
                    )}
                  </p>

                  {(() => {
                    const currentConfig = resolveRecordingConfig() || {
                      videoEnabled: true,
                      duration: 5,
                      audioEnabled: false,
                      imageCaptureEnabled: true,
                      imageQuality: "HD",
                      triggerInterval: 5,
                      timeRange: { startTime: "00:00", endTime: "23:59" },
                    };
                    return (
                      <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2.5 font-mono text-[11px]">
                        <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
                          <span className="text-slate-400 font-sans font-semibold">
                            {tr("当前预设分析配置", "Current Preset Parameters")}
                          </span>
                          <span className="flex items-center gap-1.5 text-emerald-400 text-[10px] font-sans font-medium">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            {tr("就绪", "Ready")}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-y-1.5 gap-x-3">
                          <div className="flex justify-between gap-1">
                            <span className="text-slate-500 font-sans">{tr("分析间隔:", "Interval:")}</span>
                            <span className="text-slate-200 font-bold">{currentConfig.triggerInterval}s</span>
                          </div>
                          <div className="flex justify-between gap-1">
                            <span className="text-slate-500 font-sans">{tr("画面质量:", "Quality:")}</span>
                            <span className="text-slate-200 font-bold">{currentConfig.imageQuality || "HD"}</span>
                          </div>
                          <div className="flex justify-between gap-1 col-span-2">
                            <span className="text-slate-500 font-sans">{tr("监测时段:", "Active Hours:")}</span>
                            <span className="text-slate-200 font-bold">
                              {currentConfig.timeRange?.startTime || "00:00"} - {currentConfig.timeRange?.endTime || "23:59"}
                            </span>
                          </div>
                          <div className="flex justify-between gap-1 col-span-2">
                            <span className="text-slate-500 font-sans">{tr("短视频抓拍:", "Video Clip:")}</span>
                            <span className="text-slate-200 font-bold">
                              {currentConfig.videoEnabled
                                ? tr(`启用 (${currentConfig.duration}s)`, `Enabled (${currentConfig.duration}s)`)
                                : tr("已禁用", "Disabled")}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="flex flex-col gap-2">
                    <div className="flex gap-2">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() => setShowEnableConfirm(false)}
                        className="flex-1 rounded-xl border border-slate-800 bg-slate-900 hover:bg-slate-800 py-2.5 text-xs font-bold text-slate-400 hover:text-slate-200 cursor-pointer"
                        style={touchBtnStyle}
                      >
                        {tr("取消", "Cancel")}
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() => {
                          const savedConfig = resolveRecordingConfig();
                          if (savedConfig) {
                            onSaveRecordingTask(savedConfig);
                          } else {
                            onSaveRecordingTask({
                              videoEnabled: true,
                              duration: 5,
                              audioEnabled: false,
                              audioBitrate: 128,
                              imageCaptureEnabled: true,
                              imageQuality: "HD",
                              triggerInterval: 5,
                              timeRange: {
                                startDate: new Date().toISOString().split("T")[0],
                                endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
                                startTime: "00:00",
                                endTime: "23:59",
                              },
                              storagePath: "",
                              storageEnabled: false,
                            });
                          }
                          setShowEnableConfirm(false);
                        }}
                        className="flex-[1.5] rounded-xl bg-blue-600 hover:bg-blue-500 py-2.5 text-xs font-bold text-white shadow-md shadow-blue-500/20 cursor-pointer"
                        style={touchBtnStyle}
                      >
                        {tr("确定开启", "Start")}
                      </motion.button>
                    </div>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      onClick={() => {
                        setShowEnableConfirm(false);
                        setShowRecordingModal(true);
                      }}
                      className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-blue-900/30 bg-blue-950/20 hover:bg-blue-900/30 py-2.5 text-xs font-bold text-blue-400 cursor-pointer"
                      style={touchBtnStyle}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      {tr("配置自动任务参数", "Configure Auto Parameters")}
                    </motion.button>
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Disable Confirm Dialog */}
        <AnimatePresence>
          {showDisableConfirm && (
            <div className="fixed inset-0 flex items-center justify-center p-4 z-[170]">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowDisableConfirm(false)}
                className="absolute inset-0 bg-slate-950/80 backdrop-blur-md z-[110]"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 15 }}
                transition={{ type: "spring", damping: 25, stiffness: 350 }}
                className="relative w-full max-w-[420px] rounded-3xl border border-red-500/20 bg-slate-900 shadow-[0_0_50px_rgba(239,68,68,0.15)] overflow-hidden z-[170]"
              >
                <div className="flex items-center justify-between border-b border-slate-800/80 p-5 bg-gradient-to-r from-red-950/20 via-slate-900 to-slate-900">
                  <div className="flex items-center gap-3">
                    <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-2">
                      <AlertCircle className="h-4 w-4 text-red-400 animate-pulse" />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-slate-100 font-sans tracking-wide">
                        {tr("停止自动巡检", "Stop Auto Inspection")}
                      </h2>
                      <p className="text-[10px] text-slate-500 font-mono tracking-wider uppercase mt-0.5">
                        Disable Auto Inspection
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowDisableConfirm(false)}
                    className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-all cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="p-6 space-y-5">
                  <div className="bg-slate-950/40 border border-slate-800/50 rounded-2xl p-4 space-y-3">
                    <p className="text-xs text-slate-300 leading-relaxed font-sans">
                      {tr("当前有正在执行中的周期巡检，是否确定立即停止？", "An auto inspection loop is currently running. Stop it immediately?")}
                    </p>
                    <div className="space-y-2 pt-2 border-t border-slate-800/40">
                      <div className="flex items-start gap-2 text-[11px] text-slate-400">
                        <span className="text-red-500 font-bold">•</span>
                        <span>{tr("停止后将不再自动收集监控切片及视频素材", "Automatic snapshot and video collection will stop")}</span>
                      </div>
                      <div className="flex items-start gap-2 text-[11px] text-slate-400">
                        <span className="text-red-500 font-bold">•</span>
                        <span>{tr("后台自动循环触发的 AI 巡检分析任务将立即终止", "Background AI inspection tasks will terminate immediately")}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => setShowDisableConfirm(false)}
                      className="flex-1 rounded-xl border border-slate-800 bg-slate-950 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:border-slate-700 hover:text-slate-100 transition-all cursor-pointer"
                      style={touchBtnStyle}
                    >
                      {tr("取消", "Cancel")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onStopRecordingTask();
                        setShowDisableConfirm(false);
                      }}
                      className="flex-[1.4] rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 py-2.5 text-xs font-bold text-white shadow-[0_4px_15px_rgba(239,68,68,0.25)] transition-all cursor-pointer"
                      style={touchBtnStyle}
                    >
                      {tr("确认停止", "Stop Now")}
                    </button>
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Stream Not Ready Warning Modal */}
        <AnimatePresence>
          {showNotReadyWarning && (
            <div className="fixed inset-0 flex items-center justify-center p-4 z-[170]">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowNotReadyWarning(false)}
                className="absolute inset-0 bg-slate-950/80 backdrop-blur-md z-[110]"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 15 }}
                className="relative w-full max-w-[380px] rounded-3xl border border-amber-500/25 bg-slate-900 shadow-2xl overflow-hidden z-[170]"
              >
                <div className="flex items-center justify-between border-b border-slate-800/80 p-4 bg-gradient-to-r from-amber-950/25 via-slate-900 to-slate-900">
                  <div className="flex items-center gap-2.5">
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 p-2">
                      <AlertCircle className="h-4 w-4 text-amber-400" />
                    </div>
                    <h2 className="text-sm font-bold text-slate-100">{tr("系统提示", "System Notice")}</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNotReadyWarning(false)}
                    className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="p-5 space-y-4">
                  <div className="bg-slate-950/50 border border-slate-800/60 rounded-2xl p-4 space-y-1.5 text-center">
                    <p className="text-sm font-semibold text-amber-400">
                      {tr("视频流尚未加载就绪", "Video Stream Not Ready")}
                    </p>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {tr(
                        "请等待监控画面正常播放，确保视频流连接就绪后再开启自动分析功能。",
                        "Please wait until the live video stream is playing before enabling auto inspection.",
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNotReadyWarning(false)}
                    className="w-full rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 py-2.5 text-xs font-bold text-slate-950 cursor-pointer"
                    style={touchBtnStyle}
                  >
                    {tr("我知道了", "Got It")}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        <RecordingConfigModal
          isOpen={showRecordingModal}
          onClose={() => setShowRecordingModal(false)}
          onSave={onSaveRecordingTask}
          onStop={onStopRecordingTask}
          isActive={!!activeRecordingTask}
          initialConfig={activeRecordingTask?.config}
        />
      </div>
    );
  },
);
