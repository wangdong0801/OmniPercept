import React, { useEffect, useState } from "react";
import { Film } from "lucide-react";
import { extractVideoFirstFrame, getCachedVideoFirstFrame } from "../../utils/videoThumbnail";

interface VideoThumbnailProps {
  src?: string;
  poster?: string;
  alt?: string;
  className?: string;
  fallback?: React.ReactNode;
}

/**
 * 视频首帧缩略图组件：
 * 1. 优先展示传入的 poster 或内存缓存的首帧图片；
 * 2. 自动提取视频首帧并渲染为 <img>（规避原生 <video> 首帧黑屏及控件干扰）；
 * 3. 若因跨域限制无法 Canvas 抽帧，回退至无控件静音 <video> 定位首帧；
 * 4. 若视频源已失效，平滑展示 fallback 占位。
 */
export const VideoThumbnail: React.FC<VideoThumbnailProps> = ({
  src,
  poster,
  alt = "Video thumbnail",
  className = "h-full w-full object-cover",
  fallback,
}) => {
  const [frameSrc, setFrameSrc] = useState<string | null>(() => {
    if (poster) return poster;
    return getCachedVideoFirstFrame(src) || null;
  });
  const [posterFailed, setPosterFailed] = useState(false);
  const [extractDone, setExtractDone] = useState<boolean>(() => Boolean(poster || getCachedVideoFirstFrame(src)));
  const [videoFallbackFailed, setVideoFallbackFailed] = useState(false);

  useEffect(() => {
    setPosterFailed(false);
    setVideoFallbackFailed(false);

    if (poster) {
      setFrameSrc(poster);
      setExtractDone(true);
      return;
    }

    const cached = getCachedVideoFirstFrame(src);
    if (cached) {
      setFrameSrc(cached);
      setExtractDone(true);
      return;
    }

    setFrameSrc(null);
    if (!src) {
      setExtractDone(true);
      return;
    }

    let cancelled = false;
    setExtractDone(false);

    extractVideoFirstFrame(src).then((extracted) => {
      if (cancelled) return;
      if (extracted) {
        setFrameSrc(extracted);
      }
      setExtractDone(true);
    });

    return () => {
      cancelled = true;
    };
  }, [src, poster]);

  // 若显式传入的 poster 加载失败，自动回退从视频源提取首帧
  useEffect(() => {
    if (!posterFailed || !src) return;
    let cancelled = false;
    setExtractDone(false);
    extractVideoFirstFrame(src).then((extracted) => {
      if (cancelled) return;
      if (extracted) {
        setFrameSrc(extracted);
      }
      setExtractDone(true);
    });
    return () => {
      cancelled = true;
    };
  }, [posterFailed, src]);

  if (frameSrc && !(posterFailed && frameSrc === poster)) {
    return (
      <img
        src={frameSrc}
        alt={alt}
        loading="lazy"
        decoding="async"
        className={className}
        onError={() => {
          if (frameSrc === poster) {
            setPosterFailed(true);
          } else {
            setFrameSrc(null);
          }
        }}
      />
    );
  }

  // Canvas 抽帧完成后若失败（例如无 CORS 头的外链视频），回退至无控件静音 video 显示首帧
  if (extractDone && src && !videoFallbackFailed) {
    return (
      <video
        src={src}
        muted
        playsInline
        preload="auto"
        className={`${className} pointer-events-none`}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          try {
            if (el.currentTime === 0) {
              const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
              el.currentTime = dur > 0 ? Math.min(0.05, dur * 0.05) : 0.05;
            }
          } catch {
            // ignore
          }
        }}
        onError={() => setVideoFallbackFailed(true)}
      />
    );
  }

  if (fallback) {
    return <>{fallback}</>;
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-slate-950 text-slate-600">
      <Film className="h-6 w-6" />
    </div>
  );
};
