import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, forwardRef, useCallback } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { useNavigate, useParams, useLocation, Routes, Route, Navigate, Link } from 'react-router-dom';
import { PROJECTS, CATEGORIES, SELECTED_PROJECT_ORDER, ARCHIVE_PROJECT_ORDER } from './constants';
import { Project, Category } from './types';
import { getRouteMetadata, syncDocumentMetadata } from './seo';

const StrikeButton = forwardRef<HTMLButtonElement, { children: React.ReactNode, onClick?: () => void, className?: string, disabled?: boolean, [key: string]: any }>(
  ({ children, onClick, className, disabled, ...rest }, ref) => {
    return (
      <button
        ref={ref}
        onClick={onClick}
        className={`transition-opacity duration-200 hover:opacity-100 ${className}`}
        disabled={disabled}
        {...rest}
      >
        {children}
      </button>
    );
  }
);
StrikeButton.displayName = 'StrikeButton';

const getTeaserPoster = (project: Project) => project.teaserPosterUrl || project.stills?.[0] || '';
const getProjectPoster = (project: Project) =>
  project.stills?.[0] || (!project.previewOnly ? project.teaserPosterUrl : '') || '';

const MAX_CACHED_VIDEOS = 16;

const isImageTeaser = (url: string) => /\.(gif|webp|png|jpe?g)(\?.*)?$/i.test(url);

const isContinuousSameSourceProject = (_project: Project | null | undefined) => false;

type SharedVideoOwner =
  | 'parked'
  | 'preview-desktop'
  | 'preview-mobile'
  | 'preview-archive-tile'
  | 'player';

function attachElementToHost(host: HTMLElement, el: HTMLElement) {
  if (el.parentNode === host) return;
  const hostWithMove = host as HTMLElement & {
    moveBefore?: (node: Node, child: Node | null) => void;
  };
  if (typeof hostWithMove.moveBefore === 'function' && el.isConnected) {
    try {
      hostWithMove.moveBefore(el, null);
      return;
    } catch {
      // Fall back to appendChild when moveBefore is unavailable or throws
    }
  }
  host.appendChild(el);
}

function paintVideoFrameToCanvas(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  objectFit: 'cover' | 'contain' = 'cover'
): boolean {
  if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) return false;
  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
  }
  canvas.style.objectFit = objectFit;
  canvas.style.objectPosition = 'center';
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return true;
}

interface PreviewPoolEntry {
  project: Project;
  hasFirstFrame: boolean;
}

function PooledPreviewMedia({
  project,
  isCurrent,
  isVisible,
  zIndex,
  shouldPlay,
  isContinuousShared = false,
  getSharedVideo,
  isPlayerOwningShared = false,
  isTeaserReleased = false,
  sharedOwnersRef,
  latestPreviewIdRef,
  teaserPositionsRef,
  onFirstFrame,
  onVideoError,
  registerVideoRef,
}: {
  key?: React.Key;
  project: Project;
  isCurrent: boolean;
  isVisible: boolean;
  zIndex: number;
  shouldPlay: boolean;
  isContinuousShared?: boolean;
  getSharedVideo?: (projectId: string) => HTMLVideoElement | null;
  isPlayerOwningShared?: boolean;
  isTeaserReleased?: boolean;
  sharedOwnersRef?: React.MutableRefObject<Record<string, SharedVideoOwner>>;
  latestPreviewIdRef: React.MutableRefObject<string>;
  teaserPositionsRef: React.MutableRefObject<Record<string, number>>;
  onFirstFrame: (projectId: string) => void;
  onVideoError?: (projectId: string) => void;
  registerVideoRef: (projectId: string, el: HTMLVideoElement | null) => void;
}) {
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const sharedHostRef = useRef<HTMLDivElement | null>(null);
  const sharedMirrorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const reportedRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);
  const loadedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seekSafetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const teaserUrl = project.teaserUrl || '';
  const isGifOrImage = isImageTeaser(teaserUrl);

  const reportFirstFrame = useCallback(() => {
    if (reportedRef.current) return;
    reportedRef.current = true;
    onFirstFrame(project.id);
  }, [onFirstFrame, project.id]);

  const scheduleFrameReveal = useCallback(
    (el: HTMLVideoElement) => {
      if (reportedRef.current) return;
      if (!shouldPlay) {
        reportFirstFrame();
        return;
      }
      const v = el as HTMLVideoElement & {
        requestVideoFrameCallback?: (cb: () => void) => number;
      };
      if (typeof v.requestVideoFrameCallback === 'function') {
        v.requestVideoFrameCallback(() => {
          if (latestPreviewIdRef.current === project.id && pendingSeekRef.current === null) {
            reportFirstFrame();
          }
        });
      }
      if (loadedTimerRef.current) clearTimeout(loadedTimerRef.current);
      const fallbackDelayMs = typeof v.requestVideoFrameCallback === 'function' ? 350 : 50;
      loadedTimerRef.current = setTimeout(() => {
        if (
          el.readyState >= 2 &&
          latestPreviewIdRef.current === project.id &&
          pendingSeekRef.current === null
        ) {
          reportFirstFrame();
        }
      }, fallbackDelayMs);
    },
    [shouldPlay, latestPreviewIdRef, project.id, reportFirstFrame]
  );

  useLayoutEffect(() => {
    if (!isContinuousShared) return;
    const v = getSharedVideo?.(project.id);
    if (!v) return;

    if (isPlayerOwningShared || sharedOwnersRef?.current[project.id] === 'player') {
      const canvas = sharedMirrorCanvasRef.current;
      if (canvas && !isTeaserReleased && isVisible && v.readyState >= 2) {
        paintVideoFrameToCanvas(v, canvas, 'cover');
        let rafId = 0;
        const tick = () => {
          if (!canvas.isConnected) return;
          paintVideoFrameToCanvas(v, canvas, 'cover');
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
      }
      return;
    }

    const host = sharedHostRef.current;
    if (!host) return;
    const wasPaused = v.paused;
    attachElementToHost(host, v);
    v.className = 'w-full h-full object-cover object-center pointer-events-none select-none';
    v.style.opacity = '';
    v.style.zIndex = '';
    v.muted = true;
    v.loop = true;
    if (sharedOwnersRef) {
      sharedOwnersRef.current[project.id] = 'preview-desktop';
    }
    registerVideoRef(project.id, v);
    if (v.readyState >= 2) {
      reportFirstFrame();
    }
    if (shouldPlay && isCurrent && latestPreviewIdRef.current === project.id) {
      if (wasPaused && v.paused) {
        v.play().catch(() => {});
      }
    } else if (!v.paused) {
      if (v.readyState >= 1 && v.currentTime > 0 && !Number.isNaN(v.currentTime)) {
        teaserPositionsRef.current[project.id] = v.currentTime;
      }
      v.pause();
    }
  }, [
    isContinuousShared,
    isPlayerOwningShared,
    isTeaserReleased,
    isVisible,
    isCurrent,
    shouldPlay,
    getSharedVideo,
    sharedOwnersRef,
    registerVideoRef,
    project.id,
    latestPreviewIdRef,
    teaserPositionsRef,
    reportFirstFrame,
  ]);

  useEffect(() => {
    if (!isContinuousShared) return;
    return () => {
      registerVideoRef(project.id, null);
      if (sharedOwnersRef?.current[project.id] === 'player') return;
      const v = getSharedVideo?.(project.id);
      if (v && sharedOwnersRef?.current[project.id] === 'preview-desktop') {
        if (v.readyState >= 1 && v.currentTime > 0 && !Number.isNaN(v.currentTime)) {
          teaserPositionsRef.current[project.id] = v.currentTime;
        }
        v.pause();
        sharedOwnersRef.current[project.id] = 'parked';
      }
    };
  }, [isContinuousShared, getSharedVideo, registerVideoRef, project.id, sharedOwnersRef, teaserPositionsRef]);

  useEffect(() => {
    if (isContinuousShared || isGifOrImage || !teaserUrl) return;
    const el = videoElRef.current;
    registerVideoRef(project.id, el);

    return () => {
      if (loadedTimerRef.current) {
        clearTimeout(loadedTimerRef.current);
        loadedTimerRef.current = null;
      }
      if (seekSafetyTimerRef.current) {
        clearTimeout(seekSafetyTimerRef.current);
        seekSafetyTimerRef.current = null;
      }
      registerVideoRef(project.id, null);
      if (el) {
        if (
          pendingSeekRef.current === null &&
          el.readyState >= 1 &&
          el.currentTime > 0 &&
          !Number.isNaN(el.currentTime)
        ) {
          teaserPositionsRef.current[project.id] = el.currentTime;
        }
        el.pause();
        // Only strip src on true DOM removal, never during React StrictMode mount-test cleanup
        queueMicrotask(() => {
          if (!el.isConnected) {
            el.removeAttribute('src');
            el.load();
          }
        });
      }
    };
  }, [isContinuousShared, isGifOrImage, teaserUrl, project.id, registerVideoRef, teaserPositionsRef]);

  useEffect(() => {
    if (isContinuousShared || isGifOrImage || !teaserUrl) return;
    const el = videoElRef.current;
    if (!el) return;

    if (shouldPlay && isCurrent && latestPreviewIdRef.current === project.id) {
      const savedTime = teaserPositionsRef.current[project.id] ?? 0;
      if (
        savedTime > 0.05 &&
        el.readyState >= 1 &&
        pendingSeekRef.current === null &&
        Math.abs(el.currentTime - savedTime) > 0.35
      ) {
        const target =
          Number.isFinite(el.duration) && el.duration > 0
            ? Math.min(savedTime, Math.max(0, el.duration - 0.05))
            : savedTime;
        pendingSeekRef.current = target;
        el.currentTime = target;
        return;
      }

      if (pendingSeekRef.current === null) {
        if (!(savedTime > 0.05 && el.readyState === 0)) {
          if (el.paused) {
            el.muted = true;
            el.defaultMuted = true;
            el.playsInline = true;
            el.loop = true;
            el.play().catch(() => {});
          }
          if (el.readyState >= 2) {
            reportFirstFrame();
          }
        }
      }
    } else {
      if (
        pendingSeekRef.current === null &&
        el.readyState >= 1 &&
        el.currentTime > 0 &&
        !Number.isNaN(el.currentTime)
      ) {
        teaserPositionsRef.current[project.id] = el.currentTime;
      }
      if (!el.paused) {
        el.pause();
      }
    }
  }, [
    isContinuousShared,
    isGifOrImage,
    teaserUrl,
    shouldPlay,
    isCurrent,
    project.id,
    latestPreviewIdRef,
    teaserPositionsRef,
    reportFirstFrame,
  ]);

  if (isContinuousShared) {
    const showMirror = Boolean(isPlayerOwningShared && !isTeaserReleased && isVisible);
    return (
      <div
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          overflow: 'hidden',
          opacity: isVisible ? 1 : 0,
          zIndex,
          pointerEvents: 'none',
        }}
      >
        <div
          ref={sharedHostRef}
          className="absolute inset-0 flex items-center justify-center overflow-hidden pointer-events-none"
          style={{ opacity: showMirror ? 0 : 1 }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center overflow-hidden pointer-events-none"
          style={{ opacity: showMirror ? 1 : 0 }}
        >
          <canvas
            ref={sharedMirrorCanvasRef}
            className="w-full h-full object-cover object-center pointer-events-none select-none"
          />
        </div>
      </div>
    );
  }

  if (!teaserUrl) {
    return null;
  }

  if (isGifOrImage) {
    return (
      <img
        src={teaserUrl}
        alt=""
        aria-hidden="true"
        onLoad={reportFirstFrame}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          opacity: isVisible ? 1 : 0,
          zIndex,
          pointerEvents: 'none',
        }}
      />
    );
  }

  return (
    <video
      ref={videoElRef}
      src={teaserUrl}
      muted
      loop
      playsInline
      preload="auto"
      onLoadedMetadata={(e) => {
        const el = e.currentTarget;
        const savedTime = teaserPositionsRef.current[project.id] ?? 0;
        if (savedTime > 0.05) {
          const target =
            Number.isFinite(el.duration) && el.duration > 0
              ? Math.min(savedTime, Math.max(0, el.duration - 0.05))
              : savedTime;
          if (target > 0.05 && Math.abs(el.currentTime - target) > 0.15) {
            pendingSeekRef.current = target;
            el.currentTime = target;
            if (seekSafetyTimerRef.current) clearTimeout(seekSafetyTimerRef.current);
            seekSafetyTimerRef.current = setTimeout(() => {
              if (pendingSeekRef.current !== null) {
                pendingSeekRef.current = null;
                if (latestPreviewIdRef.current === project.id && shouldPlay && el.paused) {
                  el.muted = true;
                  el.defaultMuted = true;
                  el.playsInline = true;
                  el.loop = true;
                  el.play().catch(() => {});
                }
                if (el.readyState >= 2) {
                  reportFirstFrame();
                }
              }
            }, 1500);
          }
        }
      }}
      onSeeked={(e) => {
        const el = e.currentTarget;
        if (seekSafetyTimerRef.current) {
          clearTimeout(seekSafetyTimerRef.current);
          seekSafetyTimerRef.current = null;
        }
        pendingSeekRef.current = null;
        if (latestPreviewIdRef.current !== project.id) {
          el.pause();
          return;
        }
        if (shouldPlay && el.paused) {
          el.muted = true;
          el.defaultMuted = true;
          el.playsInline = true;
          el.loop = true;
          el.play().catch(() => {});
        }
        if (el.readyState >= 2) {
          scheduleFrameReveal(el);
        }
      }}
      onLoadedData={(e) => {
        const el = e.currentTarget;
        if (latestPreviewIdRef.current !== project.id) {
          el.pause();
          return;
        }
        if (pendingSeekRef.current !== null) {
          return;
        }
        const savedTime = teaserPositionsRef.current[project.id] ?? 0;
        if (savedTime > 0.05) {
          const target =
            Number.isFinite(el.duration) && el.duration > 0
              ? Math.min(savedTime, Math.max(0, el.duration - 0.05))
              : savedTime;
          if (target > 0.05 && Math.abs(el.currentTime - target) > 0.25) {
            pendingSeekRef.current = target;
            el.currentTime = target;
            return;
          }
        }
        if (shouldPlay) {
          el.muted = true;
          el.defaultMuted = true;
          el.playsInline = true;
          el.loop = true;
          el.play().catch(() => {});
        }
        if (el.readyState >= 2) {
          scheduleFrameReveal(el);
        }
      }}
      onCanPlay={(e) => {
        const el = e.currentTarget;
        if (latestPreviewIdRef.current !== project.id) {
          el.pause();
          return;
        }
        if (pendingSeekRef.current !== null) {
          return;
        }
        if (shouldPlay && el.paused) {
          el.muted = true;
          el.defaultMuted = true;
          el.playsInline = true;
          el.loop = true;
          el.play().catch(() => {});
        }
        if (el.readyState >= 2) {
          scheduleFrameReveal(el);
        }
      }}
      onPlaying={(e) => {
        const el = e.currentTarget;
        if (pendingSeekRef.current !== null) {
          return;
        }
        if (latestPreviewIdRef.current !== project.id) {
          el.pause();
          return;
        }
        scheduleFrameReveal(el);
      }}
      onTimeUpdate={(e) => {
        const el = e.currentTarget;
        if (
          pendingSeekRef.current === null &&
          el.readyState >= 1 &&
          el.currentTime > 0 &&
          !Number.isNaN(el.currentTime)
        ) {
          teaserPositionsRef.current[project.id] = el.currentTime;
        }
      }}
      onPause={(e) => {
        const el = e.currentTarget;
        if (
          pendingSeekRef.current === null &&
          el.readyState >= 1 &&
          el.currentTime > 0 &&
          !Number.isNaN(el.currentTime)
        ) {
          teaserPositionsRef.current[project.id] = el.currentTime;
        }
      }}
      onError={() => {
        if (loadedTimerRef.current) {
          clearTimeout(loadedTimerRef.current);
          loadedTimerRef.current = null;
        }
        if (seekSafetyTimerRef.current) {
          clearTimeout(seekSafetyTimerRef.current);
          seekSafetyTimerRef.current = null;
        }
        pendingSeekRef.current = null;
        reportedRef.current = false;
        onVideoError?.(project.id);
      }}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        objectPosition: 'center',
        opacity: isVisible ? 1 : 0,
        zIndex,
        pointerEvents: 'none',
      }}
    />
  );
}

function formatTime(seconds: number): string {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function ArchiveTile({
  project,
  isOverlayOpen,
  isTabHidden,
  isDesktop,
  teaserPositionsRef,
  isContinuousShared = false,
  getSharedVideo,
  isPlayerOwningShared = false,
  isTeaserReleased = false,
  sharedVideoReady = false,
  sharedOwnersRef,
  onBeforeOpen,
}: {
  key?: React.Key;
  project: Project;
  isOverlayOpen: boolean;
  isTabHidden: boolean;
  isDesktop: boolean;
  teaserPositionsRef: React.MutableRefObject<Record<string, number>>;
  isContinuousShared?: boolean;
  getSharedVideo?: (projectId: string) => HTMLVideoElement | null;
  isPlayerOwningShared?: boolean;
  isTeaserReleased?: boolean;
  sharedVideoReady?: boolean;
  sharedOwnersRef?: React.MutableRefObject<Record<string, SharedVideoOwner>>;
  onBeforeOpen?: (project: Project) => void;
}) {
  const [isVideoReady, setIsVideoReady] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const containerRef = useRef<HTMLAnchorElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const sharedHostRef = useRef<HTMLDivElement>(null);
  const sharedMirrorCanvasRef = useRef<HTMLCanvasElement>(null);
  const pendingSeekRef = useRef<boolean>(false);

  useEffect(() => {
    if (isDesktop) return;

    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          setIsInView(entry.isIntersecting);
        });
      },
      {
        threshold: 0.15,
        rootMargin: '100px 0px 100px 0px',
      }
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [isDesktop]);

  useLayoutEffect(() => {
    if (!isContinuousShared || isDesktop) return;
    const v = getSharedVideo?.(project.id);
    if (!v) return;

    if (isPlayerOwningShared || sharedOwnersRef?.current[project.id] === 'player') {
      const canvas = sharedMirrorCanvasRef.current;
      if (canvas && !isTeaserReleased && isInView && v.readyState >= 2) {
        paintVideoFrameToCanvas(v, canvas, 'cover');
        let rafId = 0;
        const tick = () => {
          if (!canvas.isConnected) return;
          paintVideoFrameToCanvas(v, canvas, 'cover');
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
      }
      return;
    }

    const host = sharedHostRef.current;
    if (!host) return;
    if (isInView && !isOverlayOpen && !isTabHidden) {
      const wasPaused = v.paused;
      attachElementToHost(host, v);
      v.className = 'w-full h-full object-cover object-center pointer-events-none select-none';
      v.style.opacity = '';
      v.style.zIndex = '';
      v.muted = true;
      v.loop = true;
      if (sharedOwnersRef) {
        sharedOwnersRef.current[project.id] = 'preview-archive-tile';
      }
      if (v.readyState >= 2) {
        setIsVideoReady(true);
      }
      if (wasPaused && v.paused) {
        v.play().catch(() => {});
      }
    } else if (sharedOwnersRef?.current[project.id] === 'preview-archive-tile') {
      if (v.readyState >= 1 && v.currentTime > 0 && !Number.isNaN(v.currentTime)) {
        teaserPositionsRef.current[project.id] = v.currentTime;
      }
      v.pause();
    }
  }, [
    isContinuousShared,
    isDesktop,
    isInView,
    isOverlayOpen,
    isTabHidden,
    isPlayerOwningShared,
    isTeaserReleased,
    getSharedVideo,
    sharedOwnersRef,
    project.id,
    teaserPositionsRef,
  ]);

  useEffect(() => {
    if (!isContinuousShared) return;
    if (sharedVideoReady) {
      setIsVideoReady(true);
    }
  }, [isContinuousShared, sharedVideoReady]);

  useEffect(() => {
    if (isContinuousShared) return;
    const video = videoRef.current;
    if (!video) return;

    if (!isDesktop && isInView && !isOverlayOpen && !isTabHidden) {
      if (!video.src) {
        video.src = project.teaserUrl;
        video.load();
      }
      if (!pendingSeekRef.current) {
        video.muted = true;
        video.playsInline = true;
        video.loop = true;
        video.play().catch(() => {});
        if (video.readyState >= 2) {
          setIsVideoReady(true);
        }
      }
    } else {
      if (!pendingSeekRef.current && video.readyState >= 1 && video.currentTime > 0 && !Number.isNaN(video.currentTime)) {
        teaserPositionsRef.current[project.id] = video.currentTime;
      }
      video.pause();
    }
  }, [isContinuousShared, isInView, isOverlayOpen, isTabHidden, isDesktop, project.id, project.teaserUrl, teaserPositionsRef]);

  const posterUrl = getTeaserPoster(project);
  const showSharedMirror = Boolean(isContinuousShared && isPlayerOwningShared && !isTeaserReleased && isInView);
  const showSharedLayer = Boolean(isVideoReady || sharedVideoReady || showSharedMirror);
  const tileContent = (
    <>
      {posterUrl && (
        <img
          src={posterUrl}
          alt=""
          aria-hidden="true"
          className='absolute inset-0 w-full h-full object-cover select-none'
        />
      )}
      {!isDesktop && isContinuousShared && (
        <div
          className='absolute inset-0 w-full h-full overflow-hidden pointer-events-none'
          style={{ opacity: showSharedLayer ? 1 : 0 }}
        >
          <div
            ref={sharedHostRef}
            className='absolute inset-0 flex items-center justify-center overflow-hidden pointer-events-none'
            style={{ opacity: showSharedMirror ? 0 : 1 }}
          />
          <div
            aria-hidden="true"
            className='absolute inset-0 flex items-center justify-center overflow-hidden pointer-events-none'
            style={{ opacity: showSharedMirror ? 1 : 0 }}
          >
            <canvas
              ref={sharedMirrorCanvasRef}
              className='w-full h-full object-cover object-center pointer-events-none select-none'
            />
          </div>
        </div>
      )}
      {!isDesktop && !isContinuousShared && (
        <video
          ref={videoRef}
          muted
          loop
          playsInline
          preload="none"
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            const saved = teaserPositionsRef.current[project.id] ?? 0;
            if (saved > 0.05) {
              const target =
                Number.isFinite(el.duration) && el.duration > 0
                  ? Math.min(saved, Math.max(0, el.duration - 0.05))
                  : saved;
              if (target > 0.05 && Math.abs(el.currentTime - target) > 0.15) {
                pendingSeekRef.current = true;
                el.currentTime = target;
              }
            }
          }}
          onSeeked={(e) => {
            pendingSeekRef.current = false;
            const el = e.currentTarget as HTMLVideoElement & {
              requestVideoFrameCallback?: (cb: () => void) => number;
            };
            if (!isDesktop && isInView && !isOverlayOpen && !isTabHidden) {
              el.muted = true;
              el.playsInline = true;
              el.loop = true;
              el.play().catch(() => {});
            }
            if (typeof el.requestVideoFrameCallback === 'function') {
              el.requestVideoFrameCallback(() => {
                if (!pendingSeekRef.current && el.isConnected) setIsVideoReady(true);
              });
            } else {
              setIsVideoReady(true);
            }
          }}
          onCanPlay={(e) => {
            if (pendingSeekRef.current) return;
            const el = e.currentTarget as HTMLVideoElement & {
              requestVideoFrameCallback?: (cb: () => void) => number;
            };
            if (typeof el.requestVideoFrameCallback === 'function') {
              el.requestVideoFrameCallback(() => {
                if (!pendingSeekRef.current && el.isConnected) setIsVideoReady(true);
              });
            } else {
              setIsVideoReady(true);
            }
          }}
          onPlaying={(e) => {
            if (pendingSeekRef.current) return;
            const el = e.currentTarget as HTMLVideoElement & {
              requestVideoFrameCallback?: (cb: () => void) => number;
            };
            if (typeof el.requestVideoFrameCallback === 'function') {
              el.requestVideoFrameCallback(() => {
                if (!pendingSeekRef.current && el.isConnected) setIsVideoReady(true);
              });
            } else {
              setIsVideoReady(true);
            }
          }}
          onTimeUpdate={(e) => {
            const el = e.currentTarget;
            if (!pendingSeekRef.current && el.readyState >= 1 && el.currentTime > 0 && !Number.isNaN(el.currentTime)) {
              teaserPositionsRef.current[project.id] = el.currentTime;
            }
          }}
          onPause={(e) => {
            const el = e.currentTarget;
            if (!pendingSeekRef.current && el.readyState >= 1 && el.currentTime > 0 && !Number.isNaN(el.currentTime)) {
              teaserPositionsRef.current[project.id] = el.currentTime;
            }
          }}
          onError={() => {
            pendingSeekRef.current = false;
            setIsVideoReady(false);
          }}
          className='absolute inset-0 w-full h-full object-cover object-center pointer-events-none'
          style={{ opacity: isVideoReady ? 1 : 0 }}
        />
      )}
      <div className='absolute inset-0 bg-black/55 pointer-events-none' />
      <div className='absolute inset-0 flex flex-col items-start justify-end p-2 pointer-events-none'>
        <p className='text-[10.5px] leading-[12px] uppercase tracking-[0.05em] font-heading font-semibold opacity-75 mb-0.5'>
          {project.client}
          {project.previewOnly && (
            <>
              {' '}
              <span className='normal-case italic text-[0.85em] align-baseline'>(coming soon)</span>
            </>
          )}
        </p>
        <h3 className='text-[15.6px] leading-[22px] font-main text-ink'>{project.name}</h3>
      </div>
    </>
  );

  if (project.previewOnly) {
    return (
      <div
        ref={containerRef as React.RefObject<HTMLDivElement>}
        tabIndex={0}
        onClick={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
          }
        }}
        className='relative aspect-video cursor-default overflow-hidden block text-inherit focus:outline-none focus:ring-1 focus:ring-ink/40'
        aria-label={`${project.name} for ${project.client} (coming soon)`}
      >
        {tileContent}
      </div>
    );
  }

  return (
    <Link
      ref={containerRef}
      to={`/work/${project.id}`}
      state={{ from: '/archive' }}
      onClick={() => onBeforeOpen?.(project)}
      className='relative aspect-video cursor-pointer overflow-hidden block text-inherit no-underline focus:outline-none focus:ring-1 focus:ring-ink/40'
      aria-label={`View project: ${project.name} for ${project.client}`}
    >
      {tileContent}
    </Link>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<MainView />} />
      <Route path="/archive" element={<MainView />} />
      <Route path="/info" element={<MainView />} />
      <Route path="/work/:projectId" element={<MainView />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function MainView() {
  const navigate = useNavigate();
  const location = useLocation();
  const { projectId } = useParams();

  const initialSelectedProject =
    PROJECTS.find((p) => p.id === SELECTED_PROJECT_ORDER[0]) || PROJECTS[0];

  const [hoveredProject, setHoveredProject] = useState<Project | null>(null);
  const [activeTeaser, setActiveTeaser] = useState<Project>(initialSelectedProject);
  const [isCreditsOpen, setIsCreditsOpen] = useState(false);
  const [isStillsOpen, setIsStillsOpen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [progress, setProgress] = useState(0);
  const [isSeeking, setIsSeeking] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isControlsVisible, setIsControlsVisible] = useState(true);
  const [isHoveringControl, setIsHoveringControl] = useState(false);
  const [isControlsFocused, setIsControlsFocused] = useState(false);
  const [hoveredPrev, setHoveredPrev] = useState(false);
  const [focusedPrev, setFocusedPrev] = useState(false);
  const [hoveredNext, setHoveredNext] = useState(false);
  const [focusedNext, setFocusedNext] = useState(false);

  const [mobileIndex, setMobileIndex] = useState(0);
  const [hasSwipedOnce, setHasSwipedOnce] = useState(false);
  const [mobilePlayingMap, setMobilePlayingMap] = useState<Record<string, boolean>>({});
  const [isArchiveSharedReadyMap, setIsArchiveSharedReadyMap] = useState<Record<string, boolean>>({});
  const [hasVideoError, setHasVideoError] = useState(false);
  const [hasPlaybackBlocked, setHasPlaybackBlocked] = useState(false);
  const [hasPlayerFirstFrame, setHasPlayerFirstFrame] = useState(false);
  const [isBioExpanded, setIsBioExpanded] = useState(false);

  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [supportsHover, setSupportsHover] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
    return (
      window.matchMedia('(hover: hover)').matches ||
      window.matchMedia('(any-hover: hover)').matches
    );
  });
  const [isTabHidden, setIsTabHidden] = useState(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );

  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const aboutCloseBtnRef = useRef<HTMLButtonElement>(null);
  const playerCloseBtnRef = useRef<HTMLButtonElement>(null);
  const creditsCloseBtnRef = useRef<HTMLButtonElement>(null);
  const creditsTriggerRef = useRef<HTMLElement | null>(null);
  const playerScrollRef = useRef<HTMLDivElement>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const playerOverlayRef = useRef<HTMLDivElement>(null);
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const aboutOverlayRef = useRef<HTMLDivElement>(null);
  const creditsOverlayRef = useRef<HTMLDivElement>(null);
  const selectedLinkRef = useRef<HTMLAnchorElement>(null);
  const [selectedLeft, setSelectedLeft] = useState<number>(0);
  const [infoContentLeft, setInfoContentLeft] = useState<number>(0);

  const preCreditsVolume = useRef<number>(1);
  const savedVolumeRef = useRef<number>(1);
  const viewerMutedPrefRef = useRef<boolean | null>(null);
  const playbackSessionRef = useRef<number>(0);
  const wasPlayingRef = useRef<boolean>(false);
  const inactivityTimerRef = useRef<NodeJS.Timeout | null>(null);
  const touchStartY = useRef<number | null>(null);
  const touchEndY = useRef<number | null>(null);

  const cameFrom = (location.state as { from?: string } | null)?.from;
  const activeCategory: Category = useMemo(() => {
    if (location.pathname === '/archive') return 'Archive';
    if (projectId) {
      if (cameFrom === '/archive') return 'Archive';
      if (cameFrom === '/' || cameFrom === '/info') return 'Selected';
      const proj = PROJECTS.find(p => p.id === projectId);
      if (proj && !proj.tags.includes('Selected')) return 'Archive';
    }
    return 'Selected';
  }, [location.pathname, location.state, projectId]);

  const isAboutOpen = location.pathname === '/info';
  const matchedProject = useMemo(() => PROJECTS.find(p => p.id === projectId) || null, [projectId]);
  const selectedProject = useMemo(
    () => (matchedProject && !matchedProject.previewOnly ? matchedProject : null),
    [matchedProject]
  );
  const selectedProjectRef = useRef<Project | null>(selectedProject);
  selectedProjectRef.current = selectedProject;
  const [isTeaserReleasedForPlayer, setIsTeaserReleasedForPlayer] = useState<boolean>(() =>
    Boolean(selectedProject)
  );
  const isTeaserReleased = isTeaserReleasedForPlayer && Boolean(selectedProject);
  const isOverlayOpen = Boolean(selectedProject || isAboutOpen);

  useEffect(() => {
    if (!selectedProject) {
      setIsTeaserReleasedForPlayer(false);
    }
  }, [selectedProject]);

  const filteredProjects = useMemo(() => {
    const order = activeCategory === 'Selected' ? SELECTED_PROJECT_ORDER : ARCHIVE_PROJECT_ORDER;
    return order
      .map(id => PROJECTS.find(p => p.id === id))
      .filter((p): p is Project => Boolean(p));
  }, [activeCategory]);

  const playableProjects = useMemo(
    () => filteredProjects.filter(p => !p.previewOnly),
    [filteredProjects]
  );

  const currentIndex = useMemo(
    () => selectedProject ? playableProjects.findIndex(p => p.id === selectedProject.id) : -1,
    [selectedProject, playableProjects]
  );
  const totalInCollection = playableProjects.length;
  const hasMultipleProjects = totalInCollection > 1;

  const prevIndex = useMemo(() => {
    if (!hasMultipleProjects || currentIndex === -1) return -1;
    return (currentIndex - 1 + totalInCollection) % totalInCollection;
  }, [hasMultipleProjects, currentIndex, totalInCollection]);

  const nextIndex = useMemo(() => {
    if (!hasMultipleProjects || currentIndex === -1) return -1;
    return (currentIndex + 1) % totalInCollection;
  }, [hasMultipleProjects, currentIndex, totalInCollection]);

  const prevProject = prevIndex >= 0 ? playableProjects[prevIndex] : null;
  const nextProject = nextIndex >= 0 ? playableProjects[nextIndex] : null;
  const hasPrev = Boolean(prevProject);
  const hasNext = Boolean(nextProject);

  const shouldReduceMotion = useReducedMotion();

  // Track if project was opened from homepage (Selected collection or direct link to Selected project)
  const isProjectFromHome = Boolean(
    selectedProject &&
    (cameFrom === '/' || cameFrom === '/info' || (!cameFrom && selectedProject.tags.includes('Selected')))
  );

  const isArchiveOrigin = Boolean(
    activeCategory === 'Archive' ||
    cameFrom === '/archive' ||
    (selectedProject && !selectedProject.tags.includes('Selected'))
  );

  const isArchiveActive = Boolean(
    isArchiveOrigin ||
    location.pathname === '/archive' ||
    activeCategory === 'Archive'
  );

  // Title splits when opening main Info or a project from homepage; never on Archive or Archive projects
  const isTitleSplit = Boolean(!isArchiveOrigin && (isAboutOpen || isProjectFromHome));
  const isTitleInteractable = Boolean(!isOverlayOpen && !isArchiveActive);

  // Stable desktop & tablet project list mounted continuously across Selected and Archive
  const desktopProjects = useMemo(() => {
    return ARCHIVE_PROJECT_ORDER
      .map(id => PROJECTS.find(p => p.id === id))
      .filter((p): p is Project => Boolean(p));
  }, []);

  const isDesktopRef = useRef(isDesktop);
  isDesktopRef.current = isDesktop;
  const isTabHiddenRef = useRef(isTabHidden);
  isTabHiddenRef.current = isTabHidden;
  const isAboutOpenRef = useRef(isAboutOpen);
  isAboutOpenRef.current = isAboutOpen;
  const activeCategoryRef = useRef(activeCategory);
  activeCategoryRef.current = activeCategory;
  const filteredProjectsRef = useRef(filteredProjects);
  filteredProjectsRef.current = filteredProjects;
  const mobileIndexRef = useRef(mobileIndex);
  mobileIndexRef.current = mobileIndex;
  const isFullscreenRef = useRef(isFullscreen);
  isFullscreenRef.current = isFullscreen;
  const hasPlayerFirstFrameRef = useRef(hasPlayerFirstFrame);
  hasPlayerFirstFrameRef.current = hasPlayerFirstFrame;

  const sharedVideosRef = useRef<Record<string, HTMLVideoElement>>({});
  const sharedOwnersRef = useRef<Record<string, SharedVideoOwner>>({});
  const previewHandoffIdRef = useRef<string | null>(null);
  const prevSelectedProjectIdRef = useRef<string | null>(null);
  const playerSharedHostRef = useRef<HTMLDivElement | null>(null);
  const playerSharedExitCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mobileSharedHostRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const mobileSharedMirrorCanvasRefs = useRef<Record<string, HTMLCanvasElement | null>>({});
  const sharedPendingResetSeekRef = useRef<Record<string, boolean>>({});
  const sharedPreviewPendingSeekRef = useRef<Record<string, number | null>>({});
  const sharedPreviewSeekTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const sharedRevealTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const sharedParkingHostRef = useRef<HTMLDivElement | null>(null);
  const sharedAutoplayWantedRef = useRef<Record<string, boolean>>({});
  const sharedTapMutedFallbackRef = useRef<Record<string, boolean>>({});

  // Stop film audio and reset viewer mute choice when closing back to portfolio
  useEffect(() => {
    if (!selectedProject) {
      viewerMutedPrefRef.current = null;
      playbackSessionRef.current += 1;
      const isSharedVideo =
        videoRef.current !== null &&
        Object.values(sharedVideosRef.current).includes(videoRef.current);
      if (videoRef.current && !isSharedVideo) {
        videoRef.current.pause();
        videoRef.current.muted = true;
      }
      setIsPlaying(false);
    }
  }, [selectedProject]);

  // Viewport resize tracking
  useEffect(() => {
    const handleResize = () => {
      setIsDesktop(window.innerWidth >= 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Track the exact left coordinate of 'Selected' to align project column
  useEffect(() => {
    const updateSelectedLeft = () => {
      if (selectedLinkRef.current) {
        const rect = selectedLinkRef.current.getBoundingClientRect();
        if (rect.left > 0) {
          setSelectedLeft(rect.left);
        }
      }
    };
    updateSelectedLeft();
    window.addEventListener('resize', updateSelectedLeft);
    if (typeof document !== 'undefined' && 'fonts' in document) {
      document.fonts.ready.then(updateSelectedLeft);
    }
    return () => window.removeEventListener('resize', updateSelectedLeft);
  }, []);

  // Document tab visibility tracking
  useEffect(() => {
    const handleVisibility = () => {
      setIsTabHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  // Lock background body scroll when overlay is active
  useEffect(() => {
    if (isOverlayOpen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [isOverlayOpen]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    touchEndY.current = e.changedTouches[0].clientY;
    const diff = (touchStartY.current ?? 0) - (touchEndY.current ?? 0);
    const total = filteredProjects.length;
    if (diff > 35) {
      setMobileIndex(i => (i + 1) % total);
      setHasSwipedOnce(true);
    }
    if (diff < -35) {
      setMobileIndex(i => (i - 1 + total) % total);
      setHasSwipedOnce(true);
    }
    touchStartY.current = null;
    touchEndY.current = null;
  };

  const videoRef = useRef<HTMLVideoElement>(null);
  const latestPreviewIdRef = useRef<string>(initialSelectedProject.id);
  const teaserPositionsRef = useRef<Record<string, number>>({});
  const lastTouchTimeRef = useRef<number>(0);
  const hoverIntentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const poolVideoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const [loadedPosters, setLoadedPosters] = useState<Set<string>>(() => new Set());
  const [videoPool, setVideoPool] = useState<PreviewPoolEntry[]>(() =>
    selectedProject ? [] : [{ project: initialSelectedProject, hasFirstFrame: false }]
  );
  const videoPoolRef = useRef<PreviewPoolEntry[]>(videoPool);
  videoPoolRef.current = videoPool;
  const [activatedMobileIds, setActivatedMobileIds] = useState<Set<string>>(() =>
    projectId ? new Set() : new Set([initialSelectedProject.id])
  );
  const [lastFilledProject, setLastFilledProject] = useState<Project>(initialSelectedProject);

  const registerPoolVideoRef = useCallback((id: string, el: HTMLVideoElement | null) => {
    if (el) {
      poolVideoRefs.current[id] = el;
    } else {
      delete poolVideoRefs.current[id];
    }
  }, []);

  const markPosterLoaded = useCallback((url: string) => {
    if (!url) return;
    setLoadedPosters((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  }, []);

  const handleFirstFrame = useCallback((projectId: string) => {
    setVideoPool((prev) => {
      let changed = false;
      const next = prev.map((entry) => {
        if (entry.project.id === projectId && !entry.hasFirstFrame) {
          changed = true;
          return { ...entry, hasFirstFrame: true };
        }
        return entry;
      });
      return changed ? next : prev;
    });
  }, []);

  const handleVideoError = useCallback((projectId: string) => {
    setVideoPool((prev) => {
      let changed = false;
      const next = prev.map((entry) => {
        if (entry.project.id === projectId && entry.hasFirstFrame) {
          changed = true;
          return { ...entry, hasFirstFrame: false };
        }
        return entry;
      });
      return changed ? next : prev;
    });
  }, []);

  // Track pointer hover capability dynamically (supports desktop mice/trackpads and tablets with hover input)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mqlHover = window.matchMedia('(hover: hover)');
    const mqlAnyHover = window.matchMedia('(any-hover: hover)');
    const updateHoverSupport = () => {
      setSupportsHover(mqlHover.matches || mqlAnyHover.matches);
    };
    updateHoverSupport();
    mqlHover.addEventListener?.('change', updateHoverSupport);
    mqlAnyHover.addEventListener?.('change', updateHoverSupport);
    return () => {
      mqlHover.removeEventListener?.('change', updateHoverSupport);
      mqlAnyHover.removeEventListener?.('change', updateHoverSupport);
    };
  }, []);

  // Preload project posters on desktop/tablet only when background teasers are active
  useEffect(() => {
    if (!isDesktop || isTeaserReleased || typeof Image === 'undefined') return;
    let cancelled = false;

    const orderedIds = Array.from(new Set([...SELECTED_PROJECT_ORDER, ...ARCHIVE_PROJECT_ORDER]));
    const orderedProjects = orderedIds
      .map((id) => PROJECTS.find((p) => p.id === id))
      .filter((p): p is Project => Boolean(p));

    orderedProjects.forEach((project) => {
      const url = getTeaserPoster(project);
      if (!url) return;
      const img = new Image();
      img.src = url;
      const handleReady = () => {
        if (!cancelled) markPosterLoaded(url);
      };
      if (img.complete && img.naturalWidth > 0) {
        if (typeof img.decode === 'function') {
          img.decode().then(handleReady).catch(handleReady);
        } else {
          handleReady();
        }
      } else {
        img.onload = () => {
          if (typeof img.decode === 'function') {
            img.decode().then(handleReady).catch(handleReady);
          } else {
            handleReady();
          }
        };
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isDesktop, isTeaserReleased, markPosterLoaded]);

  useEffect(() => {
    return () => {
      if (hoverIntentTimerRef.current) {
        clearTimeout(hoverIntentTimerRef.current);
        hoverIntentTimerRef.current = null;
      }
    };
  }, []);

  // Immediately update poster/title on hover, while gating uncached video downloads on brief settle intent
  const activatePreview = useCallback(
    (project: Project) => {
      latestPreviewIdRef.current = project.id;
      setActiveTeaser((prev) => (prev.id === project.id ? prev : project));

      if (hoverIntentTimerRef.current) {
        clearTimeout(hoverIntentTimerRef.current);
        hoverIntentTimerRef.current = null;
      }

      (Object.entries(poolVideoRefs.current) as Array<[string, HTMLVideoElement | null]>).forEach(([id, el]) => {
        if (!el) return;
        if (id === project.id) {
          if (!selectedProject && !isTabHidden && el.paused) {
            el.play().catch(() => {});
          }
        } else {
          if (el.readyState >= 1 && el.currentTime > 0 && !Number.isNaN(el.currentTime)) {
            teaserPositionsRef.current[id] = el.currentTime;
          }
          if (!el.paused) {
            el.pause();
          }
        }
      });

      const isAlreadyPooled = videoPoolRef.current.some((item) => item.project.id === project.id);
      if (isAlreadyPooled || isImageTeaser(project.teaserUrl || '')) {
        setVideoPool((prev) => {
          const existing = prev.find((item) => item.project.id === project.id);
          const retained = prev.filter(
            (item) => item.project.id !== project.id && item.hasFirstFrame
          );
          const nextEntry: PreviewPoolEntry = existing
            ? existing
            : { project, hasFirstFrame: false };
          const next = [...retained, nextEntry];
          if (next.length > MAX_CACHED_VIDEOS) {
            return next.slice(next.length - MAX_CACHED_VIDEOS);
          }
          return next;
        });
        return;
      }

      hoverIntentTimerRef.current = setTimeout(() => {
        hoverIntentTimerRef.current = null;
        if (latestPreviewIdRef.current !== project.id || selectedProject) return;
        setVideoPool((prev) => {
          const existing = prev.find((item) => item.project.id === project.id);
          const retained = prev.filter(
            (item) => item.project.id !== project.id && item.hasFirstFrame
          );
          const nextEntry: PreviewPoolEntry = existing
            ? existing
            : { project, hasFirstFrame: false };
          const next = [...retained, nextEntry];
          if (next.length > MAX_CACHED_VIDEOS) {
            return next.slice(next.length - MAX_CACHED_VIDEOS);
          }
          return next;
        });
      }, 160);
    },
    [selectedProject, isTabHidden]
  );

  const activeTeaserRef = useRef<Project>(activeTeaser);
  activeTeaserRef.current = activeTeaser;

  // Clear decoded-frame flags once background teaser videos unmount behind a covered full-film player
  useEffect(() => {
    if (!isTeaserReleased) return;
    setMobilePlayingMap((prev) => (Object.keys(prev).length > 0 ? {} : prev));
    setVideoPool((prev) =>
      prev.some((entry) => entry.hasFirstFrame)
        ? prev.map((entry) =>
            entry.hasFirstFrame ? { ...entry, hasFirstFrame: false } : entry
          )
        : prev
    );
  }, [isTeaserReleased]);

  // Keep video pool synchronized when returning to homepage/About without a covered player open
  useEffect(() => {
    if (!isDesktop || isTeaserReleased) {
      if (hoverIntentTimerRef.current) {
        clearTimeout(hoverIntentTimerRef.current);
        hoverIntentTimerRef.current = null;
      }
      return;
    }
    const target = activeTeaserRef.current;
    latestPreviewIdRef.current = target.id;
    const sharedV = isContinuousSameSourceProject(target)
      ? sharedVideosRef.current[target.id]
      : null;
    const sharedAlreadyReady = Boolean(sharedV && sharedV.readyState >= 2);
    setVideoPool((prev) => {
      if (prev.some((item) => item.project.id === target.id)) return prev;
      const retained = prev.filter((item) => item.hasFirstFrame);
      const next = [...retained, { project: target, hasFirstFrame: sharedAlreadyReady }];
      if (next.length > MAX_CACHED_VIDEOS) {
        return next.slice(next.length - MAX_CACHED_VIDEOS);
      }
      return next;
    });
  }, [isDesktop, isTeaserReleased]);

  // Clear hoveredProject if switching back to Selected while hovering an Archive-only row
  useEffect(() => {
    if (activeCategory === 'Selected' && hoveredProject && !hoveredProject.tags.includes('Selected')) {
      setHoveredProject(null);
    }
  }, [activeCategory, hoveredProject]);

  const activePosterUrl = getTeaserPoster(activeTeaser);
  const isActivePosterReady = Boolean(activePosterUrl && loadedPosters.has(activePosterUrl));
  const activePoolEntry = videoPool.find((item) => item.project.id === activeTeaser.id);
  const isActiveVideoReady = Boolean(activePoolEntry?.hasFirstFrame);
  const isActivePreviewReady = isActivePosterReady || isActiveVideoReady;

  useEffect(() => {
    if (isActivePreviewReady) {
      setLastFilledProject((prev) => (prev.id === activeTeaser.id ? prev : activeTeaser));
    }
  }, [isActivePreviewReady, activeTeaser]);

  // Activate only the currently viewed mobile card when browsing mobile homepage/About
  useEffect(() => {
    if (isDesktop || selectedProject) return;
    if (activeCategory !== 'Selected' && !isAboutOpen) return;
    const activeMobileProject = filteredProjects[mobileIndex];
    if (!activeMobileProject) return;
    setActivatedMobileIds((prev) => {
      if (prev.has(activeMobileProject.id)) return prev;
      const next = new Set(prev);
      next.add(activeMobileProject.id);
      return next;
    });
  }, [isDesktop, selectedProject, activeCategory, isAboutOpen, filteredProjects, mobileIndex]);


  // Mobile video playback for active swipe index; keep playing behind opening wipe and About
  useEffect(() => {
    if (isDesktop) return;

    filteredProjects.forEach((project, i) => {
      if (isContinuousSameSourceProject(project)) return;
      const videoEl = document.getElementById(`mobile-video-${project.id}`) as HTMLVideoElement | null;
      if (videoEl) {
        const isCurrentActive = i === mobileIndex;
        const shouldPlay = isCurrentActive && !isTeaserReleased && !isTabHidden && (activeCategory === 'Selected' || isAboutOpen);
        if (shouldPlay) {
          const saved = teaserPositionsRef.current[project.id] ?? 0;
          if (saved > 0.05 && videoEl.readyState >= 1 && Math.abs(videoEl.currentTime - saved) > 0.35) {
            const target =
              Number.isFinite(videoEl.duration) && videoEl.duration > 0
                ? Math.min(saved, Math.max(0, videoEl.duration - 0.05))
                : saved;
            videoEl.dataset.pendingSeek = '1';
            videoEl.currentTime = target;
          } else if (videoEl.dataset.pendingSeek !== '1') {
            videoEl.muted = true;
            videoEl.playsInline = true;
            videoEl.loop = true;
            videoEl.play().catch(() => {});
          }
        } else {
          if (
            videoEl.dataset.pendingSeek !== '1' &&
            videoEl.readyState >= 1 &&
            videoEl.currentTime > 0 &&
            !Number.isNaN(videoEl.currentTime)
          ) {
            teaserPositionsRef.current[project.id] = videoEl.currentTime;
          }
          videoEl.pause();
          setMobilePlayingMap((prev) => (prev[project.id] ? { ...prev, [project.id]: false } : prev));
        }
      }
    });
  }, [mobileIndex, filteredProjects, isDesktop, isTeaserReleased, isTabHidden, activeCategory, isAboutOpen, activatedMobileIds]);

  // On mobile, keep activeTeaser in sync with the last active swipe preview
  useEffect(() => {
    if (!isDesktop && filteredProjects[mobileIndex]) {
      setActiveTeaser(filteredProjects[mobileIndex]);
    }
  }, [mobileIndex, filteredProjects, isDesktop]);

  useEffect(() => {
    setMobileIndex(0);
    setHasSwipedOnce(false);
  }, [activeCategory]);

  const sharedHandlersRef = useRef<{
    onPlay: (projectId: string) => void;
    onPlaying: (projectId: string) => void;
    onWaiting: (projectId: string) => void;
    onLoadStart: (projectId: string) => void;
    onSeeking: (projectId: string) => void;
    onSeeked: (projectId: string) => void;
    onPause: (projectId: string) => void;
    onEnded: (projectId: string) => void;
    onTimeUpdate: (projectId: string) => void;
    onLoadedMetadata: (projectId: string) => void;
    onLoadedData: (projectId: string) => void;
    onCanPlay: (projectId: string) => void;
    onError: (projectId: string) => void;
    onFsEnter: (projectId: string) => void;
    onFsExit: (projectId: string) => void;
  } | null>(null);

  const getSharedVideo = useCallback((projectId: string): HTMLVideoElement | null => {
    if (typeof document === 'undefined') return null;
    if (sharedVideosRef.current[projectId]) return sharedVideosRef.current[projectId];

    const proj = PROJECTS.find((p) => p.id === projectId);
    if (!proj || !isContinuousSameSourceProject(proj)) return null;

    const v = document.createElement('video');
    v.muted = true;
    v.defaultMuted = true;
    v.loop = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.setAttribute('muted', '');
    v.setAttribute('loop', '');
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.src = proj.videoUrl;

    v.addEventListener('play', () => sharedHandlersRef.current?.onPlay(projectId));
    v.addEventListener('playing', () => sharedHandlersRef.current?.onPlaying(projectId));
    v.addEventListener('waiting', () => sharedHandlersRef.current?.onWaiting(projectId));
    v.addEventListener('loadstart', () => sharedHandlersRef.current?.onLoadStart(projectId));
    v.addEventListener('seeking', () => sharedHandlersRef.current?.onSeeking(projectId));
    v.addEventListener('seeked', () => sharedHandlersRef.current?.onSeeked(projectId));
    v.addEventListener('pause', () => sharedHandlersRef.current?.onPause(projectId));
    v.addEventListener('ended', () => sharedHandlersRef.current?.onEnded(projectId));
    v.addEventListener('timeupdate', () => sharedHandlersRef.current?.onTimeUpdate(projectId));
    v.addEventListener('loadedmetadata', () => sharedHandlersRef.current?.onLoadedMetadata(projectId));
    v.addEventListener('loadeddata', () => sharedHandlersRef.current?.onLoadedData(projectId));
    v.addEventListener('canplay', () => sharedHandlersRef.current?.onCanPlay(projectId));
    v.addEventListener('error', () => sharedHandlersRef.current?.onError(projectId));
    v.addEventListener('webkitbeginfullscreen', () => sharedHandlersRef.current?.onFsEnter(projectId));
    v.addEventListener('webkitendfullscreen', () => sharedHandlersRef.current?.onFsExit(projectId));

    sharedVideosRef.current[projectId] = v;
    sharedOwnersRef.current[projectId] = 'parked';
    return v;
  }, []);

  // Start or unlock continuous project playback synchronously inside click/tap so iOS Safari allows playback immediately
  const primeSharedPlaybackOnTap = useCallback(
    (projectId: string, fromPreview: boolean) => {
      previewHandoffIdRef.current = fromPreview ? projectId : null;
      sharedAutoplayWantedRef.current[projectId] = true;
      sharedTapMutedFallbackRef.current[projectId] = false;

      const v = getSharedVideo(projectId);
      if (!v) return;

      if (!v.isConnected && sharedParkingHostRef.current) {
        attachElementToHost(sharedParkingHostRef.current, v);
        sharedOwnersRef.current[projectId] = 'parked';
      }

      const preferMuted = viewerMutedPrefRef.current === true;
      v.playsInline = true;
      v.loop = true;
      v.setAttribute('playsinline', '');
      v.setAttribute('webkit-playsinline', '');
      v.volume = savedVolumeRef.current > 0 ? savedVolumeRef.current : 1;
      v.muted = preferMuted;

      if (!fromPreview) {
        if (v.readyState >= 1 && Math.abs(v.currentTime) > 0.1) {
          sharedPendingResetSeekRef.current[projectId] = true;
          try {
            v.currentTime = 0;
          } catch {
            sharedPendingResetSeekRef.current[projectId] = false;
          }
        } else {
          sharedPendingResetSeekRef.current[projectId] = false;
        }
      }

      const p = v.play();
      if (p !== undefined) {
        p.catch((err) => {
          if (err && err.name === 'AbortError') return;
          if (!v.muted) {
            v.muted = true;
            sharedTapMutedFallbackRef.current[projectId] = true;
            setIsMuted(true);
            const retry = v.play();
            if (retry !== undefined) {
              retry.catch(() => {
                if (selectedProjectRef.current?.id === projectId) {
                  setHasPlaybackBlocked(true);
                }
              });
            }
          } else if (selectedProjectRef.current?.id === projectId) {
            setHasPlaybackBlocked(true);
          }
        });
      }
    },
    [getSharedVideo]
  );

  useEffect(() => {
    return () => {
      (Object.values(sharedPreviewSeekTimersRef.current) as Array<ReturnType<typeof setTimeout>>).forEach(
        (timer) => clearTimeout(timer)
      );
      sharedPreviewSeekTimersRef.current = {};
      (Object.values(sharedRevealTimersRef.current) as Array<ReturnType<typeof setTimeout>>).forEach(
        (timer) => clearTimeout(timer)
      );
      sharedRevealTimersRef.current = {};
      (Object.values(sharedVideosRef.current) as HTMLVideoElement[]).forEach((v) => {
        v.pause();
        v.removeAttribute('src');
        v.load();
      });
      sharedVideosRef.current = {};
      sharedOwnersRef.current = {};
    };
  }, []);

  // Mobile shared video attachment & mirror during opening wipe for all continuous same-source projects
  useLayoutEffect(() => {
    if (isDesktop) return;
    const activeMobileProj = filteredProjects[mobileIndex] ?? null;
    const cleanups: Array<() => void> = [];

    filteredProjects.forEach((project, idx) => {
      if (!isContinuousSameSourceProject(project)) return;
      const pid = project.id;
      const isCardActive = idx === mobileIndex;

      if (selectedProject?.id === pid || sharedOwnersRef.current[pid] === 'player') {
        const v = sharedVideosRef.current[pid];
        const canvas = mobileSharedMirrorCanvasRefs.current[pid];
        if (v && canvas && !isTeaserReleased && isCardActive && v.readyState >= 2) {
          paintVideoFrameToCanvas(v, canvas, 'cover');
          let rafId = 0;
          const tick = () => {
            if (!canvas.isConnected) return;
            paintVideoFrameToCanvas(v, canvas, 'cover');
            rafId = requestAnimationFrame(tick);
          };
          rafId = requestAnimationFrame(tick);
          cleanups.push(() => cancelAnimationFrame(rafId));
        }
        return;
      }

      if (activeCategory !== 'Selected' && !isAboutOpen) return;
      if (!activatedMobileIds.has(pid)) return;

      const host = mobileSharedHostRefs.current[pid];
      const v = getSharedVideo(pid);
      if (!host || !v) return;

      const shouldPlay =
        isCardActive &&
        !isTeaserReleased &&
        !isTabHidden &&
        (activeCategory === 'Selected' || isAboutOpen);

      if (shouldPlay) {
        attachElementToHost(host, v);
        v.className = 'w-full h-full object-cover object-center pointer-events-none select-none';
        v.style.opacity = '';
        v.style.zIndex = '';
        v.muted = true;
        v.loop = true;
        v.playsInline = true;
        sharedOwnersRef.current[pid] = 'preview-mobile';
        if (v.readyState >= 2) {
          setMobilePlayingMap((prev) => (prev[pid] ? prev : { ...prev, [pid]: true }));
        }
        if (v.paused) {
          v.play().catch(() => {});
        }
      } else if (
        sharedOwnersRef.current[pid] === 'preview-mobile' &&
        (!activeMobileProj || activeMobileProj.id !== pid || !shouldPlay)
      ) {
        if (
          sharedPreviewPendingSeekRef.current[pid] == null &&
          v.readyState >= 1 &&
          v.currentTime > 0 &&
          !Number.isNaN(v.currentTime)
        ) {
          teaserPositionsRef.current[pid] = v.currentTime;
        }
        v.pause();
        setMobilePlayingMap((prev) => (prev[pid] ? { ...prev, [pid]: false } : prev));
      }
    });

    if (cleanups.length > 0) {
      return () => {
        cleanups.forEach((fn) => fn());
      };
    }
  }, [
    isDesktop,
    mobileIndex,
    filteredProjects,
    selectedProject?.id,
    isTeaserReleased,
    isTabHidden,
    activeCategory,
    isAboutOpen,
    activatedMobileIds,
    getSharedVideo,
  ]);

  // Continuous playback handoff for continuous same-source projects (Unbound & Nurses See It All) on open & close
  useLayoutEffect(() => {
    const currentId = selectedProject?.id ?? null;
    const prevId = prevSelectedProjectIdRef.current;

    if (!selectedProject || !isContinuousSameSourceProject(selectedProject)) {
      prevSelectedProjectIdRef.current = currentId;
      return;
    }

    const host = playerSharedHostRef.current;
    const v = getSharedVideo(currentId);
    if (!host || !v) {
      prevSelectedProjectIdRef.current = currentId;
      return;
    }

    const ownerBeforeOpen = sharedOwnersRef.current[currentId] ?? 'parked';
    const isComingFromActivePreview =
      prevId === null &&
      isDesktopRef.current &&
      v.isConnected &&
      ownerBeforeOpen === 'preview-desktop' &&
      (previewHandoffIdRef.current === currentId || activeTeaserRef.current.id === currentId);
    previewHandoffIdRef.current = null;
    prevSelectedProjectIdRef.current = currentId;

    const savedTimeBeforeMove = Number.isFinite(v.currentTime) ? v.currentTime : 0;
    const wasAlreadyReady = isComingFromActivePreview && v.readyState >= 2;
    const wasPlaying = !v.paused;

    sharedPreviewPendingSeekRef.current[currentId] = null;
    if (sharedPreviewSeekTimersRef.current[currentId]) {
      clearTimeout(sharedPreviewSeekTimersRef.current[currentId]);
      delete sharedPreviewSeekTimersRef.current[currentId];
    }

    attachElementToHost(host, v);
    if (
      isComingFromActivePreview &&
      savedTimeBeforeMove > 0.05 &&
      v.readyState >= 1 &&
      Math.abs(v.currentTime - savedTimeBeforeMove) > 0.25
    ) {
      try {
        v.currentTime = savedTimeBeforeMove;
      } catch {
        // Ignore seek errors on unbuffered ranges
      }
    }

    v.className = `w-full h-full ${isFullscreenRef.current ? 'object-contain' : 'object-cover'} object-center pointer-events-none select-none bg-black`;
    v.style.opacity = '';
    v.style.zIndex = '';
    v.loop = true;
    v.playsInline = true;
    sharedOwnersRef.current[currentId] = 'player';
    videoRef.current = v;
    sharedAutoplayWantedRef.current[currentId] = true;

    if (playerSharedExitCanvasRef.current) {
      playerSharedExitCanvasRef.current.style.opacity = '0';
    }

    setHasVideoError(false);
    setHasPlaybackBlocked(false);
    setIsCreditsOpen(false);
    setIsStillsOpen(false);
    preCreditsVolume.current = 1;
    setIsControlsVisible(true);

    const sessionId = ++playbackSessionRef.current;
    let cancelled = false;
    const isStale = () =>
      cancelled ||
      playbackSessionRef.current !== sessionId ||
      selectedProjectRef.current?.id !== currentId;

    const preferMuted = viewerMutedPrefRef.current === true || Boolean(sharedTapMutedFallbackRef.current[currentId]);
    sharedTapMutedFallbackRef.current[currentId] = false;
    v.volume = savedVolumeRef.current > 0 ? savedVolumeRef.current : 1;
    v.muted = preferMuted;
    setIsMuted(preferMuted);

    let rvfcFallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const markFrameReady = () => {
      if (!isStale()) setHasPlayerFirstFrame(true);
    };
    const vWithRvfc = v as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
    };

    if (isComingFromActivePreview) {
      sharedPendingResetSeekRef.current[currentId] = false;
      const dur = Number.isFinite(v.duration) ? v.duration : 0;
      const cur = Number.isFinite(v.currentTime) ? v.currentTime : 0;
      setDuration(dur);
      setCurrentTime(cur);
      setProgress(dur > 0 ? cur / dur : 0);
      setHasPlayerFirstFrame(wasAlreadyReady);
      setIsBuffering(!wasAlreadyReady);
      setIsPlaying(wasPlaying);
    } else {
      const needsResetSeek = v.readyState >= 1 && Math.abs(v.currentTime) > 0.1;
      if (needsResetSeek) {
        v.pause();
        sharedPendingResetSeekRef.current[currentId] = true;
        try {
          v.currentTime = 0;
        } catch {
          sharedPendingResetSeekRef.current[currentId] = false;
        }
      } else {
        sharedPendingResetSeekRef.current[currentId] = false;
      }
      setDuration(Number.isFinite(v.duration) ? v.duration : 0);
      setCurrentTime(0);
      setProgress(0);
      setHasPlayerFirstFrame(false);
      setIsBuffering(true);
      setIsPlaying(!v.paused);
    }

    if (!isComingFromActivePreview || !wasAlreadyReady) {
      if (typeof vWithRvfc.requestVideoFrameCallback === 'function') {
        vWithRvfc.requestVideoFrameCallback(() => {
          if (rvfcFallbackTimer) {
            clearTimeout(rvfcFallbackTimer);
            rvfcFallbackTimer = null;
          }
          if (!sharedPendingResetSeekRef.current[currentId]) {
            markFrameReady();
          }
        });
      }
    }

    const playPromise = v.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          if (isStale()) {
            v.pause();
            return;
          }
          setIsPlaying(true);
          setHasPlaybackBlocked(false);
          if (v.readyState >= 2 && !sharedPendingResetSeekRef.current[currentId]) {
            setIsBuffering(false);
            if (isComingFromActivePreview && wasAlreadyReady) {
              markFrameReady();
            } else if (typeof vWithRvfc.requestVideoFrameCallback !== 'function') {
              markFrameReady();
            } else {
              rvfcFallbackTimer = setTimeout(markFrameReady, 300);
            }
          }
        })
        .catch((err) => {
          if (isStale()) return;
          if (err && err.name === 'AbortError') return;
          if (preferMuted) {
            setIsPlaying(false);
            setIsBuffering(false);
            setHasPlaybackBlocked(true);
            return;
          }
          v.muted = true;
          setIsMuted(true);
          const retryPromise = v.play();
          if (retryPromise !== undefined) {
            retryPromise
              .then(() => {
                if (isStale()) {
                  v.pause();
                  return;
                }
                setIsPlaying(true);
                setHasPlaybackBlocked(false);
                if (v.readyState >= 2 && !sharedPendingResetSeekRef.current[currentId]) {
                  setIsBuffering(false);
                  if (isComingFromActivePreview && wasAlreadyReady) {
                    markFrameReady();
                  } else if (typeof vWithRvfc.requestVideoFrameCallback !== 'function') {
                    markFrameReady();
                  } else {
                    rvfcFallbackTimer = setTimeout(markFrameReady, 300);
                  }
                }
              })
              .catch(() => {
                if (isStale()) return;
                setIsPlaying(false);
                setIsBuffering(false);
                setHasPlaybackBlocked(true);
              });
          }
        });
    }

    return () => {
      cancelled = true;
      sharedAutoplayWantedRef.current[currentId] = false;
      sharedTapMutedFallbackRef.current[currentId] = false;
      if (rvfcFallbackTimer) {
        clearTimeout(rvfcFallbackTimer);
        rvfcFallbackTimer = null;
      }
      sharedPendingResetSeekRef.current[currentId] = false;
      if (!selectedProjectRef.current) {
        playbackSessionRef.current += 1;
      }

      if (v.readyState >= 1 && v.currentTime > 0 && !Number.isNaN(v.currentTime)) {
        teaserPositionsRef.current[currentId] = v.currentTime;
      }
      v.muted = true;
      if (videoRef.current === v) {
        videoRef.current = null;
      }

      const nextProjectId = selectedProjectRef.current?.id ?? null;
      const isExitingToPortfolio = nextProjectId === null;

      const exitCanvas = playerSharedExitCanvasRef.current;
      if (isExitingToPortfolio && exitCanvas && v.readyState >= 2 && v.videoWidth > 0) {
        const fit = isFullscreenRef.current ? 'contain' : 'cover';
        if (paintVideoFrameToCanvas(v, exitCanvas, fit)) {
          exitCanvas.style.opacity = '1';
          const startTs = performance.now();
          const tickExit = () => {
            if (!exitCanvas.isConnected || performance.now() - startTs > 750) return;
            paintVideoFrameToCanvas(v, exitCanvas, fit);
            if (!v.paused) {
              requestAnimationFrame(tickExit);
            }
          };
          requestAnimationFrame(tickExit);
        }
      }

      const destWantsDesktopPreview =
        isDesktopRef.current &&
        activeTeaserRef.current.id === currentId;
      const destWantsMobileCarousel =
        !isDesktopRef.current &&
        activeCategoryRef.current === 'Selected' &&
        filteredProjectsRef.current[mobileIndexRef.current]?.id === currentId;
      const destWantsMobileArchive =
        !isDesktopRef.current && activeCategoryRef.current === 'Archive';

      if (
        !isExitingToPortfolio ||
        (!destWantsDesktopPreview && !destWantsMobileCarousel && !destWantsMobileArchive)
      ) {
        v.pause();
        if (sharedParkingHostRef.current && nextProjectId !== currentId) {
          attachElementToHost(sharedParkingHostRef.current, v);
        }
        sharedOwnersRef.current[currentId] = 'parked';
      } else {
        sharedOwnersRef.current[currentId] = destWantsDesktopPreview
          ? 'preview-desktop'
          : destWantsMobileArchive
          ? 'preview-archive-tile'
          : 'preview-mobile';
      }
    };
  }, [selectedProject?.id, getSharedVideo]);

  useEffect(() => {
    const activeId = selectedProject?.id;
    if (activeId && isContinuousSameSourceProject(selectedProject)) {
      const sharedV = sharedVideosRef.current[activeId];
      if (sharedV) {
        sharedV.className = `w-full h-full ${
          isFullscreen ? 'object-contain' : 'object-cover'
        } object-center pointer-events-none select-none bg-black`;
      }
    }
  }, [selectedProject, isFullscreen]);

  // Fullscreen change tracking across desktop and mobile (including iOS video events)
  useEffect(() => {
    const handleFullscreenChange = () => {
      const isDocFs = Boolean(
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement
      );
      const isVideoFs = Boolean(videoRef.current && (videoRef.current as any).webkitDisplayingFullscreen);
      setIsFullscreen(isDocFs || isVideoFs);
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('MSFullscreenChange', handleFullscreenChange);

    const videoEl = videoRef.current;
    const onVideoFsEnter = () => setIsFullscreen(true);
    const onVideoFsExit = () => setIsFullscreen(false);
    if (videoEl) {
      videoEl.addEventListener('webkitbeginfullscreen', onVideoFsEnter);
      videoEl.addEventListener('webkitendfullscreen', onVideoFsExit);
    }

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
      document.removeEventListener('MSFullscreenChange', handleFullscreenChange);
      if (videoEl) {
        videoEl.removeEventListener('webkitbeginfullscreen', onVideoFsEnter);
        videoEl.removeEventListener('webkitendfullscreen', onVideoFsExit);
      }
    };
  }, [selectedProject?.id]);

  // When switching standard project in full-film player: respect viewer mute preference or autoplay with muted fallback, guarding against stale promises
  useEffect(() => {
    if (isContinuousSameSourceProject(selectedProject)) {
      return;
    }

    setHasVideoError(false);
    setHasPlaybackBlocked(false);
    setHasPlayerFirstFrame(false);
    setIsCreditsOpen(false);
    setIsStillsOpen(false);
    preCreditsVolume.current = 1;
    setProgress(0);
    setCurrentTime(0);
    setDuration(0);
    setIsControlsVisible(true);
    setIsBuffering(true);

    const video = videoRef.current;
    if (!selectedProject || !video) return;

    const sessionId = ++playbackSessionRef.current;
    const activeProjectId = selectedProject.id;
    let cancelled = false;
    const isStale = () =>
      cancelled ||
      playbackSessionRef.current !== sessionId ||
      selectedProjectRef.current?.id !== activeProjectId;

    const preferMuted = viewerMutedPrefRef.current === true;
    video.playsInline = true;
    video.loop = true;
    video.volume = savedVolumeRef.current > 0 ? savedVolumeRef.current : 1;
    video.muted = preferMuted;
    setIsMuted(preferMuted);
    if (video.readyState >= 1 && Math.abs(video.currentTime) > 0.05) {
      try {
        video.currentTime = 0;
      } catch {
        // Ignore seek errors on unbuffered ranges
      }
    }

    const markFrameReady = () => {
      if (!isStale()) setHasPlayerFirstFrame(true);
    };
    let rvfcFallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const vWithRvfc = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
    };
    if (typeof vWithRvfc.requestVideoFrameCallback === 'function') {
      vWithRvfc.requestVideoFrameCallback(() => {
        if (rvfcFallbackTimer) {
          clearTimeout(rvfcFallbackTimer);
          rvfcFallbackTimer = null;
        }
        markFrameReady();
      });
    }

    const playPromise = video.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          if (isStale()) {
            video.pause();
            return;
          }
          setIsPlaying(true);
          setHasPlaybackBlocked(false);
          if (typeof vWithRvfc.requestVideoFrameCallback !== 'function') {
            if (video.readyState >= 2) markFrameReady();
          } else if (video.readyState >= 2) {
            rvfcFallbackTimer = setTimeout(markFrameReady, 300);
          }
        })
        .catch((err) => {
          if (isStale()) return;
          if (err && err.name === 'AbortError') return;
          if (preferMuted) {
            setIsPlaying(false);
            setIsBuffering(false);
            setHasPlaybackBlocked(true);
            return;
          }
          // Autoplay with sound blocked; fallback to muted autoplay
          video.muted = true;
          setIsMuted(true);
          const retryPromise = video.play();
          if (retryPromise !== undefined) {
            retryPromise
              .then(() => {
                if (isStale()) {
                  video.pause();
                  return;
                }
                setIsPlaying(true);
                setHasPlaybackBlocked(false);
                if (typeof vWithRvfc.requestVideoFrameCallback !== 'function') {
                  if (video.readyState >= 2) markFrameReady();
                } else if (video.readyState >= 2) {
                  rvfcFallbackTimer = setTimeout(markFrameReady, 300);
                }
              })
              .catch(() => {
                if (isStale()) return;
                // Blocked completely; show visible Play control gracefully
                setIsPlaying(false);
                setIsBuffering(false);
                setHasPlaybackBlocked(true);
              });
          }
        });
    }

    return () => {
      cancelled = true;
      if (rvfcFallbackTimer) {
        clearTimeout(rvfcFallbackTimer);
        rvfcFallbackTimer = null;
      }
      if (!selectedProjectRef.current) {
        playbackSessionRef.current += 1;
      }
      video.pause();
    };
  }, [selectedProject?.id]);

  // Inactivity timer for fading the entire video interface after 1 second
  const clearInactivityTimer = useCallback(() => {
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
  }, []);

  const startInactivityTimer = useCallback(() => {
    clearInactivityTimer();
    const isActuallyPlaying = videoRef.current ? !videoRef.current.paused : isPlaying;
    if (isActuallyPlaying && !isSeeking && !isBuffering && !isControlsFocused && !isCreditsOpen && !isStillsOpen) {
      inactivityTimerRef.current = setTimeout(() => {
        setIsControlsVisible(false);
      }, 1000);
    }
  }, [isPlaying, isSeeking, isBuffering, isControlsFocused, isCreditsOpen, isStillsOpen, clearInactivityTimer]);

  useEffect(() => {
    if (!isPlaying || isBuffering || isSeeking || isControlsFocused || isCreditsOpen || isStillsOpen) {
      setIsControlsVisible(true);
      clearInactivityTimer();
    } else {
      // On desktop/tablet, preserve visibility behavior
      if (isDesktop) {
        startInactivityTimer();
      }
    }
    return () => {
      clearInactivityTimer();
    };
  }, [isPlaying, isBuffering, isSeeking, isControlsFocused, isCreditsOpen, isStillsOpen, isDesktop, clearInactivityTimer, startInactivityTimer]);

  // Window pointermove listener when player is open: any pointer move reveals controls and resets the 1s inactivity countdown
  useEffect(() => {
    if (!selectedProject) return;

    const handlePointerMove = () => {
      setIsControlsVisible(true);
      startInactivityTimer();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
    };
  }, [selectedProject, startInactivityTimer]);

  const togglePlay = useCallback((e?: React.SyntheticEvent) => {
    if (e) {
      e.stopPropagation();
    }
    const video = videoRef.current;
    const activeId = selectedProjectRef.current?.id;
    if (!video || !activeId) return;
    if (video.paused) {
      setHasPlaybackBlocked(false);
      if (isContinuousSameSourceProject(selectedProjectRef.current)) {
        sharedAutoplayWantedRef.current[activeId] = true;
      }
      const sessionId = playbackSessionRef.current;
      video.play()
        .then(() => {
          if (playbackSessionRef.current !== sessionId || selectedProjectRef.current?.id !== activeId) {
            video.pause();
            return;
          }
          setIsPlaying(true);
          setHasPlaybackBlocked(false);
        })
        .catch(() => {
          if (playbackSessionRef.current !== sessionId || selectedProjectRef.current?.id !== activeId) return;
          setIsPlaying(false);
          setHasPlaybackBlocked(true);
        });
    } else {
      if (isContinuousSameSourceProject(selectedProjectRef.current)) {
        sharedAutoplayWantedRef.current[activeId] = false;
      }
      video.pause();
      setIsPlaying(false);
    }
  }, []);

  const toggleSound = useCallback((e?: React.SyntheticEvent) => {
    if (e) {
      e.stopPropagation();
    }
    const video = videoRef.current;
    const activeId = selectedProjectRef.current?.id;
    if (!video || !activeId) return;
    if (isMuted || video.muted || video.volume === 0) {
      viewerMutedPrefRef.current = false;
      video.muted = false;
      const vol = savedVolumeRef.current > 0 ? savedVolumeRef.current : 1;
      video.volume = vol;
      setIsMuted(false);
      // Ensure playback continues smoothly when unmuted on mobile browsers
      if (video.paused && isPlaying) {
        const sessionId = playbackSessionRef.current;
        video.play()
          .then(() => {
            if (playbackSessionRef.current !== sessionId || selectedProjectRef.current?.id !== activeId) {
              video.pause();
            }
          })
          .catch(() => {});
      }
    } else {
      viewerMutedPrefRef.current = true;
      savedVolumeRef.current = video.volume > 0 ? video.volume : 1;
      video.muted = true;
      setIsMuted(true);
    }
  }, [isMuted, isPlaying]);

  const toggleFullscreen = useCallback((e?: React.SyntheticEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const el = playerContainerRef.current;
    const video = videoRef.current;

    const isCurrentlyFullscreen = Boolean(
      document.fullscreenElement ||
      (document as any).webkitFullscreenElement ||
      (document as any).mozFullScreenElement ||
      (document as any).msFullscreenElement ||
      (video && (video as any).webkitDisplayingFullscreen) ||
      isFullscreen
    );

    if (!isCurrentlyFullscreen) {
      // Enter Fullscreen directly from user tap
      if (el && el.requestFullscreen) {
        el.requestFullscreen().catch(() => {
          if (video && (video as any).webkitEnterFullscreen) {
            try {
              (video as any).webkitEnterFullscreen();
            } catch {}
          }
        });
      } else if (el && (el as any).webkitRequestFullscreen) {
        try {
          (el as any).webkitRequestFullscreen();
        } catch {
          if (video && (video as any).webkitEnterFullscreen) {
            try {
              (video as any).webkitEnterFullscreen();
            } catch {}
          }
        }
      } else if (video && (video as any).webkitEnterFullscreen) {
        try {
          (video as any).webkitEnterFullscreen();
        } catch {}
      }
    } else {
      // Exit Fullscreen
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      } else if ((document as any).webkitExitFullscreen) {
        try {
          (document as any).webkitExitFullscreen();
        } catch {}
      } else if ((document as any).mozCancelFullScreen) {
        try {
          (document as any).mozCancelFullScreen();
        } catch {}
      } else if ((document as any).msExitFullscreen) {
        try {
          (document as any).msExitFullscreen();
        } catch {}
      }

      if (video && (video as any).webkitExitFullscreen) {
        try {
          (video as any).webkitExitFullscreen();
        } catch {}
      }
      setIsFullscreen(false);
    }
  }, [isFullscreen]);

  const handleTimeUpdate = useCallback(() => {
    if (isSeeking || !videoRef.current) return;
    const cur = videoRef.current.currentTime;
    const dur = videoRef.current.duration || 0;
    setCurrentTime(cur);
    if (dur > 0) {
      setProgress(cur / dur);
      setDuration(dur);
    }
  }, [isSeeking]);

  const handleLoadedMetadata = useCallback(() => {
    if (!videoRef.current) return;
    setDuration(videoRef.current.duration || 0);
  }, []);

  const activeTimelineElRef = useRef<HTMLDivElement | null>(null);

  const seekToPosition = useCallback((clientX: number, targetEl?: HTMLElement | null) => {
    const el = targetEl || activeTimelineElRef.current || timelineRef.current;
    if (!el || !videoRef.current || !duration) return;
    const rect = el.getBoundingClientRect();
    const clickX = Math.max(0, Math.min(clientX - rect.left, rect.width));
    const newProgress = rect.width > 0 ? clickX / rect.width : 0;
    setProgress(newProgress);
    const newTime = newProgress * duration;
    setCurrentTime(newTime);
    videoRef.current.currentTime = newTime;
  }, [duration]);

  const handleTimelinePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    setIsSeeking(true);
    const target = e.currentTarget;
    activeTimelineElRef.current = target;
    seekToPosition(e.clientX, target);

    const onPointerMove = (moveEvent: PointerEvent) => {
      seekToPosition(moveEvent.clientX, target);
    };

    const onPointerUp = () => {
      setIsSeeking(false);
      activeTimelineElRef.current = null;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }, [seekToPosition]);

  const handleTimelineKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!videoRef.current || !duration) return;
    let newTime = currentTime;
    if (e.key === 'ArrowLeft') {
      newTime = Math.max(0, currentTime - 5);
    } else if (e.key === 'ArrowRight') {
      newTime = Math.min(duration, currentTime + 5);
    } else if (e.key === 'Home') {
      newTime = 0;
    } else if (e.key === 'End') {
      newTime = duration;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    videoRef.current.currentTime = newTime;
    setCurrentTime(newTime);
    setProgress(newTime / duration);
  }, [currentTime, duration]);

  const handleOpenProjectInfo = useCallback((e?: React.MouseEvent<HTMLElement>) => {
    creditsTriggerRef.current = e?.currentTarget || null;
    setIsCreditsOpen(true);
  }, []);

  const handleCloseProjectInfo = useCallback(() => {
    setIsCreditsOpen(false);
    creditsTriggerRef.current?.focus();
  }, []);

  const handleOpenStills = useCallback(() => {
    setIsStillsOpen(true);
  }, []);

  const handleCloseStills = useCallback(() => {
    setIsStillsOpen(false);
  }, []);

  const scheduleSharedPreviewReveal = useCallback(
    (projectId: string, v: HTMLVideoElement, owner: SharedVideoOwner) => {
      const applyReady = () => {
        if (sharedRevealTimersRef.current[projectId]) {
          clearTimeout(sharedRevealTimersRef.current[projectId]);
          delete sharedRevealTimersRef.current[projectId];
        }
        if (sharedOwnersRef.current[projectId] !== owner || sharedPreviewPendingSeekRef.current[projectId] != null) return;
        if (owner === 'preview-desktop') {
          if (latestPreviewIdRef.current === projectId) {
            handleFirstFrame(projectId);
          }
        } else if (owner === 'preview-mobile') {
          setMobilePlayingMap((prev) =>
            prev[projectId] ? prev : { ...prev, [projectId]: true }
          );
        } else if (owner === 'preview-archive-tile') {
          setIsArchiveSharedReadyMap((prev) =>
            prev[projectId] ? prev : { ...prev, [projectId]: true }
          );
        }
      };

      const vWithRvfc = v as HTMLVideoElement & {
        requestVideoFrameCallback?: (cb: () => void) => number;
      };
      if (typeof vWithRvfc.requestVideoFrameCallback === 'function') {
        vWithRvfc.requestVideoFrameCallback(() => {
          applyReady();
        });
        // Safari throttles rVFC on opacity: 0 containers; reveal cleanly once a frame is decoded
        if (sharedRevealTimersRef.current[projectId]) {
          clearTimeout(sharedRevealTimersRef.current[projectId]);
        }
        sharedRevealTimersRef.current[projectId] = setTimeout(() => {
          if (v.readyState >= 2) {
            applyReady();
          }
        }, 120);
      } else {
        applyReady();
      }
    },
    [handleFirstFrame]
  );

  sharedHandlersRef.current = {
    onPlay: (projectId: string) => {
      const v = sharedVideosRef.current[projectId];
      if (!v) return;
      if (sharedOwnersRef.current[projectId] === 'player') {
        if (selectedProjectRef.current?.id !== projectId) {
          v.pause();
          return;
        }
        setIsPlaying(true);
        setHasPlaybackBlocked(false);
      }
    },
    onPlaying: (projectId: string) => {
      const v = sharedVideosRef.current[projectId];
      if (!v) return;
      const owner = sharedOwnersRef.current[projectId] ?? 'parked';
      if (owner === 'player') {
        if (selectedProjectRef.current?.id !== projectId) {
          v.pause();
          return;
        }
        setIsPlaying(true);
        setHasPlaybackBlocked(false);
        setIsBuffering(false);
        if (!sharedPendingResetSeekRef.current[projectId] && v.readyState >= 2) {
          const vWithRvfc = v as HTMLVideoElement & {
            requestVideoFrameCallback?: (cb: () => void) => number;
          };
          if (typeof vWithRvfc.requestVideoFrameCallback === 'function') {
            vWithRvfc.requestVideoFrameCallback(() => {
              if (
                selectedProjectRef.current?.id === projectId &&
                !sharedPendingResetSeekRef.current[projectId]
              ) {
                setHasPlayerFirstFrame(true);
              }
            });
          } else {
            setHasPlayerFirstFrame(true);
          }
        }
        startInactivityTimer();
        return;
      }

      if (sharedPreviewPendingSeekRef.current[projectId] != null) return;
      if (owner === 'preview-desktop' && latestPreviewIdRef.current !== projectId) {
        v.pause();
        return;
      }
      scheduleSharedPreviewReveal(projectId, v, owner);
    },
    onWaiting: (projectId: string) => {
      if (sharedOwnersRef.current[projectId] !== 'player') return;
      if (selectedProjectRef.current?.id !== projectId) return;
      setIsBuffering(true);
      clearInactivityTimer();
      setIsControlsVisible(true);
    },
    onLoadStart: (projectId: string) => {
      if (sharedOwnersRef.current[projectId] !== 'player') return;
      if (selectedProjectRef.current?.id !== projectId) return;
      setIsBuffering(true);
      clearInactivityTimer();
      setIsControlsVisible(true);
    },
    onSeeking: (projectId: string) => {
      if (sharedOwnersRef.current[projectId] !== 'player') return;
      if (selectedProjectRef.current?.id !== projectId) return;
      clearInactivityTimer();
      setIsControlsVisible(true);
    },
    onSeeked: (projectId: string) => {
      const v = sharedVideosRef.current[projectId];
      if (!v) return;
      const owner = sharedOwnersRef.current[projectId] ?? 'parked';
      if (owner === 'player') {
        if (selectedProjectRef.current?.id !== projectId) return;
        sharedPendingResetSeekRef.current[projectId] = false;
        if (!v.paused) {
          startInactivityTimer();
        }
        if (!hasPlayerFirstFrameRef.current && v.readyState >= 2) {
          const vWithRvfc = v as HTMLVideoElement & {
            requestVideoFrameCallback?: (cb: () => void) => number;
          };
          if (typeof vWithRvfc.requestVideoFrameCallback === 'function') {
            vWithRvfc.requestVideoFrameCallback(() => {
              if (selectedProjectRef.current?.id === projectId) {
                setHasPlayerFirstFrame(true);
              }
            });
          } else {
            setHasPlayerFirstFrame(true);
          }
        }
        return;
      }

      if (sharedPreviewSeekTimersRef.current[projectId]) {
        clearTimeout(sharedPreviewSeekTimersRef.current[projectId]);
        delete sharedPreviewSeekTimersRef.current[projectId];
      }
      sharedPreviewPendingSeekRef.current[projectId] = null;
      if (owner === 'preview-desktop') {
        if (latestPreviewIdRef.current !== projectId) {
          v.pause();
          return;
        }
        if (!selectedProjectRef.current && !isTabHiddenRef.current && v.paused) {
          v.play().catch(() => {});
        }
      } else if (owner === 'preview-mobile') {
        const curMobile = filteredProjectsRef.current[mobileIndexRef.current];
        if (
          curMobile?.id === projectId &&
          !selectedProjectRef.current &&
          !isTabHiddenRef.current &&
          (activeCategoryRef.current === 'Selected' || isAboutOpenRef.current)
        ) {
          v.play().catch(() => {});
        }
      } else if (owner === 'preview-archive-tile') {
        if (!selectedProjectRef.current && !isTabHiddenRef.current && v.paused) {
          v.play().catch(() => {});
        }
      }
      if (v.readyState >= 2) {
        scheduleSharedPreviewReveal(projectId, v, owner);
      }
    },
    onPause: (projectId: string) => {
      const v = sharedVideosRef.current[projectId];
      if (!v) return;
      if (
        sharedPreviewPendingSeekRef.current[projectId] == null &&
        !sharedPendingResetSeekRef.current[projectId] &&
        v.readyState >= 1 &&
        v.currentTime > 0 &&
        !Number.isNaN(v.currentTime)
      ) {
        teaserPositionsRef.current[projectId] = v.currentTime;
      }
      if (sharedOwnersRef.current[projectId] === 'player') {
        if (selectedProjectRef.current?.id !== projectId) return;
        setIsPlaying(false);
        clearInactivityTimer();
        setIsControlsVisible(true);
      }
    },
    onEnded: (projectId: string) => {
      const v = sharedVideosRef.current[projectId];
      if (!v) return;
      if (sharedOwnersRef.current[projectId] === 'player') {
        if (selectedProjectRef.current?.id !== projectId) return;
        const sessionId = playbackSessionRef.current;
        v.currentTime = 0;
        v.play()
          .then(() => {
            if (
              playbackSessionRef.current !== sessionId ||
              selectedProjectRef.current?.id !== projectId
            ) {
              v.pause();
            }
          })
          .catch(() => {});
      }
    },
    onTimeUpdate: (projectId: string) => {
      const v = sharedVideosRef.current[projectId];
      if (!v) return;
      if (
        sharedPreviewPendingSeekRef.current[projectId] == null &&
        !sharedPendingResetSeekRef.current[projectId] &&
        v.readyState >= 1 &&
        v.currentTime > 0 &&
        !Number.isNaN(v.currentTime)
      ) {
        teaserPositionsRef.current[projectId] = v.currentTime;
      }
      if (sharedOwnersRef.current[projectId] === 'player') {
        if (selectedProjectRef.current?.id !== projectId) return;
        handleTimeUpdate();
      }
    },
    onLoadedMetadata: (projectId: string) => {
      const v = sharedVideosRef.current[projectId];
      if (!v) return;
      const owner = sharedOwnersRef.current[projectId] ?? 'parked';
      if (owner === 'player') {
        if (selectedProjectRef.current?.id !== projectId) return;
        handleLoadedMetadata();
        return;
      }
      const savedTime = teaserPositionsRef.current[projectId] ?? 0;
      if (savedTime > 0.05) {
        const target =
          Number.isFinite(v.duration) && v.duration > 0
            ? Math.min(savedTime, Math.max(0, v.duration - 0.05))
            : savedTime;
        if (target > 0.05 && Math.abs(v.currentTime - target) > 0.15) {
          sharedPreviewPendingSeekRef.current[projectId] = target;
          v.currentTime = target;
          if (sharedPreviewSeekTimersRef.current[projectId]) {
            clearTimeout(sharedPreviewSeekTimersRef.current[projectId]);
          }
          sharedPreviewSeekTimersRef.current[projectId] = setTimeout(() => {
            if (sharedPreviewPendingSeekRef.current[projectId] != null) {
              sharedPreviewPendingSeekRef.current[projectId] = null;
              if (v.readyState >= 2) {
                scheduleSharedPreviewReveal(projectId, v, sharedOwnersRef.current[projectId] ?? 'parked');
              }
            }
          }, 1500);
          return;
        }
      }
      const shouldResumePreview =
        !selectedProjectRef.current &&
        !isTabHiddenRef.current &&
        ((owner === 'preview-desktop' &&
          latestPreviewIdRef.current === projectId &&
          !isAboutOpenRef.current) ||
          (owner === 'preview-mobile' &&
            filteredProjectsRef.current[mobileIndexRef.current]?.id === projectId &&
            (activeCategoryRef.current === 'Selected' || isAboutOpenRef.current)) ||
          owner === 'preview-archive-tile');
      if (shouldResumePreview && v.paused) {
        v.muted = true;
        v.playsInline = true;
        v.loop = true;
        v.play().catch(() => {});
      }
    },
    onLoadedData: (projectId: string) => {
      const v = sharedVideosRef.current[projectId];
      if (!v) return;
      const owner = sharedOwnersRef.current[projectId] ?? 'parked';
      if (owner === 'player') {
        if (
          selectedProjectRef.current?.id === projectId &&
          !sharedPendingResetSeekRef.current[projectId] &&
          sharedAutoplayWantedRef.current[projectId] &&
          v.paused
        ) {
          const preferMuted = viewerMutedPrefRef.current === true;
          v.muted = preferMuted;
          v.play().catch(() => {
            if (!preferMuted) {
              v.muted = true;
              setIsMuted(true);
              v.play().catch(() => setHasPlaybackBlocked(true));
            } else {
              setHasPlaybackBlocked(true);
            }
          });
        }
        return;
      }
      if (sharedPreviewPendingSeekRef.current[projectId] != null) return;
      if (owner === 'preview-desktop' && latestPreviewIdRef.current !== projectId) {
        v.pause();
        return;
      }
      const shouldPlayPreview =
        !selectedProjectRef.current &&
        !isTabHiddenRef.current &&
        ((owner === 'preview-desktop' && !isAboutOpenRef.current) ||
          (owner === 'preview-mobile' &&
            filteredProjectsRef.current[mobileIndexRef.current]?.id === projectId &&
            (activeCategoryRef.current === 'Selected' || isAboutOpenRef.current)) ||
          owner === 'preview-archive-tile');
      if (shouldPlayPreview && v.paused) {
        v.muted = true;
        v.playsInline = true;
        v.loop = true;
        v.play().catch(() => {});
      }
      if (v.readyState >= 2) {
        scheduleSharedPreviewReveal(projectId, v, owner);
      }
    },
    onCanPlay: (projectId: string) => {
      const v = sharedVideosRef.current[projectId];
      if (!v) return;
      const owner = sharedOwnersRef.current[projectId] ?? 'parked';
      if (owner === 'player') {
        if (
          selectedProjectRef.current?.id === projectId &&
          !sharedPendingResetSeekRef.current[projectId]
        ) {
          if (sharedAutoplayWantedRef.current[projectId] && v.paused) {
            const preferMuted = viewerMutedPrefRef.current === true;
            v.muted = preferMuted;
            v.play().catch(() => {
              if (!preferMuted) {
                v.muted = true;
                setIsMuted(true);
                v.play().catch(() => setHasPlaybackBlocked(true));
              } else {
                setHasPlaybackBlocked(true);
              }
            });
          }
          if (!hasPlayerFirstFrameRef.current && v.readyState >= 2 && !v.paused) {
            setIsBuffering(false);
            setHasPlaybackBlocked(false);
            const vWithRvfc = v as HTMLVideoElement & {
              requestVideoFrameCallback?: (cb: () => void) => number;
            };
            if (typeof vWithRvfc.requestVideoFrameCallback === 'function') {
              vWithRvfc.requestVideoFrameCallback(() => {
                if (
                  selectedProjectRef.current?.id === projectId &&
                  !sharedPendingResetSeekRef.current[projectId]
                ) {
                  setHasPlayerFirstFrame(true);
                }
              });
            } else {
              setHasPlayerFirstFrame(true);
            }
          }
        }
        return;
      }
      if (sharedPreviewPendingSeekRef.current[projectId] != null) return;
      if (owner === 'preview-desktop' && latestPreviewIdRef.current !== projectId) {
        v.pause();
        return;
      }
      const shouldPlayPreview =
        !selectedProjectRef.current &&
        !isTabHiddenRef.current &&
        ((owner === 'preview-desktop' && !isAboutOpenRef.current) ||
          (owner === 'preview-mobile' &&
            filteredProjectsRef.current[mobileIndexRef.current]?.id === projectId &&
            (activeCategoryRef.current === 'Selected' || isAboutOpenRef.current)) ||
          owner === 'preview-archive-tile');
      if (shouldPlayPreview && v.paused) {
        v.muted = true;
        v.playsInline = true;
        v.loop = true;
        v.play().catch(() => {});
      }
      if (v.readyState >= 2) {
        scheduleSharedPreviewReveal(projectId, v, owner);
      }
    },
    onError: (projectId: string) => {
      sharedPreviewPendingSeekRef.current[projectId] = null;
      sharedPendingResetSeekRef.current[projectId] = false;
      const owner = sharedOwnersRef.current[projectId] ?? 'parked';
      if (owner === 'player') {
        if (selectedProjectRef.current?.id !== projectId) return;
        setHasVideoError(true);
        setIsBuffering(false);
        clearInactivityTimer();
        setIsControlsVisible(true);
      } else if (owner === 'preview-desktop') {
        handleVideoError(projectId);
      } else if (owner === 'preview-mobile') {
        setMobilePlayingMap((prev) => ({ ...prev, [projectId]: false }));
      } else if (owner === 'preview-archive-tile') {
        setIsArchiveSharedReadyMap((prev) => ({ ...prev, [projectId]: false }));
      }
    },
    onFsEnter: (projectId: string) => {
      if (sharedOwnersRef.current[projectId] === 'player') setIsFullscreen(true);
    },
    onFsExit: (projectId: string) => {
      if (sharedOwnersRef.current[projectId] === 'player') setIsFullscreen(false);
    },
  };

  const saveActiveSharedVideoPosition = useCallback((muteVideo: boolean): boolean => {
    const activeProj = selectedProjectRef.current;
    const v = videoRef.current;
    if (!v || !activeProj || !isContinuousSameSourceProject(activeProj)) return false;
    if (v !== sharedVideosRef.current[activeProj.id]) return false;
    if (v.readyState >= 1 && v.currentTime > 0 && !Number.isNaN(v.currentTime)) {
      teaserPositionsRef.current[activeProj.id] = v.currentTime;
    }
    if (muteVideo) {
      v.muted = true;
    }
    return true;
  }, []);

  const handleGoHome = useCallback(() => {
    clearInactivityTimer();
    playbackSessionRef.current += 1;
    viewerMutedPrefRef.current = null;
    if (videoRef.current) {
      if (!saveActiveSharedVideoPosition(true)) {
        videoRef.current.pause();
        videoRef.current.muted = true;
      }
    }
    setIsCreditsOpen(false);
    setIsStillsOpen(false);
    setIsPlaying(false);
    if (document.fullscreenElement || (document as any).webkitFullscreenElement) {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      } else if ((document as any).webkitExitFullscreen) {
        (document as any).webkitExitFullscreen();
      }
    }
    navigate('/');
  }, [clearInactivityTimer, navigate, saveActiveSharedVideoPosition]);

  const handleClosePlayer = useCallback((e?: React.SyntheticEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    clearInactivityTimer();
    playbackSessionRef.current += 1;
    viewerMutedPrefRef.current = null;
    if (videoRef.current) {
      if (!saveActiveSharedVideoPosition(true)) {
        videoRef.current.pause();
        videoRef.current.muted = true;
      }
    }
    setIsCreditsOpen(false);
    setIsStillsOpen(false);
    setIsPlaying(false);
    if (document.fullscreenElement || (document as any).webkitFullscreenElement) {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      } else if ((document as any).webkitExitFullscreen) {
        (document as any).webkitExitFullscreen();
      }
    }
    const targetRoute = cameFrom === '/archive' ? '/archive' : '/';
    navigate(targetRoute);
  }, [clearInactivityTimer, cameFrom, navigate, saveActiveSharedVideoPosition]);

  const handlePrev = useCallback(() => {
    clearInactivityTimer();
    handleCloseProjectInfo();
    setIsStillsOpen(false);
    if (!prevProject) return;
    previewHandoffIdRef.current = null;
    playbackSessionRef.current += 1;
    if (videoRef.current) {
      saveActiveSharedVideoPosition(true);
      videoRef.current.pause();
    }
    navigate(`/work/${prevProject.id}`, { state: { from: cameFrom || (activeCategory === 'Archive' ? '/archive' : '/') } });
  }, [clearInactivityTimer, handleCloseProjectInfo, prevProject, navigate, cameFrom, activeCategory, saveActiveSharedVideoPosition]);

  const handleNext = useCallback(() => {
    clearInactivityTimer();
    handleCloseProjectInfo();
    setIsStillsOpen(false);
    if (!nextProject) return;
    previewHandoffIdRef.current = null;
    playbackSessionRef.current += 1;
    if (videoRef.current) {
      saveActiveSharedVideoPosition(true);
      videoRef.current.pause();
    }
    navigate(`/work/${nextProject.id}`, { state: { from: cameFrom || (activeCategory === 'Archive' ? '/archive' : '/') } });
  }, [clearInactivityTimer, handleCloseProjectInfo, nextProject, navigate, cameFrom, activeCategory, saveActiveSharedVideoPosition]);

  const handleSurfaceClick = useCallback(() => {
    if (isCreditsOpen || isStillsOpen) return;
    if (!isControlsVisible) {
      setIsControlsVisible(true);
      if (videoRef.current ? !videoRef.current.paused : isPlaying) {
        startInactivityTimer();
      }
      return;
    }
    togglePlay();
  }, [isCreditsOpen, isStillsOpen, isControlsVisible, isPlaying, startInactivityTimer, togglePlay]);

  // Keyboard navigation, Space to play/pause, and Escape hierarchy
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isInput = activeEl && (
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement
      );
      if (isInput) return;

      if (e.key === 'Escape') {
        if (isCreditsOpen) {
          e.preventDefault();
          handleCloseProjectInfo();
          return;
        }
        if (isStillsOpen) {
          e.preventDefault();
          handleCloseStills();
          return;
        }
        if (selectedProject) {
          e.preventDefault();
          handleClosePlayer();
          return;
        }
        if (isAboutOpen) {
          e.preventDefault();
          navigate('/');
          return;
        }
      }

      // Space key for play/pause when in player and not on interactive element
      if (selectedProject && (e.key === ' ' || e.code === 'Space')) {
        const isInteractive = activeEl && (
          activeEl.tagName === 'BUTTON' ||
          activeEl.tagName === 'A' ||
          activeEl.getAttribute('role') === 'slider'
        );
        if (!isInteractive && !isCreditsOpen && !isStillsOpen) {
          e.preventDefault();
          togglePlay();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isCreditsOpen,
    isStillsOpen,
    selectedProject,
    isAboutOpen,
    navigate,
    handleCloseProjectInfo,
    handleCloseStills,
    handleClosePlayer,
    togglePlay,
  ]);

  // Focus trap utility
  const handleTrapFocus = (e: React.KeyboardEvent<HTMLElement>, containerRef: React.RefObject<HTMLElement | null>) => {
    if (e.key !== 'Tab' || !containerRef.current) return;
    const elements = Array.from(
      containerRef.current.querySelectorAll(
        'button:not([disabled]), [href]:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    );
    const focusables: HTMLElement[] = elements.filter((el): el is HTMLElement => el instanceof HTMLElement && !el.closest('[inert]'));

    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    if (e.shiftKey) {
      if (document.activeElement === first || document.activeElement === containerRef.current) {
        e.preventDefault();
        last.focus();
      }
    } else {
      if (document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  // Measure desktop Info align position
  useEffect(() => {
    const measure = () => {
      if (closeButtonRef.current) {
        setInfoContentLeft(closeButtonRef.current.getBoundingClientRect().left);
      }
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [isAboutOpen]);

  // Player overlay focus management
  useEffect(() => {
    if (selectedProject) {
      if (!lastFocusedRef.current) {
        lastFocusedRef.current = document.activeElement as HTMLElement;
      }
      const timer = setTimeout(() => {
        playerCloseBtnRef.current?.focus();
      }, 60);
      return () => clearTimeout(timer);
    } else {
      lastFocusedRef.current?.focus();
      lastFocusedRef.current = null;
    }
  }, [selectedProject]);

  // Info overlay focus management
  useEffect(() => {
    if (isAboutOpen) {
      if (!lastFocusedRef.current) {
        lastFocusedRef.current = document.activeElement as HTMLElement;
      }
      const timer = setTimeout(() => {
        const btn = closeButtonRef.current || aboutCloseBtnRef.current || aboutOverlayRef.current;
        btn?.focus();
      }, 60);
      return () => clearTimeout(timer);
    } else if (!selectedProject) {
      lastFocusedRef.current?.focus();
      lastFocusedRef.current = null;
    }
  }, [isAboutOpen, selectedProject]);

  useEffect(() => {
    if (!isAboutOpen) {
      setIsBioExpanded(false);
    }
  }, [isAboutOpen]);

  // Credits overlay focus management
  useEffect(() => {
    if (isCreditsOpen) {
      const timer = setTimeout(() => {
        creditsCloseBtnRef.current?.focus();
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [isCreditsOpen]);

  const routeMeta = useMemo(
    () =>
      getRouteMetadata(
        selectedProject
          ? `/work/${selectedProject.id}`
          : location.pathname === '/archive'
          ? '/archive'
          : isAboutOpen
          ? '/info'
          : '/'
      ),
    [selectedProject, location.pathname, isAboutOpen]
  );

  useEffect(() => {
    syncDocumentMetadata(routeMeta);
  }, [routeMeta]);

  if (projectId && !selectedProject) {
    return <Navigate to={cameFrom === '/archive' ? '/archive' : '/'} replace />;
  }

  return (
    <div className="relative min-h-screen w-full bg-bg text-ink selection:bg-ink selection:text-bg">
      <div
        ref={sharedParkingHostRef}
        aria-hidden="true"
        className="fixed left-0 top-0 w-px h-px overflow-hidden opacity-[0.001] pointer-events-none -z-50"
      />

      {/* Navigation */}
      <nav
        inert={isOverlayOpen ? true : undefined}
        className={`fixed top-0 left-0 right-0 z-[80] p-5 md:p-6 pointer-events-none transition-opacity duration-300 ${
          isOverlayOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        {/* Mobile: 3 equal-width grid columns (left, centre, right). Desktop & Tablet: flex with preserved gaps */}
        <div className="grid grid-cols-3 items-baseline sm:flex sm:items-baseline sm:gap-16 md:gap-20 pointer-events-auto w-full sm:w-auto">
          <Link
            to="/info"
            className="block sm:inline text-left font-main text-[15.6px] leading-[22px] opacity-55 hover:opacity-100 transition-opacity no-underline text-inherit focus:outline-none focus-visible:ring-1 focus-visible:ring-ink/40 whitespace-nowrap"
          >
            Info
          </Link>
          <Link
            ref={selectedLinkRef}
            to="/"
            className={`block sm:inline text-center sm:text-left font-main text-[15.6px] leading-[22px] transition-opacity no-underline text-inherit focus:outline-none focus-visible:ring-1 focus-visible:ring-ink/40 whitespace-nowrap ${
              activeCategory === 'Selected' ? 'opacity-100 font-normal' : 'opacity-55 hover:opacity-100'
            }`}
          >
            Selected
          </Link>
          <Link
            to="/archive"
            className={`block sm:inline text-right sm:text-left font-main text-[15.6px] leading-[22px] transition-opacity no-underline text-inherit focus:outline-none focus-visible:ring-1 focus-visible:ring-ink/40 whitespace-nowrap ${
              activeCategory === 'Archive' ? 'opacity-100 font-normal' : 'opacity-55 hover:opacity-100'
            }`}
          >
            Archive
          </Link>
        </div>
      </nav>

      {/* Centred Director Name (Separate Nested Elements for Outward Page Wipe vs Inward Hover) */}
      <div
        className={`fixed inset-x-0 top-1/2 -translate-y-1/2 z-[75] pointer-events-none flex items-center justify-center overflow-hidden transition-opacity duration-300 ${
          isArchiveActive ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <Link
          to="/info"
          aria-label="Janik Rai — View Director Info"
          tabIndex={isTitleInteractable ? 0 : -1}
          className={`group relative inline-flex items-center justify-center text-inherit no-underline select-none py-10 px-8 sm:px-14 md:px-20 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ink/60 ${
            isTitleInteractable ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none cursor-default'
          }`}
          onClick={(e) => {
            if (!isTitleInteractable) {
              e.preventDefault();
            }
          }}
        >
          <div className="flex items-center justify-center gap-20 sm:gap-28 md:gap-[9.9rem] lg:gap-[13.2rem] pointer-events-none">
            {/* Left: Janik (Outer motion.div handles page outward/inward transition; Inner span handles hover) */}
            <motion.div
              animate={isTitleSplit && !shouldReduceMotion ? { x: '-60vw' } : { x: 0 }}
              transition={
                shouldReduceMotion
                  ? { duration: 0.2 }
                  : isTitleSplit
                  ? { duration: 0.70, ease: [0.5, 0.25, 0, 1] }
                  : { duration: 0.65, ease: [0.5, 0.25, 0, 1] }
              }
              className="inline-flex will-change-transform"
            >
              <span
                style={{ filter: 'blur(0.5px)' }}
                className="font-heading text-[15.6px] sm:text-[16px] md:text-[17px] font-semibold uppercase tracking-[0.06em] text-ink/90 group-hover:text-ink transition-transform duration-[450ms] [transition-timing-function:cubic-bezier(0.5,0.25,0,1)] group-hover:translate-x-6 sm:group-hover:translate-x-10 group-focus-visible:translate-x-6 sm:group-focus-visible:translate-x-10 motion-reduce:transform-none motion-reduce:transition-none whitespace-nowrap will-change-transform inline-block select-none"
              >
                Janik
              </span>
            </motion.div>

            {/* Right: Rai (Outer motion.div handles page outward/inward transition; Inner span handles hover) */}
            <motion.div
              animate={isTitleSplit && !shouldReduceMotion ? { x: '60vw' } : { x: 0 }}
              transition={
                shouldReduceMotion
                  ? { duration: 0.2 }
                  : isTitleSplit
                  ? { duration: 0.70, ease: [0.5, 0.25, 0, 1] }
                  : { duration: 0.65, ease: [0.5, 0.25, 0, 1] }
              }
              className="inline-flex will-change-transform"
            >
              <span
                style={{ filter: 'blur(0.5px)' }}
                className="font-heading text-[15.6px] sm:text-[16px] md:text-[17px] font-semibold uppercase tracking-[0.06em] text-ink/90 group-hover:text-ink transition-transform duration-[450ms] [transition-timing-function:cubic-bezier(0.5,0.25,0,1)] group-hover:-translate-x-6 sm:group-hover:-translate-x-10 group-focus-visible:-translate-x-6 sm:group-focus-visible:-translate-x-10 motion-reduce:transform-none motion-reduce:transition-none whitespace-nowrap will-change-transform inline-block select-none"
              >
                Rai
              </span>
            </motion.div>
          </div>
        </Link>
      </div>

      {/* Main Content */}
      <main
        inert={isOverlayOpen ? true : undefined}
        className="relative z-10 flex min-h-screen items-start justify-start p-0 pt-16 md:pt-[72px] pb-36 md:pb-40"
      >
        {/* Desktop Project List (Aligned exactly beneath 'Selected', +2px Typography) */}
        <div
          className="hidden md:block w-full max-w-2xl text-left md:pl-[127px]"
          style={{ paddingLeft: selectedLeft ? `${selectedLeft}px` : undefined }}
        >
          <div className={`space-y-0 transition-opacity duration-300 ${isAboutOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
            <div className="space-y-0 -mt-[2.2px]">
              {desktopProjects.map((project) => {
                const isHovered = hoveredProject?.id === project.id;
                const isSelected = project.tags.includes('Selected');
                const isExpanded = isSelected || activeCategory === 'Archive';

                const rowInner = (
                  <>
                    <span
                      className={`text-[15.6px] leading-[17.6px] font-main whitespace-nowrap transition-opacity duration-200 ${
                        isHovered ? 'opacity-100 text-ink' : 'opacity-55 group-hover:opacity-100 text-ink'
                      }`}
                    >
                      {project.name}
                    </span>
                    <span
                      className={`text-[15.6px] leading-[17.6px] font-main whitespace-nowrap transition-opacity duration-200 ${
                        isHovered ? 'opacity-75 text-ink' : 'opacity-40 group-hover:opacity-65 text-ink'
                      }`}
                    >
                      {project.client}
                      {project.previewOnly && (
                        <>
                          {' '}
                          <span className='italic text-[0.85em] align-baseline'>(coming soon)</span>
                        </>
                      )}
                    </span>
                  </>
                );

                const rowInteractionProps = {
                  onTouchStart: () => {
                    lastTouchTimeRef.current = Date.now();
                  },
                  onPointerEnter: (e: React.PointerEvent) => {
                    if (!isExpanded) return;
                    if (e.pointerType === 'touch') {
                      lastTouchTimeRef.current = Date.now();
                      return;
                    }
                    if (!supportsHover) return;
                    setHoveredProject(project);
                    activatePreview(project);
                  },
                  onMouseEnter: () => {
                    if (!isExpanded || !supportsHover || Date.now() - lastTouchTimeRef.current < 800) return;
                    setHoveredProject(project);
                    activatePreview(project);
                  },
                  onPointerLeave: () => {
                    setHoveredProject((prev) => (prev?.id === project.id ? null : prev));
                  },
                  onMouseLeave: () => {
                    setHoveredProject((prev) => (prev?.id === project.id ? null : prev));
                  },
                  onFocus: () => {
                    if (!isExpanded) return;
                    setHoveredProject(project);
                    activatePreview(project);
                  },
                  onBlur: () => {
                    setHoveredProject((prev) => (prev?.id === project.id ? null : prev));
                  },
                };

                const rowClassName = `group grid w-full grid-cols-[185px_auto] lg:grid-cols-[200px_auto] xl:grid-cols-[215px_auto] items-baseline py-[2.2px] no-underline text-inherit leading-[17.6px] focus:outline-none focus-visible:underline underline-offset-2 ${
                  isExpanded
                    ? project.previewOnly
                      ? 'cursor-default pointer-events-auto'
                      : 'cursor-pointer pointer-events-auto'
                    : 'cursor-default pointer-events-none'
                }`;

                const rowElement = project.previewOnly ? (
                  <div
                    role="presentation"
                    tabIndex={isExpanded ? 0 : -1}
                    aria-hidden={!isExpanded}
                    aria-label={`${project.name} — ${project.client} (coming soon)`}
                    onClick={(e) => e.preventDefault()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                      }
                    }}
                    {...rowInteractionProps}
                    className={rowClassName}
                  >
                    {rowInner}
                  </div>
                ) : (
                  <Link
                    to={`/work/${project.id}`}
                    state={{ from: location.pathname }}
                    tabIndex={isExpanded ? 0 : -1}
                    aria-hidden={!isExpanded}
                    onClick={() => {
                      if (isContinuousSameSourceProject(project)) {
                        const sharedV = sharedVideosRef.current[project.id];
                        const isHoveredPreviewReady = Boolean(
                          activeTeaserRef.current.id === project.id &&
                            sharedOwnersRef.current[project.id] === 'preview-desktop' &&
                            sharedV &&
                            sharedV.isConnected &&
                            !sharedV.paused &&
                            sharedV.readyState >= 2
                        );
                        primeSharedPlaybackOnTap(project.id, isHoveredPreviewReady);
                      }
                    }}
                    {...rowInteractionProps}
                    className={rowClassName}
                  >
                    {rowInner}
                  </Link>
                );

                if (isSelected) {
                  return <div key={project.id}>{rowElement}</div>;
                }

                return (
                  <motion.div
                    key={project.id}
                    initial={false}
                    animate={{
                      height: isExpanded ? 'auto' : 0,
                      opacity: isExpanded ? 1 : 0,
                    }}
                    transition={
                      shouldReduceMotion
                        ? { duration: 0 }
                        : {
                            duration: 0.35,
                            ease: [0.4, 0, 0.2, 1],
                          }
                    }
                    style={{ overflow: 'hidden' }}
                    inert={!isExpanded ? true : undefined}
                    className="will-change-[height,opacity]"
                  >
                    {rowElement}
                  </motion.div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Mobile Project Browsing */}
        <div className="md:hidden">
          {activeCategory === 'Archive' ? (
            <div 
              className={`fixed inset-0 overflow-y-auto z-10 p-[8.5px] pt-16 pb-12 transition-opacity duration-300 ${
                isAboutOpen ? 'pointer-events-none' : 'opacity-100'
              }`}
            >
              <div className='grid grid-cols-2 gap-2'>
                {filteredProjects.map((project) => (
                  <ArchiveTile
                    key={project.id}
                    project={project}
                    isOverlayOpen={isOverlayOpen}
                    isTabHidden={isTabHidden}
                    isDesktop={isDesktop}
                    teaserPositionsRef={teaserPositionsRef}
                    isContinuousShared={isContinuousSameSourceProject(project)}
                    getSharedVideo={getSharedVideo}
                    isPlayerOwningShared={selectedProject?.id === project.id}
                    isTeaserReleased={isTeaserReleased}
                    sharedVideoReady={Boolean(isArchiveSharedReadyMap[project.id])}
                    sharedOwnersRef={sharedOwnersRef}
                    onBeforeOpen={(proj) => {
                      if (isContinuousSameSourceProject(proj)) {
                        primeSharedPlaybackOnTap(proj.id, false);
                      }
                    }}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div 
              className={`fixed inset-0 overflow-hidden z-10 transition-opacity duration-300 ${
                isAboutOpen ? 'pointer-events-none' : 'opacity-100'
              }`}
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
            >
              {filteredProjects.map((project, i) => {
                const isCurrent = i === mobileIndex;
                const isPlaying = mobilePlayingMap[project.id];
                const posterUrl = getTeaserPoster(project);
                const mobileLabelContent = (
                  <>
                    <p className='text-[10.5px] leading-[12px] uppercase tracking-[0.05em] font-heading font-semibold opacity-60 mb-1'>
                      {project.client}
                      {project.previewOnly && (
                        <>
                          {' '}
                          <span className='normal-case italic text-[0.85em] align-baseline'>(coming soon)</span>
                        </>
                      )}
                    </p>
                    <h2 className='text-[15.6px] sm:text-[17px] leading-[22px] font-main font-normal text-center text-ink'>
                      {project.name}
                    </h2>
                  </>
                );
                const hasReadyMobileFrame = Boolean(isPlaying && !isTeaserReleased);
                return (
                  <div
                    key={project.id}
                    className='absolute inset-0 transition-opacity duration-500'
                    style={{ opacity: isCurrent ? 1 : 0, pointerEvents: isCurrent ? 'auto' : 'none' }}
                  >
                    <div className='absolute inset-0 opacity-75'>
                      {posterUrl && (
                        <img
                          src={posterUrl}
                          alt=""
                          aria-hidden="true"
                          className='absolute inset-0 w-full h-full object-cover'
                        />
                      )}
                      {!isDesktop && !isTeaserReleased && isContinuousSameSourceProject(project) && (
                        <div
                          className="absolute inset-0 w-full h-full overflow-hidden pointer-events-none"
                          style={{
                            opacity:
                              hasReadyMobileFrame ||
                              (selectedProject?.id === project.id &&
                                Boolean(sharedVideosRef.current[project.id] && sharedVideosRef.current[project.id].readyState >= 2))
                                ? 1
                                : 0,
                          }}
                        >
                          <div
                            ref={(el) => {
                              mobileSharedHostRefs.current[project.id] = el;
                            }}
                            className="absolute inset-0 flex items-center justify-center overflow-hidden pointer-events-none"
                            style={{ opacity: selectedProject?.id === project.id ? 0 : 1 }}
                          />
                          <div
                            aria-hidden="true"
                            className="absolute inset-0 flex items-center justify-center overflow-hidden pointer-events-none"
                            style={{ opacity: selectedProject?.id === project.id ? 1 : 0 }}
                          >
                            <canvas
                              ref={(el) => {
                                mobileSharedMirrorCanvasRefs.current[project.id] = el;
                              }}
                              className="w-full h-full object-cover object-center pointer-events-none select-none"
                            />
                          </div>
                        </div>
                      )}
                      {!isDesktop && !isTeaserReleased && !isContinuousSameSourceProject(project) && (
                        <video
                          id={`mobile-video-${project.id}`}
                          src={activatedMobileIds.has(project.id) ? project.teaserUrl : undefined}
                          muted
                          loop
                          playsInline
                          preload={isCurrent ? 'auto' : 'none'}
                          onLoadedMetadata={(e) => {
                            const el = e.currentTarget;
                            const saved = teaserPositionsRef.current[project.id] ?? 0;
                            if (saved > 0.05) {
                              const target =
                                Number.isFinite(el.duration) && el.duration > 0
                                  ? Math.min(saved, Math.max(0, el.duration - 0.05))
                                  : saved;
                              if (target > 0.05 && Math.abs(el.currentTime - target) > 0.15) {
                                el.dataset.pendingSeek = '1';
                                el.currentTime = target;
                              }
                            }
                          }}
                          onSeeked={(e) => {
                            const el = e.currentTarget;
                            delete el.dataset.pendingSeek;
                            if (isCurrent && !isTeaserReleased && !isTabHidden && (activeCategory === 'Selected' || isAboutOpen)) {
                              el.muted = true;
                              el.playsInline = true;
                              el.loop = true;
                              el.play().catch(() => {});
                            }
                            const vWithRvfc = el as HTMLVideoElement & {
                              requestVideoFrameCallback?: (cb: () => void) => number;
                            };
                            if (typeof vWithRvfc.requestVideoFrameCallback === 'function') {
                              vWithRvfc.requestVideoFrameCallback(() => {
                                if (!isTeaserReleased && el.isConnected) {
                                  setMobilePlayingMap(prev => ({ ...prev, [project.id]: true }));
                                }
                              });
                            } else {
                              setMobilePlayingMap(prev => ({ ...prev, [project.id]: true }));
                            }
                          }}
                          onPlaying={(e) => {
                            const el = e.currentTarget;
                            if (el.dataset.pendingSeek === '1' || isTeaserReleased) return;
                            const vWithRvfc = el as HTMLVideoElement & {
                              requestVideoFrameCallback?: (cb: () => void) => number;
                            };
                            if (typeof vWithRvfc.requestVideoFrameCallback === 'function') {
                              vWithRvfc.requestVideoFrameCallback(() => {
                                if (!isTeaserReleased && el.isConnected && el.dataset.pendingSeek !== '1') {
                                  setMobilePlayingMap(prev => ({ ...prev, [project.id]: true }));
                                }
                              });
                            } else {
                              setMobilePlayingMap(prev => ({ ...prev, [project.id]: true }));
                            }
                          }}
                          onTimeUpdate={(e) => {
                            const el = e.currentTarget;
                            if (
                              el.dataset.pendingSeek !== '1' &&
                              el.readyState >= 1 &&
                              el.currentTime > 0 &&
                              !Number.isNaN(el.currentTime)
                            ) {
                              teaserPositionsRef.current[project.id] = el.currentTime;
                            }
                          }}
                          onPause={(e) => {
                            const el = e.currentTarget;
                            if (
                              el.dataset.pendingSeek !== '1' &&
                              el.readyState >= 1 &&
                              el.currentTime > 0 &&
                              !Number.isNaN(el.currentTime)
                            ) {
                              teaserPositionsRef.current[project.id] = el.currentTime;
                            }
                          }}
                          onError={(e) => {
                            delete e.currentTarget.dataset.pendingSeek;
                            setMobilePlayingMap(prev => ({ ...prev, [project.id]: false }));
                          }}
                          className={`absolute inset-0 w-full h-full object-cover object-center ${
                            hasReadyMobileFrame ? 'opacity-100' : 'opacity-0'
                          }`}
                        />
                      )}
                    </div>
                    <div className='absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/40 pointer-events-none' />
                    {project.previewOnly ? (
                      <div
                        tabIndex={isCurrent && !isAboutOpen ? 0 : -1}
                        onClick={(e) => e.preventDefault()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                          }
                        }}
                        className={`absolute inset-0 flex flex-col items-center justify-end px-8 pb-16 sm:pb-20 text-inherit cursor-default focus:outline-none focus:ring-1 focus:ring-ink/40 transition-opacity duration-300 ${
                          isAboutOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'
                        }`}
                        aria-label={`${project.name} for ${project.client} (coming soon)`}
                      >
                        {mobileLabelContent}
                      </div>
                    ) : (
                      <Link
                        to={`/work/${project.id}`}
                        state={{ from: '/' }}
                        onClick={() => {
                          if (isContinuousSameSourceProject(project)) {
                            primeSharedPlaybackOnTap(project.id, false);
                          }
                        }}
                        className={`absolute inset-0 flex flex-col items-center justify-end px-8 pb-16 sm:pb-20 text-inherit no-underline focus:outline-none focus:ring-1 focus:ring-ink/40 transition-opacity duration-300 ${
                          isAboutOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'
                        }`}
                        aria-label={`View project: ${project.name}`}
                      >
                        {mobileLabelContent}
                      </Link>
                    )}
                  </div>
                );
              })}
              {!hasSwipedOnce && !isAboutOpen && (
                <div className='absolute bottom-8 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 pointer-events-none'>
                  <motion.div
                    animate={{ y: [0, 6, 0] }}
                    transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                    className='flex flex-col items-center gap-[3px] opacity-50'
                  >
                    <div className='w-[1px] h-4 bg-current' />
                    <div className='w-1.5 h-1.5 rounded-full bg-current' />
                  </motion.div>
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Desktop Background Preview (Immediate Poster -> Ready Video/GIF, LRU Cached, Zero Crossfade) */}
      {isDesktop && (
        <div
          style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', overflow: 'hidden' }}
          className="hidden md:block z-0 pointer-events-none bg-bg"
        >
          <div className="relative w-full h-full opacity-75">
            {/* Retain previous filled poster underneath only while a new project's poster & video are both still loading */}
            {!isActivePreviewReady && lastFilledProject.id !== activeTeaser.id && getTeaserPoster(lastFilledProject) && (
              <img
                src={getTeaserPoster(lastFilledProject)}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 w-full h-full object-cover select-none"
                style={{ zIndex: 0 }}
              />
            )}

            {/* Active project's teaser loading poster: shown until video/GIF first frame is ready (and kept across release handoff) */}
            {activePosterUrl && (!isActiveVideoReady || isTeaserReleased) && (
              <img
                key={activePosterUrl}
                src={activePosterUrl}
                alt=""
                aria-hidden="true"
                ref={(img) => {
                  if (img && img.complete && img.naturalWidth > 0 && !loadedPosters.has(activePosterUrl)) {
                    markPosterLoaded(activePosterUrl);
                  }
                }}
                onLoad={() => markPosterLoaded(activePosterUrl)}
                className="absolute inset-0 w-full h-full object-cover select-none"
                style={{
                  zIndex: 1,
                  opacity: isActivePosterReady || lastFilledProject.id === activeTeaser.id ? 1 : 0,
                }}
              />
            )}

            {/* Pooled cached preview videos/GIFs: kept playing during opening wipe until covered, released on completion, restored on close */}
            {!isTeaserReleased && videoPool.map((slot) => {
              const isCurrent = slot.project.id === activeTeaser.id;
              const isFallback =
                !isCurrent && !isActivePreviewReady && slot.project.id === lastFilledProject.id;
              const isVisible = (isCurrent || isFallback) && slot.hasFirstFrame;
              const isContinuousShared = isContinuousSameSourceProject(slot.project);
              return (
                <PooledPreviewMedia
                  key={slot.project.id}
                  project={slot.project}
                  isCurrent={isCurrent}
                  isVisible={isVisible}
                  zIndex={isCurrent ? 3 : 2}
                  shouldPlay={!isTeaserReleased && !isTabHidden}
                  isContinuousShared={isContinuousShared}
                  getSharedVideo={isContinuousShared ? getSharedVideo : undefined}
                  isPlayerOwningShared={isContinuousShared && selectedProject?.id === slot.project.id}
                  isTeaserReleased={isTeaserReleased}
                  sharedOwnersRef={isContinuousShared ? sharedOwnersRef : undefined}
                  latestPreviewIdRef={latestPreviewIdRef}
                  teaserPositionsRef={teaserPositionsRef}
                  onFirstFrame={handleFirstFrame}
                  onVideoError={handleVideoError}
                  registerVideoRef={registerPoolVideoRef}
                />
              );
            })}
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-bg via-transparent to-transparent opacity-50 pointer-events-none" />
        </div>
      )}

      {/* Award Indicator (Bottom Right) */}
      <div className="fixed right-6 md:right-10 bottom-6 md:bottom-10 z-20 pointer-events-none" aria-hidden="true">
        <AnimatePresence>
          <div className='flex gap-3 items-end' style={{ flexWrap: 'wrap' }}>
            {hoveredProject?.laurelUrls?.map((url, i) => (
              <motion.img 
                key={hoveredProject?.id + '-' + i} 
                src={url} 
                alt='' 
                initial={{ opacity: 0, y: 10 }} 
                animate={{ opacity: 1, y: 0 }} 
                exit={{ opacity: 0, y: 10 }} 
                className='h-40 w-auto object-contain opacity-75 max-w-[60px]' 
                style={{ filter: 'brightness(0) invert(0.93)' }}
              />
            ))}
          </div>
        </AnimatePresence>
      </div>

      {/* Project Video Player Overlay (Full-Viewport Presentation & Reference Controls) */}
      <AnimatePresence>
        {selectedProject && (
          <motion.div
            ref={(el) => {
              playerOverlayRef.current = el;
              playerContainerRef.current = el;
            }}
            role="dialog"
            aria-modal="true"
            aria-label={`Project film: ${selectedProject.name}`}
            tabIndex={-1}
            onKeyDown={(e) => handleTrapFocus(e, playerOverlayRef)}
            onPointerMove={startInactivityTimer}
            onClick={handleSurfaceClick}
            style={{ outline: 'none' }}
            initial={shouldReduceMotion ? { opacity: 0 } : { clipPath: 'inset(0% 50% 0% 50%)' }}
            animate={shouldReduceMotion ? { opacity: 1 } : { clipPath: 'inset(0% 0% 0% 0%)' }}
            exit={
              shouldReduceMotion
                ? { opacity: 0, transition: { duration: 0.2, ease: 'easeOut' } }
                : { clipPath: 'inset(0% 50% 0% 50%)', transition: { duration: 0.65, ease: [0.5, 0.25, 0, 1] } }
            }
            transition={
              shouldReduceMotion
                ? { duration: 0.2, ease: 'easeOut' }
                : { duration: 0.65, delay: isProjectFromHome ? 0.05 : 0, ease: [0.5, 0.25, 0, 1] }
            }
            onAnimationStart={() => {
              const isSharedVideo =
                videoRef.current !== null &&
                Object.values(sharedVideosRef.current).includes(videoRef.current);
              if (!selectedProject && videoRef.current && !isSharedVideo) {
                videoRef.current.pause();
                videoRef.current.muted = true;
                setIsPlaying(false);
              }
            }}
            onAnimationComplete={() => {
              if (selectedProjectRef.current) {
                setIsTeaserReleasedForPlayer(true);
              }
            }}
            className={`fixed inset-0 z-[60] flex items-center justify-center bg-black overflow-hidden select-none ${
              !isControlsVisible && isPlaying ? 'cursor-none' : 'cursor-default'
            }`}
          >
            {/* Full-Viewport Video Player (Displays still poster until first decoded video frame paints, avoiding empty black frame) */}
            <div className="absolute inset-0 flex items-center justify-center w-full h-full pointer-events-none">
              {isContinuousSameSourceProject(selectedProject) ? (
                <div
                  key={`continuous-player-stage-${selectedProject.id}`}
                  className="relative w-full h-full overflow-hidden pointer-events-none select-none bg-black"
                >
                  <div
                    ref={playerSharedHostRef}
                    className="w-full h-full flex items-center justify-center overflow-hidden pointer-events-none select-none bg-black"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 flex items-center justify-center overflow-hidden pointer-events-none select-none"
                  >
                    <canvas
                      ref={playerSharedExitCanvasRef}
                      className={`w-full h-full ${
                        isFullscreen ? 'object-contain' : 'object-cover'
                      } object-center pointer-events-none select-none`}
                      style={{ opacity: 0, objectFit: isFullscreen ? 'contain' : 'cover', objectPosition: 'center' }}
                    />
                  </div>
                </div>
              ) : (
                <video
                  ref={videoRef}
                  key={selectedProject.id}
                  data-project-id={selectedProject.id}
                  src={selectedProject.videoUrl}
                  poster={getProjectPoster(selectedProject)}
                  playsInline
                  loop
                  preload="auto"
                  onPlay={(e) => {
                    if (selectedProjectRef.current?.id !== e.currentTarget.dataset.projectId) {
                      e.currentTarget.pause();
                      return;
                    }
                    setIsPlaying(true);
                  }}
                  onPlaying={(e) => {
                    const el = e.currentTarget as HTMLVideoElement & {
                      requestVideoFrameCallback?: (cb: () => void) => number;
                    };
                    if (selectedProjectRef.current?.id !== el.dataset.projectId) {
                      el.pause();
                      return;
                    }
                    setIsPlaying(true);
                    setHasPlaybackBlocked(false);
                    setIsBuffering(false);
                    if (el.readyState >= 2) {
                      if (typeof el.requestVideoFrameCallback === 'function') {
                        const activeId = el.dataset.projectId;
                        el.requestVideoFrameCallback(() => {
                          if (selectedProjectRef.current?.id === activeId) {
                            setHasPlayerFirstFrame(true);
                          }
                        });
                      } else {
                        setHasPlayerFirstFrame(true);
                      }
                    }
                    startInactivityTimer();
                  }}
                  onCanPlay={(e) => {
                    const el = e.currentTarget as HTMLVideoElement & {
                      requestVideoFrameCallback?: (cb: () => void) => number;
                    };
                    if (selectedProjectRef.current?.id !== el.dataset.projectId) return;
                    if (!el.paused && el.readyState >= 2) {
                      setIsBuffering(false);
                      if (typeof el.requestVideoFrameCallback === 'function') {
                        const activeId = el.dataset.projectId;
                        el.requestVideoFrameCallback(() => {
                          if (selectedProjectRef.current?.id === activeId) {
                            setHasPlayerFirstFrame(true);
                          }
                        });
                      } else {
                        setHasPlayerFirstFrame(true);
                      }
                    }
                  }}
                  onWaiting={(e) => {
                    if (selectedProjectRef.current?.id !== e.currentTarget.dataset.projectId) return;
                    setIsBuffering(true);
                    clearInactivityTimer();
                    setIsControlsVisible(true);
                  }}
                  onLoadStart={(e) => {
                    if (selectedProjectRef.current?.id !== e.currentTarget.dataset.projectId) return;
                    setIsBuffering(true);
                    clearInactivityTimer();
                    setIsControlsVisible(true);
                  }}
                  onSeeking={(e) => {
                    if (selectedProjectRef.current?.id !== e.currentTarget.dataset.projectId) return;
                    clearInactivityTimer();
                    setIsControlsVisible(true);
                  }}
                  onSeeked={(e) => {
                    const el = e.currentTarget;
                    if (selectedProjectRef.current?.id !== el.dataset.projectId) return;
                    if (!el.paused) {
                      startInactivityTimer();
                    }
                  }}
                  onPause={(e) => {
                    if (selectedProjectRef.current?.id !== e.currentTarget.dataset.projectId) return;
                    setIsPlaying(false);
                    clearInactivityTimer();
                    setIsControlsVisible(true);
                  }}
                  onEnded={(e) => {
                    const el = e.currentTarget;
                    if (selectedProjectRef.current?.id !== el.dataset.projectId) return;
                    const sessionId = playbackSessionRef.current;
                    const activeId = selectedProjectRef.current?.id;
                    el.currentTime = 0;
                    el.play()
                      .then(() => {
                        if (playbackSessionRef.current !== sessionId || selectedProjectRef.current?.id !== activeId) {
                          el.pause();
                        }
                      })
                      .catch(() => {});
                  }}
                  onTimeUpdate={(e) => {
                    if (selectedProjectRef.current?.id !== e.currentTarget.dataset.projectId) return;
                    handleTimeUpdate();
                  }}
                  onLoadedMetadata={(e) => {
                    if (selectedProjectRef.current?.id !== e.currentTarget.dataset.projectId) return;
                    handleLoadedMetadata();
                  }}
                  onError={(e) => {
                    if (selectedProjectRef.current?.id !== e.currentTarget.dataset.projectId) return;
                    setHasVideoError(true);
                    setIsBuffering(false);
                    clearInactivityTimer();
                    setIsControlsVisible(true);
                  }}
                  className={`w-full h-full ${isFullscreen ? 'object-contain' : 'object-cover'} object-center pointer-events-none select-none bg-black`}
                />
              )}
              {getProjectPoster(selectedProject) && !hasPlayerFirstFrame && !hasVideoError && (
                <img
                  src={getProjectPoster(selectedProject)}
                  alt=""
                  aria-hidden="true"
                  className={`absolute inset-0 w-full h-full ${isFullscreen ? 'object-contain' : 'object-cover'} object-center pointer-events-none select-none`}
                />
              )}
            </div>

            {/* Playback Blocked Fallback (e.g. Safari Low Power Mode or strict direct-link block) */}
            {hasPlaybackBlocked && !isPlaying && !hasVideoError && !isCreditsOpen && !isStillsOpen && (
              <div
                className="relative z-50 flex items-center justify-center"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setHasPlaybackBlocked(false);
                    const v = videoRef.current;
                    const activeId = selectedProjectRef.current?.id;
                    if (v && activeId) {
                      if (isContinuousSameSourceProject(selectedProjectRef.current)) {
                        sharedAutoplayWantedRef.current[activeId] = true;
                      }
                      const sessionId = ++playbackSessionRef.current;
                      v.muted = viewerMutedPrefRef.current === true;
                      setIsMuted(v.muted);
                      v.play()
                        .then(() => {
                          if (playbackSessionRef.current !== sessionId || selectedProjectRef.current?.id !== activeId) {
                            v.pause();
                            return;
                          }
                          setIsPlaying(true);
                          setHasPlaybackBlocked(false);
                        })
                        .catch(() => {
                          if (playbackSessionRef.current !== sessionId || selectedProjectRef.current?.id !== activeId) return;
                          setHasPlaybackBlocked(true);
                        });
                    }
                  }}
                  aria-label={`Play ${selectedProject.name}`}
                  className="font-main text-[15.6px] leading-[22px] text-ink px-6 py-2.5 border border-white/30 bg-black/65 hover:border-white/80 transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-white/80"
                >
                  Play
                </button>
              </div>
            )}

            {/* Blocked Autoplay / Video Error Fallback */}
            {hasVideoError && (
              <div
                className="relative z-50 flex flex-col items-center justify-center p-8 md:p-10 border border-white/10 bg-black/85 rounded-sm text-center max-w-lg mx-auto space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <p className="text-[15.6px] leading-[22px] font-main text-ink/80">Unable to load film</p>
                <div className="flex items-center gap-6 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setHasVideoError(false);
                      const v = videoRef.current;
                      const activeId = selectedProjectRef.current?.id;
                      if (v && activeId) {
                        const sessionId = ++playbackSessionRef.current;
                        v.muted = viewerMutedPrefRef.current === true;
                        setIsMuted(v.muted);
                        v.load();
                        v.play()
                          .then(() => {
                            if (playbackSessionRef.current !== sessionId || selectedProjectRef.current?.id !== activeId) {
                              v.pause();
                              return;
                            }
                            setIsPlaying(true);
                          })
                          .catch(() => {});
                      }
                    }}
                    className="text-[15.6px] leading-[22px] font-main px-4 py-1.5 border border-white/20 hover:border-white/60 transition-colors cursor-pointer"
                  >
                    Retry
                  </button>
                  <a
                    href={selectedProject.videoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[15.6px] leading-[22px] font-main opacity-70 hover:opacity-100 underline underline-offset-4 transition-opacity"
                  >
                    Open video directly
                  </a>
                </div>
              </div>
            )}

            {/* Desktop Header: Navigation on left, Centred Title, Fixed Info/Stills/Close on right */}
            <header
              onClick={(e) => e.stopPropagation()}
              className={`hidden md:flex fixed top-0 left-0 right-0 z-[70] p-5 md:p-6 items-baseline justify-between select-none bg-gradient-to-b from-black/50 via-black/15 to-transparent transition-opacity duration-300 ease-out ${
                isControlsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
              }`}
            >
              {/* Corner Navigation: Info, Home, Archive at 50% opacity */}
              <nav aria-label="Main Navigation" className="flex items-baseline gap-10 sm:gap-14 md:gap-16">
                <Link
                  to="/info"
                  onClick={() => {
                    playbackSessionRef.current += 1;
                    viewerMutedPrefRef.current = null;
                    if (videoRef.current) {
                      saveActiveSharedVideoPosition(true);
                      videoRef.current.pause();
                      videoRef.current.muted = true;
                    }
                  }}
                  className="font-main text-[15.6px] leading-[22px] opacity-50 hover:opacity-100 focus-visible:opacity-100 transition-opacity no-underline text-inherit focus:outline-none focus-visible:underline underline-offset-4"
                >
                  Info
                </Link>
                <button
                  type="button"
                  onClick={handleGoHome}
                  aria-label="Return to homepage"
                  className="font-main text-[15.6px] leading-[22px] opacity-50 hover:opacity-100 focus-visible:opacity-100 transition-opacity text-inherit cursor-pointer focus:outline-none focus-visible:underline underline-offset-4"
                >
                  Home
                </button>
                <Link
                  to="/archive"
                  onClick={() => {
                    playbackSessionRef.current += 1;
                    viewerMutedPrefRef.current = null;
                    if (videoRef.current) {
                      saveActiveSharedVideoPosition(true);
                      videoRef.current.pause();
                      videoRef.current.muted = true;
                    }
                  }}
                  className="font-main text-[15.6px] leading-[22px] opacity-50 hover:opacity-100 focus-visible:opacity-100 transition-opacity no-underline text-inherit focus:outline-none focus-visible:underline underline-offset-4"
                >
                  Archive
                </Link>
              </nav>

              {/* Viewport-Centred Project Title (Clickable, opening Project Info/Credits) */}
              <div className="absolute left-1/2 -translate-x-1/2 top-5 md:top-6 pointer-events-auto flex items-center justify-center max-w-[42vw] text-center">
                <button
                  type="button"
                  onClick={handleOpenProjectInfo}
                  aria-label={`View info and credits for ${selectedProject.name}`}
                  className="font-main text-[15.6px] leading-[22px] text-ink opacity-90 hover:opacity-50 focus-visible:opacity-100 transition-opacity cursor-pointer truncate focus:outline-none focus-visible:underline underline-offset-4"
                >
                  {selectedProject.name}, {selectedProject.client}
                </button>
              </div>

              {/* Project Details: Fixed Positions (Position 1: Info, Position 2: Stills) */}
              <div className="flex items-baseline gap-6 sm:gap-8 md:gap-10 text-ink">
                {/* Position 1: Info Position (Video playing -> Info) */}
                <div className="w-[48px] text-right inline-flex justify-end">
                  <button
                    ref={playerCloseBtnRef}
                    type="button"
                    onClick={handleOpenProjectInfo}
                    aria-label="View project info and credits"
                    className="font-main text-[15.6px] leading-[22px] text-ink hover:opacity-50 transition-opacity focus:outline-none focus-visible:underline underline-offset-4 cursor-pointer"
                  >
                    Info
                  </button>
                </div>

                {/* Position 2: Stills Position (Video playing -> Stills) */}
                {selectedProject.stills && selectedProject.stills.length > 0 && (
                  <div className="w-[50px] text-right inline-flex justify-end">
                    <button
                      type="button"
                      onClick={handleOpenStills}
                      aria-label="View project stills"
                      className="font-main text-[15.6px] leading-[22px] text-ink hover:opacity-50 transition-opacity focus:outline-none focus-visible:underline underline-offset-4 cursor-pointer"
                    >
                      Stills
                    </button>
                  </div>
                )}
              </div>
            </header>

            {/* Mobile Header: 2-line title/client on left (clickable), Fixed Info & Stills on right */}
            <header
              onClick={(e) => e.stopPropagation()}
              inert={isCreditsOpen || isStillsOpen ? true : undefined}
              aria-hidden={isCreditsOpen || isStillsOpen ? true : undefined}
              className={`flex md:hidden fixed top-0 left-0 right-0 z-[70] p-6 pt-12 items-start justify-between select-none bg-gradient-to-b from-black/60 via-black/20 to-transparent transition-opacity duration-300 ease-out ${
                isControlsVisible && !isCreditsOpen && !isStillsOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
              }`}
            >
              <button
                type="button"
                onClick={handleOpenProjectInfo}
                aria-label={`View info and credits for ${selectedProject.name}`}
                className="flex flex-col text-left max-w-[62%] cursor-pointer focus:outline-none focus-visible:underline underline-offset-4"
              >
                <span className="font-main text-[15.6px] leading-[20px] text-ink truncate">
                  {selectedProject.name},
                </span>
                <span className="font-main text-[15.6px] leading-[20px] text-ink truncate">
                  {selectedProject.client}
                </span>
              </button>

              <div className="flex items-baseline gap-6 text-ink">
                {/* Position 1: Info */}
                <div className="w-[44px] text-right inline-flex justify-end">
                  <button
                    type="button"
                    onClick={handleOpenProjectInfo}
                    aria-label="View project info"
                    className="font-main text-[15.6px] leading-[20px] text-ink hover:opacity-50 transition-opacity focus:outline-none focus-visible:underline underline-offset-4 cursor-pointer"
                  >
                    Info
                  </button>
                </div>

                {/* Position 2: Stills */}
                {selectedProject.stills && selectedProject.stills.length > 0 && (
                  <div className="w-[46px] text-right inline-flex justify-end">
                    <button
                      type="button"
                      onClick={handleOpenStills}
                      aria-label="View project stills"
                      className="font-main text-[15.6px] leading-[20px] text-ink hover:opacity-50 transition-opacity focus:outline-none focus-visible:underline underline-offset-4 cursor-pointer"
                    >
                      Stills
                    </button>
                  </div>
                )}
              </div>
            </header>

            {/* Desktop Central Playback Controls: Shared Grid with Explicit Control Groups & Flexible Timeline */}
            <div
              className={`hidden md:flex fixed top-1/2 left-0 right-0 -translate-y-1/2 z-50 pointer-events-none transition-opacity duration-300 ease-out motion-reduce:transition-none ${
                isControlsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
              }`}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full px-5 md:px-6 items-center grid grid-cols-[1fr_auto_1fr] pointer-events-none"
              >
                {/* Left Control Group: Compact Navigation Pair (Previous + Next), Play */}
                <div className="flex items-center justify-between w-full max-w-[500px] lg:max-w-[560px] xl:max-w-[620px] justify-self-start pl-[20px] sm:pl-[28px] md:pl-[36px] pr-8 lg:pr-14 xl:pr-16">
                  {/* Compact Navigation Pair: Previous & Next with ~30% further reduced gap */}
                  <div className="flex items-center gap-[50px] lg:gap-[60px] xl:gap-[68px]">
                    {/* Previous Film */}
                    <div className="pointer-events-auto relative inline-flex flex-col items-center">
                      <button
                        type="button"
                        onClick={handlePrev}
                        onMouseEnter={() => setHoveredPrev(true)}
                        onMouseLeave={() => setHoveredPrev(false)}
                        onFocus={() => {
                          setFocusedPrev(true);
                          setIsControlsFocused(true);
                        }}
                        onBlur={() => {
                          setFocusedPrev(false);
                          setIsControlsFocused(false);
                        }}
                        aria-label={prevProject ? `Previous project: ${prevProject.name}` : 'Previous project'}
                        className={`font-main text-[15.6px] leading-[22px] transition-opacity duration-200 focus:outline-none focus-visible:underline underline-offset-4 cursor-pointer select-none ${
                          hoveredPrev || focusedPrev
                            ? 'opacity-40 text-ink'
                            : 'opacity-85 hover:opacity-40 text-ink'
                        }`}
                      >
                        Previous
                      </button>
                      {prevProject && (
                        <div
                          className={`absolute top-full left-1/2 -translate-x-1/2 pt-1 pointer-events-none whitespace-nowrap transition-opacity duration-200 ${
                            hoveredPrev || focusedPrev ? 'opacity-100' : 'opacity-0'
                          }`}
                        >
                          <span className="font-main text-[12px] leading-[16px] text-ink/80">
                            {prevProject.name}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Next Film */}
                    <div className="pointer-events-auto relative inline-flex flex-col items-center">
                      <button
                        type="button"
                        onClick={handleNext}
                        onMouseEnter={() => setHoveredNext(true)}
                        onMouseLeave={() => setHoveredNext(false)}
                        onFocus={() => {
                          setFocusedNext(true);
                          setIsControlsFocused(true);
                        }}
                        onBlur={() => {
                          setFocusedNext(false);
                          setIsControlsFocused(false);
                        }}
                        aria-label={nextProject ? `Next project: ${nextProject.name}` : 'Next project'}
                        className={`font-main text-[15.6px] leading-[22px] transition-opacity duration-200 focus:outline-none focus-visible:underline underline-offset-4 cursor-pointer select-none ${
                          hoveredNext || focusedNext
                            ? 'opacity-40 text-ink'
                            : 'opacity-85 hover:opacity-40 text-ink'
                        }`}
                      >
                        Next
                      </button>
                      {nextProject && (
                        <div
                          className={`absolute top-full left-1/2 -translate-x-1/2 pt-1 pointer-events-none whitespace-nowrap transition-opacity duration-200 ${
                            hoveredNext || focusedNext ? 'opacity-100' : 'opacity-0'
                          }`}
                        >
                          <span className="font-main text-[12px] leading-[16px] text-ink/80">
                            {nextProject.name}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Play / Pause Toggle */}
                  <button
                    type="button"
                    onClick={togglePlay}
                    onFocus={() => setIsControlsFocused(true)}
                    onBlur={() => setIsControlsFocused(false)}
                    aria-label={isPlaying ? 'Pause video' : 'Play video'}
                    className="pointer-events-auto font-main text-[15.6px] leading-[22px] text-ink opacity-85 hover:opacity-40 transition-opacity focus:outline-none focus-visible:underline underline-offset-4 cursor-pointer select-none"
                  >
                    {isPlaying ? 'Pause' : 'Play'}
                  </button>
                </div>

                {/* Center Control Group: Flexible Timeline Scrubber */}
                <div className="pointer-events-auto w-[22vw] min-w-[200px] max-w-[340px] flex items-center justify-center">
                  <div
                    ref={timelineRef}
                    role="slider"
                    aria-label="Playback timeline"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(duration) || 100}
                    aria-valuenow={Math.round(currentTime)}
                    aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`}
                    tabIndex={0}
                    onPointerDown={handleTimelinePointerDown}
                    onKeyDown={handleTimelineKeyDown}
                    onFocus={() => setIsControlsFocused(true)}
                    onBlur={() => setIsControlsFocused(false)}
                    className="w-full relative flex items-center h-8 cursor-pointer select-none group focus:outline-none focus-visible:ring-1 focus-visible:ring-white/60"
                  >
                    {/* Horizontal Track Line */}
                    <div className="w-full h-[1px] bg-white/35 relative group-hover:bg-white/50 transition-colors">
                      {/* Elapsed Progress Line */}
                      <div
                        className="absolute top-0 left-0 h-[1px] bg-white"
                        style={{ width: `${progress * 100}%` }}
                      />
                      {/* Vertical Tick Playhead */}
                      <div
                        className="absolute top-1/2 -translate-y-1/2 w-[1.5px] h-[14px] bg-white pointer-events-none transition-transform duration-75"
                        style={{ left: `calc(${progress * 100}% - 0.75px)` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Right Control Group: Sound, Fullscreen */}
                <div className="flex items-center justify-between w-full max-w-[320px] lg:max-w-[380px] xl:max-w-[420px] justify-self-end pl-8 lg:pl-14 xl:pl-16 pr-[20px] sm:pr-[28px] md:pr-[36px]">
                  {/* Sound Toggle */}
                  <button
                    type="button"
                    onClick={toggleSound}
                    onFocus={() => setIsControlsFocused(true)}
                    onBlur={() => setIsControlsFocused(false)}
                    aria-label={isMuted ? 'Turn on sound' : 'Mute sound'}
                    className={`pointer-events-auto font-main text-[15.6px] leading-[22px] text-ink transition-opacity focus:outline-none focus-visible:underline underline-offset-4 cursor-pointer select-none ${
                      isMuted ? 'opacity-40 hover:opacity-80' : 'opacity-85 hover:opacity-40'
                    }`}
                  >
                    Sound
                  </button>

                  {/* Fullscreen Toggle */}
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    onFocus={() => setIsControlsFocused(true)}
                    onBlur={() => setIsControlsFocused(false)}
                    aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                    className="pointer-events-auto font-main text-[15.6px] leading-[22px] text-ink opacity-85 hover:opacity-40 transition-opacity focus:outline-none focus-visible:underline underline-offset-4 cursor-pointer select-none whitespace-nowrap"
                  >
                    Fullscreen
                  </button>
                </div>
              </div>
            </div>

            {/* Mobile Playback Controls & Navigation: 3-tier bottom layout matching Alexis Gómez reference IMG_4343 */}
            <div
              inert={isCreditsOpen || isStillsOpen ? true : undefined}
              aria-hidden={isCreditsOpen || isStillsOpen ? true : undefined}
              style={{
                paddingLeft: 'max(1.5rem, env(safe-area-inset-left, 0px))',
                paddingRight: 'max(1.5rem, env(safe-area-inset-right, 0px))',
                paddingBottom: 'max(2rem, env(safe-area-inset-bottom, 0px))'
              }}
              className={`flex md:hidden fixed bottom-0 left-0 right-0 z-[70] px-6 pb-8 sm:pb-10 pt-4 pointer-events-none transition-opacity duration-300 ease-out motion-reduce:transition-none ${
                isCreditsOpen || isStillsOpen ? 'opacity-0 pointer-events-none' : 'opacity-100 pointer-events-none'
              }`}
            >
              <div className="flex flex-col w-full select-none pointer-events-none">
                {/* Auto-Hiding Playback Controls: Tier 1 (Play, Sound, Fullscreen) & Tier 2 (Timeline Scrubber) */}
                <div
                  inert={!isControlsVisible || isCreditsOpen || isStillsOpen ? true : undefined}
                  aria-hidden={!isControlsVisible || isCreditsOpen || isStillsOpen ? true : undefined}
                  className={`flex flex-col w-full transition-opacity duration-300 ease-out motion-reduce:transition-none pointer-events-none ${
                    isControlsVisible && !isCreditsOpen && !isStillsOpen
                      ? 'opacity-100 pointer-events-auto'
                      : 'opacity-0 pointer-events-none'
                  }`}
                >
                  {/* Tier 1: Pause/Play (left), Sound & Fullscreen (right, sharing column anchors with Previous & Next) */}
                  <div className="flex items-baseline justify-between w-full mb-3 pointer-events-auto">
                    {/* Play / Pause Toggle */}
                    <div className="text-left flex items-baseline">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          togglePlay(e);
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        aria-label={isPlaying ? 'Pause video' : 'Play video'}
                        className="pointer-events-auto font-main text-[15.6px] leading-[22px] text-ink opacity-90 hover:opacity-50 transition-opacity cursor-pointer focus:outline-none focus-visible:underline underline-offset-4 -m-3 p-3 inline-flex items-center select-none"
                      >
                        {isPlaying ? 'Pause' : 'Play'}
                      </button>
                    </div>

                    {/* Right-aligned Navigation Group: Sound (Col 2) & Fullscreen (Col 3) sharing column anchors with Previous & Next */}
                    <div className="flex items-baseline justify-end gap-[18px]">
                      {/* Column 2 Anchor: Sound (left-aligned directly above Previous) */}
                      <div className="flex items-baseline justify-start min-w-[62px]">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSound(e);
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                          aria-label={isMuted ? 'Turn on sound' : 'Mute sound'}
                          className={`pointer-events-auto font-main text-[15.6px] leading-[22px] text-ink transition-opacity cursor-pointer focus:outline-none focus-visible:underline underline-offset-4 -my-3 py-3 -ml-3 pl-3 pr-2 -mr-2 inline-flex items-center justify-start select-none ${
                            isMuted ? 'opacity-40' : 'opacity-90 hover:opacity-50'
                          }`}
                        >
                          Sound
                        </button>
                      </div>

                      {/* Column 3 Anchor: Fullscreen (aligned directly above Next) */}
                      <div className="flex items-baseline justify-end min-w-[72px]">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFullscreen(e);
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                          aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                          className="pointer-events-auto font-main text-[15.6px] leading-[22px] text-ink opacity-90 hover:opacity-50 transition-opacity cursor-pointer focus:outline-none focus-visible:underline underline-offset-4 -my-3 py-3 pl-2 -ml-2 -mr-3 pr-3 inline-flex items-center justify-end select-none whitespace-nowrap"
                        >
                          Fullscreen
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Tier 2: Full-width Timeline Scrubber */}
                  <div
                    role="slider"
                    aria-label="Playback timeline"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(duration) || 100}
                    aria-valuenow={Math.round(currentTime)}
                    aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`}
                    tabIndex={0}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      handleTimelinePointerDown(e);
                    }}
                    onKeyDown={handleTimelineKeyDown}
                    className="w-full relative flex items-center h-6 cursor-pointer select-none mb-3 focus:outline-none pointer-events-auto"
                  >
                    <div className="w-full h-[1px] bg-white/40 relative">
                      <div
                        className="absolute top-0 left-0 h-[1px] bg-white"
                        style={{ width: `${progress * 100}%` }}
                      />
                      <div
                        className="absolute top-1/2 -translate-y-1/2 w-[1.5px] h-[14px] bg-white pointer-events-none"
                        style={{ left: `calc(${progress * 100}% - 0.75px)` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Persistent Navigation: Tier 3 (Back left-aligned, Previous & Next grouped in right-aligned flex container) */}
                <div className="flex items-baseline justify-between w-full pointer-events-auto">
                  {/* Back Button */}
                  <div className="text-left flex items-baseline">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleClosePlayer(e);
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                      aria-label="Back to project list"
                      className="pointer-events-auto font-main text-[15.6px] leading-[22px] text-ink opacity-90 hover:opacity-50 transition-opacity cursor-pointer focus:outline-none focus-visible:underline underline-offset-4 -m-3 p-3 inline-flex items-center select-none"
                    >
                      Back
                    </button>
                  </div>

                  {/* Right-aligned Navigation Group: Previous (Col 2) & Next (Col 3) sharing column anchors with Sound & Fullscreen */}
                  <div className="flex items-baseline justify-end gap-[18px]">
                    {/* Column 2 Anchor: Previous (left-aligned to column anchor) */}
                    <div className="flex items-baseline justify-start min-w-[62px]">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePrev();
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        aria-label={prevProject ? `Previous project: ${prevProject.name}` : 'Previous project'}
                        className="pointer-events-auto font-main text-[15.6px] leading-[22px] text-ink opacity-90 hover:opacity-50 transition-opacity cursor-pointer focus:outline-none focus-visible:underline underline-offset-4 -my-3 py-3 -ml-3 pl-3 pr-2 -mr-2 inline-flex items-center justify-start select-none whitespace-nowrap"
                      >
                        Previous
                      </button>
                    </div>

                    {/* Column 3 Anchor: Next (aligned directly below Fullscreen) */}
                    <div className="flex items-baseline justify-end min-w-[72px]">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleNext();
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        aria-label={nextProject ? `Next project: ${nextProject.name}` : 'Next project'}
                        className="pointer-events-auto font-main text-[15.6px] leading-[22px] text-ink opacity-90 hover:opacity-50 transition-opacity cursor-pointer focus:outline-none focus-visible:underline underline-offset-4 -my-3 py-3 pl-2 -ml-2 -mr-3 pr-3 inline-flex items-center justify-end select-none whitespace-nowrap"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Project Stills Overlay */}
            <AnimatePresence>
              {isStillsOpen && selectedProject.stills && (
                <motion.div
                  role="dialog"
                  aria-modal="true"
                  aria-label={`Production stills for ${selectedProject.name}`}
                  tabIndex={-1}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.35, ease: [0.76, 0, 0.24, 1] }}
                  className="fixed inset-0 z-[95] flex flex-col bg-white/80 backdrop-blur-[2px] text-neutral-900 overflow-y-auto"
                  onClick={handleCloseStills}
                >
                  {/* Header Bar matching Reference with transparent background */}
                  <header
                    onClick={(e) => e.stopPropagation()}
                    className="fixed top-0 left-0 right-0 z-10 p-6 pt-12 md:p-6 flex items-baseline justify-between select-none bg-transparent"
                  >
                    {/* Corner Navigation: Info, Home, Archive at 50% opacity (Hidden on mobile) */}
                    <nav aria-label="Main Navigation" className="hidden md:flex items-baseline gap-10 sm:gap-14 md:gap-16">
                      <Link
                        to="/info"
                        onClick={() => {
                          playbackSessionRef.current += 1;
                          viewerMutedPrefRef.current = null;
                          if (videoRef.current) {
                            saveActiveSharedVideoPosition(true);
                            videoRef.current.pause();
                            videoRef.current.muted = true;
                          }
                        }}
                        className="font-main text-[15.6px] leading-[22px] text-neutral-900 opacity-50 hover:opacity-100 focus-visible:opacity-100 transition-opacity no-underline focus:outline-none focus-visible:underline underline-offset-4"
                      >
                        Info
                      </Link>
                      <button
                        type="button"
                        onClick={handleGoHome}
                        aria-label="Return to homepage"
                        className="font-main text-[15.6px] leading-[22px] text-neutral-900 opacity-50 hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer focus:outline-none focus-visible:underline underline-offset-4"
                      >
                        Home
                      </button>
                      <Link
                        to="/archive"
                        onClick={() => {
                          playbackSessionRef.current += 1;
                          viewerMutedPrefRef.current = null;
                          if (videoRef.current) {
                            saveActiveSharedVideoPosition(true);
                            videoRef.current.pause();
                            videoRef.current.muted = true;
                          }
                        }}
                        className="font-main text-[15.6px] leading-[22px] text-neutral-900 opacity-50 hover:opacity-100 focus-visible:opacity-100 transition-opacity no-underline focus:outline-none focus-visible:underline underline-offset-4"
                      >
                        Archive
                      </Link>
                    </nav>

                    {/* Viewport-Centred Project Title (Clickable, opening Project Info/Credits - Desktop/Tablet only) */}
                    <div className="hidden md:flex absolute left-1/2 -translate-x-1/2 top-5 md:top-6 pointer-events-auto items-center justify-center max-w-[42vw] text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setIsStillsOpen(false);
                          handleOpenProjectInfo();
                        }}
                        aria-label={`View info and credits for ${selectedProject.name}`}
                        className="font-main text-[15.6px] leading-[22px] text-neutral-900 opacity-90 hover:opacity-50 focus-visible:opacity-100 transition-opacity cursor-pointer truncate focus:outline-none focus-visible:underline underline-offset-4"
                      >
                        {selectedProject.name}, {selectedProject.client}
                      </button>
                    </div>

                    {/* Project Details: Fixed Positions (Position 1: Info, Position 2: Video) */}
                    <div className="flex items-baseline gap-6 sm:gap-8 md:gap-10 text-neutral-900 ml-auto md:ml-0">
                      {/* Position 1: Info Position (Stills open -> Info: switches directly to Project Info) */}
                      <div className="w-[44px] sm:w-[48px] text-right inline-flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setIsStillsOpen(false);
                            handleOpenProjectInfo();
                          }}
                          aria-label="View project info and credits"
                          className="font-main text-[15.6px] leading-[22px] text-neutral-900 hover:opacity-50 transition-opacity focus:outline-none focus-visible:underline underline-offset-4 cursor-pointer"
                        >
                          Info
                        </button>
                      </div>

                      {/* Position 2: Stills Position (Stills open -> Video: returns to film without restarting) */}
                      <div className="w-[46px] sm:w-[50px] text-right inline-flex justify-end">
                        <button
                          type="button"
                          onClick={handleCloseStills}
                          aria-label="Return to video"
                          className="font-main text-[15.6px] leading-[22px] text-neutral-900 hover:opacity-50 transition-opacity focus:outline-none focus-visible:underline underline-offset-4 cursor-pointer"
                        >
                          Video
                        </button>
                      </div>
                    </div>
                  </header>


                  {/* Stills Vertical Stack */}
                  <div
                    className="w-full flex-1 max-w-3xl lg:max-w-4xl mx-auto px-6 sm:px-8 pt-24 md:pt-28 pb-24 flex flex-col items-center gap-16 md:gap-24"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {selectedProject.stills.map((still, idx) => (
                      <div key={idx} className="w-full flex justify-center">
                        <img
                          src={still}
                          alt={`${selectedProject.name} production still ${idx + 1}`}
                          loading={idx === 0 ? 'eager' : 'lazy'}
                          className="w-full h-auto object-contain select-none"
                        />
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Project Info & Credits Overlay */}
            <AnimatePresence>
              {isCreditsOpen && (
                <motion.div
                  ref={creditsOverlayRef}
                  role="dialog"
                  aria-modal="true"
                  aria-label={`Info and credits for ${selectedProject.name}`}
                  tabIndex={-1}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.35, ease: [0.76, 0, 0.24, 1] }}
                  className="fixed inset-0 z-[95] flex flex-col bg-white/80 backdrop-blur-[2px] text-neutral-900 overflow-y-auto"
                  onClick={handleCloseProjectInfo}
                >
                  {/* Header Bar matching Reference with transparent background */}
                  <header
                    onClick={(e) => e.stopPropagation()}
                    className="fixed top-0 left-0 right-0 z-10 p-6 pt-12 md:p-6 flex items-baseline justify-between select-none bg-transparent"
                  >
                    {/* Corner Navigation: Info, Home, Archive at 50% opacity (Hidden on mobile) */}
                    <nav aria-label="Main Navigation" className="hidden md:flex items-baseline gap-10 sm:gap-14 md:gap-16">
                      <Link
                        to="/info"
                        onClick={() => {
                          playbackSessionRef.current += 1;
                          viewerMutedPrefRef.current = null;
                          if (videoRef.current) {
                            saveActiveSharedVideoPosition(true);
                            videoRef.current.pause();
                            videoRef.current.muted = true;
                          }
                        }}
                        className="font-main text-[15.6px] leading-[22px] text-neutral-900 opacity-50 hover:opacity-100 focus-visible:opacity-100 transition-opacity no-underline focus:outline-none focus-visible:underline underline-offset-4"
                      >
                        Info
                      </Link>
                      <button
                        type="button"
                        onClick={handleGoHome}
                        aria-label="Return to homepage"
                        className="font-main text-[15.6px] leading-[22px] text-neutral-900 opacity-50 hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer focus:outline-none focus-visible:underline underline-offset-4"
                      >
                        Home
                      </button>
                      <Link
                        to="/archive"
                        onClick={() => {
                          playbackSessionRef.current += 1;
                          viewerMutedPrefRef.current = null;
                          if (videoRef.current) {
                            saveActiveSharedVideoPosition(true);
                            videoRef.current.pause();
                            videoRef.current.muted = true;
                          }
                        }}
                        className="font-main text-[15.6px] leading-[22px] text-neutral-900 opacity-50 hover:opacity-100 focus-visible:opacity-100 transition-opacity no-underline focus:outline-none focus-visible:underline underline-offset-4"
                      >
                        Archive
                      </Link>
                    </nav>

                    {/* Viewport-Centred Project Title (Desktop/Tablet only) */}
                    <div className="hidden md:flex absolute left-1/2 -translate-x-1/2 top-5 md:top-6 pointer-events-auto items-center justify-center max-w-[42vw] text-center">
                      <span className="font-main text-[15.6px] leading-[22px] text-neutral-900 opacity-90 truncate">
                        {selectedProject.name}, {selectedProject.client}
                      </span>
                    </div>

                    {/* Project Details: Fixed Positions (Position 1: Video, Position 2: Stills) */}
                    <div className="flex items-baseline gap-6 sm:gap-8 md:gap-10 text-neutral-900 ml-auto md:ml-0">
                      {/* Position 1: Info Position (Project Info open -> Video: returns to film without restarting) */}
                      <div className="w-[44px] sm:w-[48px] text-right inline-flex justify-end">
                        <button
                          ref={creditsCloseBtnRef}
                          type="button"
                          onClick={handleCloseProjectInfo}
                          aria-label="Return to video"
                          className="font-main text-[15.6px] leading-[22px] text-neutral-900 hover:opacity-50 transition-opacity focus:outline-none focus-visible:underline underline-offset-4 cursor-pointer"
                        >
                          Video
                        </button>
                      </div>

                      {/* Position 2: Stills Position (Project Info open -> Stills: switches directly to Stills) */}
                      {selectedProject.stills && selectedProject.stills.length > 0 && (
                        <div className="w-[46px] sm:w-[50px] text-right inline-flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setIsCreditsOpen(false);
                              handleOpenStills();
                            }}
                            aria-label="View project stills"
                            className="font-main text-[15.6px] leading-[22px] text-neutral-900 hover:opacity-50 transition-opacity focus:outline-none focus-visible:underline underline-offset-4 cursor-pointer"
                          >
                            Stills
                          </button>
                        </div>
                      )}
                    </div>
                  </header>


                  {/* Content Layout: Left half completely clear, right half starting at 50% screen center */}
                  <div
                    className="w-full flex-1 max-w-[1440px] mx-auto px-6 md:px-12 pt-24 pb-20 grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-16"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {/* Left column is empty to match Reference */}
                    <div
                      className="hidden md:block cursor-pointer h-full"
                      onClick={handleCloseProjectInfo}
                      aria-hidden="true"
                    />

                    {/* Right column holds the synopsis / client presentation, laurels, and credits */}
                    <div className="space-y-8 md:space-y-10">
                      <div>
                        <p className="font-main text-[15.6px] leading-[22px] text-neutral-900/90 max-w-xl">
                          {selectedProject.name} for {selectedProject.client}.
                        </p>
                      </div>

                      {selectedProject.laurelUrls && selectedProject.laurelUrls.length > 0 && (
                        <div className="flex gap-4 items-center flex-wrap pt-1">
                          {selectedProject.laurelUrls.map((url, i) => (
                            <img
                              key={i}
                              src={url}
                              alt=""
                              aria-hidden="true"
                              className="h-14 w-auto object-contain opacity-85"
                              style={{ filter: 'brightness(0)' }}
                            />
                          ))}
                        </div>
                      )}

                      {selectedProject.credits && selectedProject.credits.trim() !== '' && (
                        <div className="pt-2">
                          <p className="text-[10.5px] leading-[12px] uppercase tracking-[0.05em] font-heading font-semibold text-neutral-500 mb-5">
                            CREDITS
                          </p>
                          <div className="space-y-1.5 max-w-xl">
                            {selectedProject.credits.split('\n').filter(Boolean).map((line, i) => {
                              const colonIndex = line.indexOf(':');
                              if (colonIndex === -1) {
                                return (
                                  <p key={i} className="text-[15.6px] leading-[22px] font-main text-neutral-900">
                                    {line}
                                  </p>
                                );
                              }
                              const role = line.substring(0, colonIndex).trim();
                              const name = line.substring(colonIndex + 1).trim();
                              return (
                                <div key={i} className="grid grid-cols-[130px_1fr] sm:grid-cols-[170px_1fr] gap-x-4 items-baseline">
                                  <span className="font-main text-[15.6px] leading-[22px] text-neutral-500">
                                    {role}
                                  </span>
                                  <span className="font-main text-[15.6px] leading-[22px] text-neutral-900">
                                    {name}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* About Popup */}
      <AnimatePresence>
        {isAboutOpen && (
          <motion.div
            ref={aboutOverlayRef}
            role="dialog"
            aria-modal="true"
            aria-label="About Janik Rai"
            tabIndex={-1}
            onKeyDown={(e) => handleTrapFocus(e, aboutOverlayRef)}
            style={{ outline: 'none' }}
            initial={shouldReduceMotion ? { opacity: 0 } : { clipPath: 'inset(0% 50% 0% 50%)' }}
            animate={shouldReduceMotion ? { opacity: 1 } : { clipPath: 'inset(0% 0% 0% 0%)' }}
            exit={
              shouldReduceMotion
                ? { opacity: 0, transition: { duration: 0.2, ease: 'easeOut' } }
                : { clipPath: 'inset(0% 50% 0% 50%)', transition: { duration: 0.65, ease: [0.5, 0.25, 0, 1] } }
            }
            transition={
              shouldReduceMotion
                ? { duration: 0.2, ease: 'easeOut' }
                : { duration: 0.65, delay: 0.05, ease: [0.5, 0.25, 0, 1] }
            }
            className="fixed inset-0 z-[70] flex flex-col overflow-y-auto bg-white/80 backdrop-blur-[2px] text-neutral-800"
            onClick={() => navigate('/')}
          >
            {/* Top-Left Close Button matching reference corner padding 8.5px */}
            <button
              ref={(el) => {
                aboutCloseBtnRef.current = el;
                closeButtonRef.current = el;
              }}
              onClick={(e) => {
                e.stopPropagation();
                navigate('/');
              }}
              aria-label="Close Info"
              className="fixed top-5 left-5 md:top-6 md:left-6 z-[90] text-[15.6px] leading-[22px] font-main text-neutral-800 hover:text-neutral-500 opacity-80 hover:opacity-100 transition-opacity focus:outline-none focus-visible:underline underline-offset-4 cursor-pointer"
            >
              Close
            </button>

            {/* Main Info Canvas */}
            <div
              className="w-full min-h-screen p-5 md:p-6 pt-20 md:pt-24 pb-16 flex flex-col justify-between flex-1 relative"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-full flex flex-col items-start justify-start">
                {/* Editorial Column on <lg; Shared Two-Column Grid on Desktop (lg+) */}
                <div className="w-full max-w-xl lg:max-w-none lg:grid lg:grid-cols-[150px_minmax(0,36rem)] lg:gap-x-6 lg:items-start min-w-0">
                  {/* Mobile & Tablet Headshot (<lg only, preserved verbatim) */}
                  <div className="lg:hidden mb-6 flex justify-center sm:justify-start w-full">
                    <img
                      src="https://janikrai.b-cdn.net/Favicon/IMG_4092%20(1).jpg"
                      alt="Janik Rai"
                      className="w-[180px] sm:w-[220px] aspect-[3/4] object-cover select-none"
                      referrerPolicy="no-referrer"
                    />
                  </div>

                  {/* Desktop Portrait (lg+ only, aligned in col 1 with Contact label) */}
                  <div className="hidden lg:block lg:col-start-1 lg:row-start-1 w-[150px]">
                    <img
                      src="https://janikrai.b-cdn.net/Favicon/IMG_4092%20(1).jpg"
                      alt="Janik Rai"
                      className="w-full aspect-[3/4] object-cover select-none"
                      referrerPolicy="no-referrer"
                    />
                  </div>

                  {/* Biography (col 2 on lg+, aligned with email address) */}
                  <div className="space-y-3.5 lg:col-start-2 lg:row-start-1">
                    <p className="text-[15.6px] leading-[22px] text-neutral-800 font-main font-normal">
                      Janik Rai is a British-Canadian director with South Asian roots. His work balances striking imagery with a raw, human sensibility, combining cinematic composition with a sense of lived reality.
                    </p>

                    {isBioExpanded && (
                      <div id="bio-more-content" className="space-y-3.5 pt-1">
                        <p className="text-[15.6px] leading-[22px] text-neutral-800 font-main font-normal">
                          Self-taught, Rai began his filmmaking career in music videos, working with some of the world’s biggest South Asian artists. It was through these early projects that he developed his approach to visual storytelling, which became the foundation of his commercial work.
                        </p>
                        <p className="text-[15.6px] leading-[22px] text-neutral-800 font-main font-normal">
                          Across commercials and branded content, his approach begins with what an image can communicate through behaviour, atmosphere and detail. He gives the gestures and interactions that make a moment believable as much attention as the frame itself.
                        </p>
                      </div>
                    )}

                    <div>
                      <button
                        type="button"
                        onClick={() => setIsBioExpanded(!isBioExpanded)}
                        aria-expanded={isBioExpanded}
                        aria-controls="bio-more-content"
                        className="inline-block text-[15.6px] leading-[22px] font-main italic underline underline-offset-4 decoration-neutral-400 hover:decoration-neutral-800 text-neutral-800 hover:text-neutral-950 transition-colors cursor-pointer text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-neutral-800"
                      >
                        {isBioExpanded ? 'Less' : 'More'}
                      </button>
                    </div>
                  </div>

                  {/* Metadata Sections: CONTACT, WORK, REPRESENTATION */}
                  <div className="mt-12 md:mt-16 space-y-6 md:space-y-7 lg:contents">
                    {/* Contact */}
                    <div className="grid grid-cols-[115px_1fr] sm:grid-cols-[145px_1fr] lg:col-span-2 lg:grid-cols-subgrid items-baseline gap-2 lg:gap-x-6 lg:gap-y-0 lg:mt-14">
                      <span className="text-[10.5px] leading-[12px] font-heading font-semibold uppercase tracking-[0.05em] text-neutral-500 select-none">
                        Contact
                      </span>
                      <div className="text-[15.6px] leading-[22px] font-main text-neutral-800">
                        <a
                          href="mailto:contact@janikrai.com"
                          className="hover:text-neutral-500 transition-colors inline-block"
                        >
                          contact@janikrai.com
                        </a>
                      </div>
                    </div>

                    {/* Work */}
                    <div className="grid grid-cols-[115px_1fr] sm:grid-cols-[145px_1fr] lg:col-span-2 lg:grid-cols-subgrid items-baseline gap-2 lg:gap-x-6 lg:gap-y-0 lg:mt-7">
                      <span className="text-[10.5px] leading-[12px] font-heading font-semibold uppercase tracking-[0.05em] text-neutral-500 select-none">
                        Work
                      </span>
                      <div className="flex flex-col gap-1 text-[15.6px] leading-[22px] font-main text-neutral-800">
                        <a
                          href="https://vimeo.com/janikrai"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-neutral-500 transition-colors inline-block w-fit"
                        >
                          Vimeo
                        </a>
                        <a
                          href="https://www.instagram.com/janikrai"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-neutral-500 transition-colors inline-block w-fit"
                        >
                          Instagram
                        </a>
                      </div>
                    </div>

                    {/* Representation */}
                    <div className="grid grid-cols-[115px_1fr] sm:grid-cols-[145px_1fr] lg:col-span-2 lg:grid-cols-subgrid items-baseline gap-2 lg:gap-x-6 lg:gap-y-0 lg:mt-7">
                      <span className="text-[10.5px] leading-[12px] font-heading font-semibold uppercase tracking-[0.05em] text-neutral-500 select-none">
                        Representation
                      </span>
                      <div className="flex flex-col gap-1 text-[15.6px] leading-[22px] font-main text-neutral-800">
                        <a
                          href="mailto:holly@alfredofilms.com"
                          className="hover:text-neutral-500 transition-colors inline-block w-fit"
                        >
                          Alfredo (Canada)
                        </a>
                        <a
                          href="mailto:gui@immigrant.studio"
                          className="hover:text-neutral-500 transition-colors inline-block w-fit"
                        >
                          Immigrant (Benelux, Scandinavia &amp; Brazil)
                        </a>
                        <a
                          href="mailto:amanda@mistnoir.tv"
                          className="hover:text-neutral-500 transition-colors inline-block w-fit"
                        >
                          Mist Noir (UAE)
                        </a>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
