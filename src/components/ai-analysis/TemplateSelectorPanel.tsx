import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Mic,
  PlaySquare,
  Sparkles,
  Video,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { AgentTemplate } from "../../types";
import { useI18n, localizeTemplateName, localizeTemplateDesc, localizeResourceLabel, localizeTemplateCategory } from "../../lib/i18n";
import { useAdaptiveLayout } from "../../lib/useAdaptiveLayout";

interface TemplateSelectorPanelProps {
  templates: AgentTemplate[];
  selectedTemplateId: string;
  pendingTemplateId?: string | null;
  isBusy?: boolean;
  onSelectTemplate: (template: AgentTemplate) => void;
  disabled?: boolean;
  categories?: string[];
  selectedCategory?: string;
  onSelectCategory?: (category: string) => void;
  categoryKey?: string;
}

const getTemplateIcon = (id: string) => {
  switch (id) {
    case "video-patrol":
      return <Video className="h-4 w-4 text-indigo-400" />;
    case "image-inspector":
      return <Camera className="h-4 w-4 text-amber-400" />;
    case "audio-diagnosis":
      return <Mic className="h-4 w-4 text-rose-400" />;
    default:
      return <PlaySquare className="h-4 w-4 text-blue-400" />;
  }
};

export const TemplateSelectorPanel: React.FC<TemplateSelectorPanelProps> = ({
  templates,
  selectedTemplateId,
  pendingTemplateId = null,
  isBusy = false,
  onSelectTemplate,
  disabled = false,
  categories = [],
  selectedCategory = "all",
  onSelectCategory,
  categoryKey = "all",
}) => {
  const { lang, tr } = useI18n();
  const { isDesktopLayout, isTouchPrimary, viewportWidth } = useAdaptiveLayout();

  // --- Desktop Web 原版轮播状态 ---
  const [currentIndex, setCurrentIndex] = useState(0);
  const itemsPerPage = viewportWidth < 640 ? 1 : viewportWidth < 1024 ? 2 : 3;
  const maxIndex = Math.max(0, templates.length - itemsPerPage);
  const didDragRef = useRef(false);

  useEffect(() => {
    setCurrentIndex(0);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ left: 0, behavior: "smooth" });
    }
  }, [categoryKey]);

  useEffect(() => {
    if (currentIndex > maxIndex) {
      setCurrentIndex(maxIndex);
    }
  }, [maxIndex, currentIndex]);

  // --- Pad / Compact 横向滚动条状态 ---
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const selectedIndex = Math.max(
    0,
    templates.findIndex((t) => t.id === selectedTemplateId),
  );
  const selectedTemplate = templates[selectedIndex] || templates[0];

  const updateScrollButtons = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    if (isDesktopLayout) return;
    updateScrollButtons();
    const el = scrollContainerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => updateScrollButtons());
    ro.observe(el);
    return () => ro.disconnect();
  }, [isDesktopLayout, templates.length, updateScrollButtons]);

  // ===================== 1. 桌面 Web 端：完整保留原版大卡片轮播方案 =====================
  if (isDesktopLayout) {
    const handlePrev = () => setCurrentIndex((prev) => Math.max(0, prev - 1));
    const handleNext = () => setCurrentIndex((prev) => Math.min(maxIndex, prev + 1));
    const scrollTo = (index: number) => setCurrentIndex(Math.min(maxIndex, Math.max(0, index)));
    const canPrev = currentIndex > 0;
    const canNext = currentIndex < maxIndex;
    const totalSteps = templates.length > itemsPerPage ? templates.length - itemsPerPage + 1 : 0;

    const onDragStart = () => {
      didDragRef.current = false;
    };

    const onDragEnd = (_event: any, info: { offset: { x: number } }) => {
      const threshold = 50;
      if (Math.abs(info.offset.x) > 12) {
        didDragRef.current = true;
      }
      if (info.offset.x < -threshold && canNext) {
        handleNext();
      } else if (info.offset.x > threshold && canPrev) {
        handlePrev();
      }
    };

    return (
      <div className="relative group/carousel w-full flex flex-col gap-3">
        {/* 轮播主体容器 */}
        <div className="relative overflow-hidden -mx-2 px-2 -my-4 py-4">
          <motion.div
            className="flex gap-4 cursor-grab active:cursor-grabbing"
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            animate={{
              x: `calc(-${currentIndex} * ((100% - ${(itemsPerPage - 1) * 16}px) / ${itemsPerPage} + 16px))`,
            }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
          >
            {templates.map((template, idx) => {
              const isSelected = template.id === selectedTemplateId;
              const isPending = template.id === pendingTemplateId;
              const resourceLibs = [
                ...template.videoLibraries,
                ...template.imageLibraries,
                ...template.audioLibraries,
              ];
              const displayName = localizeTemplateName(lang, template.id, template.name);
              const displayDesc = localizeTemplateDesc(lang, template.id, template.description);

              return (
                <motion.button
                  key={template.id}
                  type="button"
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: Math.min(idx * 0.03, 0.25) }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    if (didDragRef.current) {
                      didDragRef.current = false;
                      return;
                    }
                    if (!disabled) onSelectTemplate(template);
                  }}
                  style={{ width: `calc((100% - ${(itemsPerPage - 1) * 16}px) / ${itemsPerPage})` }}
                  className={`flex-shrink-0 group relative flex flex-col overflow-hidden rounded-2xl border p-4 text-left transition-all duration-300 ease-out min-h-[190px] cursor-pointer ${
                    isSelected
                      ? "border-blue-500 bg-gradient-to-b from-blue-950/20 to-slate-900/40 shadow-[0_0_25px_rgba(59,130,246,0.18)] ring-1 ring-blue-500/30"
                      : isPending
                        ? "border-amber-500/80 bg-gradient-to-b from-amber-950/20 to-slate-900/40 shadow-[0_0_25px_rgba(245,158,11,0.15)] ring-1 ring-amber-500/30"
                        : "border-slate-800/80 bg-slate-950/40 backdrop-blur-sm hover:border-slate-700/80 hover:bg-slate-900/60 hover:shadow-[0_12px_24px_-10px_rgba(0,0,0,0.6)]"
                  }`}
                >
                  {/* 选中/预约时的顶部发光细条 */}
                  {isSelected && (
                    <div className="absolute top-0 left-0 right-0 h-[3px] bg-gradient-to-r from-blue-500 via-sky-400 to-blue-600 shadow-[0_1px_8px_rgba(56,189,248,0.4)]" />
                  )}
                  {isPending && (
                    <div className="absolute top-0 left-0 right-0 h-[3px] bg-gradient-to-r from-amber-500 via-orange-400 to-amber-600 shadow-[0_1px_8px_rgba(245,158,11,0.4)]" />
                  )}

                  {/* 鼠标悬停光圈效果 */}
                  <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none">
                    <div className="absolute inset-[-1px] rounded-2xl bg-gradient-to-r from-blue-500/10 via-transparent to-blue-500/10" />
                    <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.06)_0%,transparent_70%)]" />
                  </div>

                  {/* 背景科技感装饰 */}
                  <div
                    className={`absolute -right-8 -top-8 h-20 w-20 rounded-full transition-all duration-700 ${
                      isSelected
                        ? "bg-blue-500/10 blur-2xl scale-125"
                        : isPending
                          ? "bg-amber-500/10 blur-2xl scale-125"
                          : "bg-transparent group-hover:bg-blue-500/5 group-hover:blur-xl"
                    }`}
                  />

                  <div className="relative z-10 h-full flex flex-col w-full">
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div
                          title={displayName}
                          className={`text-base font-bold transition-colors duration-300 line-clamp-1 ${
                            isSelected
                              ? "text-blue-400"
                              : isPending
                                ? "text-amber-400"
                                : "text-slate-100 group-hover:text-blue-400"
                          }`}
                        >
                          {displayName}
                        </div>
                        <p
                          className={`text-[11px] leading-relaxed transition-colors duration-300 line-clamp-2 h-8 ${
                            isSelected || isPending
                              ? "text-slate-300"
                              : "text-slate-500 group-hover:text-slate-400"
                          }`}
                        >
                          {displayDesc}
                        </p>
                      </div>

                      <div className="relative w-5 h-5 shrink-0">
                        <AnimatePresence>
                          {isSelected && (
                            <motion.div
                              initial={{ opacity: 0, scale: 0.5, rotate: -45 }}
                              animate={{ opacity: 1, scale: 1, rotate: 0 }}
                              exit={{ opacity: 0, scale: 0.5, rotate: 45 }}
                              className="absolute inset-0 flex h-5 w-5 items-center justify-center rounded-full bg-blue-500 text-white shadow-lg shadow-blue-500/30 shrink-0"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                            </motion.div>
                          )}
                          {isPending && (
                            <motion.div
                              initial={{ opacity: 0, scale: 0.5, rotate: -45 }}
                              animate={{ opacity: 1, scale: 1, rotate: 0 }}
                              exit={{ opacity: 0, scale: 0.5, rotate: 45 }}
                              className="absolute inset-0 flex h-5 w-5 items-center justify-center rounded-full bg-amber-500 text-white shadow-lg shadow-amber-500/30 shrink-0"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>

                    {/* 资源依赖库详情 */}
                    <div
                      className={`flex-1 space-y-2 border-t pt-3 transition-colors duration-300 ${
                        isSelected
                          ? "border-blue-500/20"
                          : isPending
                            ? "border-amber-500/20"
                            : "border-slate-800/50"
                      }`}
                    >
                      {resourceLibs.length > 0 && (
                        <div className="space-y-1.5">
                          <div
                            className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider transition-colors duration-300 ${
                              isSelected
                                ? "text-blue-400/80"
                                : isPending
                                  ? "text-amber-400/80"
                                  : "text-slate-500/70 group-hover:text-slate-400/80"
                            }`}
                          >
                            <PlaySquare
                              className={`h-3 w-3 transition-transform duration-300 ${
                                isSelected
                                  ? "text-blue-400"
                                  : isPending
                                    ? "text-amber-400"
                                    : "group-hover:scale-110"
                              }`}
                            />
                            {tr("资源依赖库", "Resource Libraries")}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {resourceLibs.slice(0, 3).map((lib) => (
                              <span
                                key={lib}
                                className={`rounded px-2 py-0.5 text-[10px] border transition-all duration-300 ${
                                  isSelected
                                    ? "border-blue-500/25 bg-blue-500/10 text-blue-300"
                                    : isPending
                                      ? "border-amber-500/25 bg-amber-500/10 text-amber-300"
                                      : "border-slate-800/50 bg-slate-900/30 text-slate-500 group-hover:border-slate-700/50 group-hover:text-slate-400"
                                }`}
                              >
                                {localizeResourceLabel(lang, lib)}
                              </span>
                            ))}
                            {resourceLibs.length > 3 && (
                              <span
                                className={`text-[10px] self-center transition-colors duration-300 ${
                                  isSelected
                                    ? "text-blue-400 font-bold"
                                    : isPending
                                      ? "text-amber-400 font-bold"
                                      : "text-slate-600 group-hover:text-slate-400"
                                }`}
                              >
                                +{resourceLibs.length - 3}
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 底部选择状态 */}
                    <div
                      className={`mt-3 flex items-center justify-end border-t pt-2.5 h-7 transition-colors duration-300 ${
                        isSelected
                          ? "border-blue-500/20"
                          : isPending
                            ? "border-amber-500/20"
                            : "border-slate-800/50"
                      }`}
                    >
                      {pendingTemplateId && isSelected ? (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-medium text-emerald-400 border border-emerald-500/20 shadow-[0_0_8px_rgba(52,211,153,0.1)] h-[18px]">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          {tr("当前分析结果", "Current Result")}
                        </span>
                      ) : pendingTemplateId && isPending ? (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-medium text-amber-400 border border-amber-500/20 shadow-[0_0_8px_rgba(245,158,11,0.1)] h-[18px]">
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
                          {tr("下轮分析生效", "Next Round")}
                        </span>
                      ) : (
                        <div className="flex items-center gap-1.5 text-[10px] font-medium h-[18px]">
                          <span
                            className={`transition-colors duration-300 ${
                              isSelected
                                ? "text-blue-400 font-bold"
                                : isPending
                                  ? "text-amber-400 font-bold"
                                  : "text-slate-500 group-hover:text-slate-400"
                            }`}
                          >
                            {isSelected
                              ? tr("当前已选", "Selected")
                              : pendingTemplateId
                                ? tr("更换下轮模版", "Change Next")
                                : isBusy
                                  ? tr("预约下轮", "Queue Next")
                                  : tr("选择模板", "Select")}
                          </span>
                          <div
                            className={`h-1.5 w-1.5 rounded-full transition-all duration-300 ${
                              isSelected
                                ? "bg-blue-400 shadow-[0_0_8px_rgba(96,165,250,0.8)] animate-pulse"
                                : isPending
                                  ? "bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.8)] animate-pulse"
                                  : "bg-slate-700 group-hover:bg-blue-400"
                            }`}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </motion.button>
              );
            })}
          </motion.div>
        </div>

        {/* 左右悬浮翻页按钮 */}
        {templates.length > itemsPerPage && (
          <>
            <button
              type="button"
              onClick={handlePrev}
              disabled={!canPrev}
              className={`absolute left-0 top-[45%] -translate-y-1/2 z-20 h-9 w-9 flex items-center justify-center rounded-full bg-slate-900/90 border border-slate-800 text-slate-300 backdrop-blur-md transition-all duration-300 cursor-pointer ${
                canPrev ? "opacity-0 group-hover/carousel:opacity-100 translate-x-2" : "opacity-0 pointer-events-none"
              } hover:bg-blue-600 hover:text-white hover:border-blue-500 shadow-xl`}
            >
              <ChevronLeft className="h-4.5 w-4.5" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              disabled={!canNext}
              className={`absolute right-0 top-[45%] -translate-y-1/2 z-20 h-9 w-9 flex items-center justify-center rounded-full bg-slate-900/90 border border-slate-800 text-slate-300 backdrop-blur-md transition-all duration-300 cursor-pointer ${
                canNext ? "opacity-0 group-hover/carousel:opacity-100 -translate-x-2" : "opacity-0 pointer-events-none"
              } hover:bg-blue-600 hover:text-white hover:border-blue-500 shadow-xl`}
            >
              <ChevronRight className="h-4.5 w-4.5" />
            </button>
          </>
        )}

        {/* 底部圆点分页指示器 */}
        {templates.length > itemsPerPage && (
          <div className="flex justify-center items-center gap-2 mt-1">
            {Array.from({ length: totalSteps }).map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => scrollTo(i)}
                className={`h-1.5 transition-all duration-300 rounded-full cursor-pointer ${
                  currentIndex === i ? "w-5 bg-blue-500" : "w-1.5 bg-slate-800 hover:bg-slate-700"
                }`}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  // ===================== 2. Pad / Compact 端：紧凑横滑触控卡片方案 =====================
  const scrollByCards = (direction: -1 | 1) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const step = Math.max(220, Math.round(el.clientWidth * 0.68));
    el.scrollBy({ left: direction * step, behavior: "smooth" });
  };

  const handleSelectPad = (tmpl: AgentTemplate) => {
    if (disabled) return;
    onSelectTemplate(tmpl);
    const cardEl = cardRefs.current[tmpl.id];
    if (cardEl) {
      cardEl.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  };

  return (
    <div className="h-full w-full flex flex-col gap-2.5 overflow-hidden">
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
          <Sparkles className="h-4 w-4 text-blue-400 shrink-0" />
          <h2 className="text-xs font-bold tracking-wider text-slate-100 shrink-0">
            {tr("分析模版", "Templates")}
          </h2>
          {categories.length > 1 && onSelectCategory ? (
            <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide rounded-lg border border-slate-800/80 bg-slate-950/60 p-0.5 min-w-0">
              <button
                type="button"
                onClick={() => onSelectCategory("all")}
                className={`shrink-0 h-5 px-2 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                  selectedCategory === "all"
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {tr("全部", "All")}
              </button>
              {categories.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => onSelectCategory(cat)}
                    className={`shrink-0 h-5 px-2 rounded-md text-[10px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                      active
                        ? "bg-blue-600 text-white shadow-xs"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {localizeTemplateCategory(lang, cat)}
                  </button>
                );
              })}
            </div>
          ) : selectedTemplate ? (
            <span className="truncate rounded-md bg-blue-950/50 border border-blue-800/40 px-2 py-0.5 text-[10px] font-semibold text-blue-300">
              {tr("当前：", "Current: ")}
              {localizeTemplateName(lang, selectedTemplate.id, selectedTemplate.name)}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="hidden sm:inline text-[10px] text-slate-500">
            {isTouchPrimary ? tr("左右滑动点选", "Swipe to select") : tr("左右切换点选", "Scroll to select")}
          </span>
          <span className="bg-slate-950/60 px-2 py-0.5 rounded-full border border-slate-800/40 font-mono text-[10px] font-bold text-slate-400">
            <span className="text-blue-400">{selectedIndex + 1}</span>/{templates.length}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => scrollByCards(-1)}
              disabled={!canScrollLeft}
              className="h-6 w-6 rounded-md border border-slate-800 bg-slate-950/80 text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => scrollByCards(1)}
              disabled={!canScrollRight}
              className="h-6 w-6 rounded-md border border-slate-800 bg-slate-950/80 text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollContainerRef}
        onScroll={updateScrollButtons}
        className="flex-1 min-h-0 flex items-stretch gap-2.5 overflow-x-auto pb-1 custom-scrollbar snap-x snap-mandatory"
      >
        {templates.map((tmpl) => {
          const isSelected = tmpl.id === selectedTemplateId;
          const isPending = tmpl.id === pendingTemplateId;
          const rawResourceLabel =
            [...tmpl.videoLibraries, ...tmpl.imageLibraries, ...tmpl.audioLibraries][0] ||
            tmpl.tools[0] ||
            tr("多模态 Agent", "Multimodal Agent");
          const resourceLabel = localizeResourceLabel(lang, rawResourceLabel);
          const displayName = localizeTemplateName(lang, tmpl.id, tmpl.name);
          const displayDesc = localizeTemplateDesc(lang, tmpl.id, tmpl.description);

          return (
            <button
              key={tmpl.id}
              ref={(el) => {
                cardRefs.current[tmpl.id] = el;
              }}
              type="button"
              onClick={() => handleSelectPad(tmpl)}
              className={`snap-start shrink-0 w-[calc((100%-20px)/3)] min-w-[185px] max-w-[calc((100%-20px)/3)] h-full rounded-xl border p-3 text-left overflow-hidden transition-all active:scale-[0.98] flex flex-col justify-between items-stretch gap-1.5 cursor-pointer ${
                isSelected
                  ? "border-blue-500 bg-gradient-to-b from-blue-950/40 to-slate-900/60 shadow-[0_0_18px_rgba(59,130,246,0.22)] ring-1 ring-blue-500/30"
                  : isPending
                    ? "border-amber-500/80 bg-gradient-to-b from-amber-950/35 to-slate-900/60 shadow-[0_0_18px_rgba(245,158,11,0.22)] ring-1 ring-amber-500/30"
                    : "border-slate-800/80 bg-slate-950/50 hover:border-slate-700 hover:bg-slate-900/70"
              }`}
            >
              <div className="w-full min-w-0 space-y-1.5 overflow-hidden">
                <div className="w-full min-w-0 flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                    <span className="shrink-0">{getTemplateIcon(tmpl.id)}</span>
                    <span
                      title={displayName}
                      className={`block min-w-0 flex-1 text-[13px] font-bold truncate ${
                        isSelected
                          ? "text-blue-300"
                          : isPending
                            ? "text-amber-300"
                            : "text-slate-100"
                      }`}
                    >
                      {displayName}
                    </span>
                  </div>
                  {isSelected ? (
                    <CheckCircle2 className="h-4 w-4 text-blue-400 shrink-0" />
                  ) : isPending ? (
                    <Clock className="h-4 w-4 text-amber-400 shrink-0 animate-pulse" />
                  ) : null}
                </div>
                <p className="w-full text-[11px] text-slate-400 line-clamp-2 leading-relaxed break-words">
                  {displayDesc}
                </p>
              </div>

              <div
                className={`w-full min-w-0 flex items-center justify-between gap-2 pt-1 border-t ${
                  isSelected
                    ? "border-blue-500/20"
                    : isPending
                      ? "border-amber-500/25"
                      : "border-slate-800/60"
                }`}
              >
                <span
                  className={`min-w-0 flex-1 truncate text-[10px] px-2 py-0.5 rounded-md border ${
                    isSelected
                      ? "text-blue-300/90 bg-blue-500/10 border-blue-500/25"
                      : isPending
                        ? "text-amber-300/90 bg-amber-500/10 border-amber-500/25"
                        : "text-slate-400 bg-slate-900/80 border-slate-800/80"
                  }`}
                >
                  {resourceLabel}
                </span>

                {pendingTemplateId && isSelected ? (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400 border border-emerald-500/30 shrink-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    {tr("本轮运行中", "Running")}
                  </span>
                ) : isPending ? (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 border border-amber-500/35 shrink-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
                    {tr("下轮分析生效", "Next Round")}
                  </span>
                ) : (
                  <span
                    className={`text-[10px] font-bold shrink-0 ${
                      isSelected
                        ? "text-blue-400"
                        : isBusy
                          ? "text-amber-400/80"
                          : "text-slate-500"
                    }`}
                  >
                    {isSelected
                      ? tr("当前已选", "Selected")
                      : pendingTemplateId
                        ? tr("更换下轮模版", "Change Next")
                        : isBusy
                          ? tr("预约下轮", "Queue Next")
                          : tr("点选", "Select")}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
