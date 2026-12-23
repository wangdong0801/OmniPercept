import React, { useEffect, useState } from "react";
import { CheckCircle2, ShieldAlert, ShieldCheck, AlertTriangle, Layers, FileText } from "lucide-react";
import { AgentAnalysisResult } from "../../types";
import { SIX_S_GRADE_LEVELS, localizeSixSClauseText, localizeSixSClauseRef } from "../../lib/sixSStandards";
import { useI18n, localizeRiskLevel, getRiskLevelTier, localizeSixSGradeLabel } from "../../lib/i18n";

interface AnalysisResultDetailViewProps {
  templateId: string;
  result: AgentAnalysisResult | null;
  markdownResult?: string;
  initialSixSThreshold?: number;
  compact?: boolean;
}

export const AnalysisResultDetailView: React.FC<AnalysisResultDetailViewProps> = ({
  templateId,
  result,
  markdownResult,
  initialSixSThreshold,
  compact = false,
}) => {
  const { lang, tr } = useI18n();
  const defaultThreshold = initialSixSThreshold ?? result?.sixSData?.threshold ?? 60;
  const [sixSThreshold, setSixSThreshold] = useState<number>(defaultThreshold);

  useEffect(() => {
    setSixSThreshold(initialSixSThreshold ?? result?.sixSData?.threshold ?? 60);
  }, [initialSixSThreshold, result?.sixSData?.threshold, templateId]);

  if (!result && !markdownResult) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 text-center text-xs text-slate-500">
        {tr("该记录暂无结构化分析结论", "No structured analysis conclusion available")}
      </div>
    );
  }

  // 6S 专项三段式结构化结果（内容与顺序与工作台 AgentAnalysisPanel 保持 100% 一致）
  if (result?.sixSData) {
    const s6 = result.sixSData;
    const score = s6.disorderScore;
    const isFail = score >= sixSThreshold;
    const effectiveVerdict = isFail ? tr("不合格", "Fail") : tr("合格", "Pass");
    const effectiveClause = isFail ? localizeSixSClauseRef(s6.nonCompliantClause, lang) : tr("无不符合项", "None");
    const effectiveRecord = isFail
      ? s6.issueRecord
      : s6.verdict === "不合格"
        ? tr(
            `当前现场偏离度 ${score}% 低于所选阈值（${sixSThreshold}%），按当前尺度判定为合格（原检出参考：${s6.issueRecord}）`,
            `Site deviation (${score}%) is below threshold (${sixSThreshold}%), passing under current criteria (Reference: ${s6.issueRecord})`
          )
        : s6.issueRecord;
    const scoreBarColor =
      score >= 81
        ? "bg-red-500"
        : score >= 61
          ? "bg-orange-500"
          : score >= 41
            ? "bg-amber-400"
            : "bg-emerald-500";

    const cardPad = compact ? "p-2.5" : "p-3";
    const wrapGap = compact ? "space-y-2" : "space-y-3";

    return (
      <div className={wrapGap}>
        {/* ① 判断依据（对应《6S 现场检查标准清单》） */}
        <div className={`rounded-xl border border-slate-700/70 bg-slate-900/70 ${cardPad}`}>
          <div className="text-[11px] font-bold tracking-wider text-blue-400">
            {tr("① 判断依据（对应《6S 现场检查标准清单》）", "① Evaluation Basis (6S Inspection Checklist)")}
          </div>
          <ul className={`mt-1.5 ${compact ? "space-y-1" : "space-y-1.5"}`}>
            {s6.basisList.map((b, idx) => (
              <li
                key={idx}
                className={`${compact ? "text-[11.5px] leading-snug" : "text-xs leading-relaxed"} text-slate-200 flex items-start gap-1.5`}
              >
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />
                <span>{localizeSixSClauseText(b, lang)}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* ② 量化评估（现场偏离度 · 5级分阶） */}
        <div className={`rounded-xl border border-slate-700/70 bg-slate-900/70 ${cardPad}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold tracking-wider text-amber-400">
              {tr("② 量化评估（现场偏离度 · 5级分阶）", "② Quantitative Score (Deviation · 5 Grades)")}
            </span>
            <div className="flex items-center gap-1 text-[10px]">
              <span className="text-slate-400 mr-0.5">{tr("不合格阈值：", "Threshold:")}</span>
              {[
                { val: 40, label: tr("严格≥40%", "Strict ≥40%") },
                { val: 60, label: tr("标准≥60%", "Std ≥60%") },
                { val: 80, label: tr("高危≥80%", "High ≥80%") },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setSixSThreshold(opt.val)}
                  className={`rounded px-1.5 py-0.5 font-semibold cursor-pointer transition-colors ${
                    sixSThreshold === opt.val
                      ? "bg-amber-500/25 text-amber-300 border border-amber-400/50"
                      : "bg-slate-800 text-slate-400 border border-slate-700 hover:text-slate-200"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className={`${compact ? "mt-2" : "mt-2.5"} flex items-baseline gap-2.5 flex-wrap`}>
            <span className={`${compact ? "text-xl" : "text-2xl"} font-extrabold text-slate-100 leading-none`}>
              {score}%
            </span>
            <span className="rounded-md bg-slate-800 border border-slate-700 px-2 py-0.5 text-xs font-bold text-slate-200">
              {localizeSixSGradeLabel(lang, s6.gradeLevel, s6.gradeLabel)}
            </span>
            <span className="text-[11px] text-slate-400">
              {tr(`（当前阈值 ≥${sixSThreshold}% 判不合格）`, `(Fail if ≥${sixSThreshold}%)`)}
            </span>
          </div>

          {/* 5 档分段刻度条 + 阈值标线 */}
          <div className={`relative ${compact ? "mt-2" : "mt-2.5"}`}>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-300 ${scoreBarColor}`}
                style={{ width: `${Math.min(100, Math.max(2, score))}%` }}
              />
            </div>
            <div
              className="absolute -top-1 h-4 w-0.5 bg-red-400 shadow-[0_0_6px_rgba(248,113,113,0.9)]"
              style={{ left: `${sixSThreshold}%` }}
              title={tr(`不合格阈值：${sixSThreshold}%`, `Fail threshold: ${sixSThreshold}%`)}
            />
            <div className="mt-1.5 grid grid-cols-5 gap-1 text-center text-[9.5px]">
              {SIX_S_GRADE_LEVELS.map((lv) => (
                <div
                  key={lv.grade}
                  className={`rounded py-0.5 truncate ${
                    s6.gradeLevel === lv.grade
                      ? "bg-slate-800 text-slate-100 font-bold border border-slate-600"
                      : "text-slate-500"
                  }`}
                >
                  {lang === "en" ? `G${lv.grade} (${lv.range})` : `${lv.grade}级 (${lv.range})`}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ③ 判定结论 + 整改建议（compact 且不合格时左右并排展示，彻底消除纵向滚动） */}
        {compact && isFail && result.recommendations && result.recommendations.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-stretch">
            <div className="sm:col-span-7 rounded-xl border border-red-500/40 bg-red-950/20 p-2.5 flex flex-col justify-between">
              <div className="text-[11px] font-bold tracking-wider text-slate-300">
                {tr("③ 判定结论（6S 规范检查结果）", "③ Inspection Verdict (6S Result)")}
              </div>
              <div className="mt-1.5 space-y-1 text-[11.5px]">
                <div className="flex items-center gap-1.5">
                  <span className="w-[4.5rem] shrink-0 whitespace-nowrap text-slate-400">{tr("检查结果：", "Verdict:")}</span>
                  <span className="rounded-md px-2 py-0.5 text-xs font-extrabold bg-red-500/20 text-red-300 border border-red-500/40">
                    {effectiveVerdict}
                  </span>
                </div>
                <div className="flex items-start gap-1.5">
                  <span className="w-[4.5rem] shrink-0 whitespace-nowrap text-slate-400">{tr("不符合项：", "Violation:")}</span>
                  <span className="font-semibold text-slate-100 leading-snug">{effectiveClause}</span>
                </div>
                <div className="flex items-start gap-1.5">
                  <span className="w-[4.5rem] shrink-0 whitespace-nowrap text-slate-400">{tr("问题记录：", "Details:")}</span>
                  <span className="text-slate-200 leading-snug">{effectiveRecord}</span>
                </div>
              </div>
            </div>

            <div className="sm:col-span-5 rounded-xl border border-slate-800 bg-slate-900/50 p-2.5 flex flex-col">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-blue-400">{tr("整改建议", "Corrective Actions")}</div>
              <ul className="mt-1.5 space-y-1 flex-1">
                {result.recommendations.slice(0, 3).map((rec, i) => (
                  <li key={i} className="flex items-start gap-1.5 text-[11px] text-slate-300 leading-snug">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-blue-500" />
                    <span>{rec}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <>
            {/* ③ 判定结论（6S 规范检查结果） */}
            <div
              className={`rounded-xl border ${cardPad} ${
                isFail
                  ? "border-red-500/40 bg-red-950/20"
                  : "border-emerald-500/40 bg-emerald-950/20"
              }`}
            >
              <div className="text-[11px] font-bold tracking-wider text-slate-300">
                {tr("③ 判定结论（6S 规范检查结果）", "③ Inspection Verdict (6S Result)")}
              </div>
              <div className={`mt-1.5 ${compact ? "space-y-1 text-[11.5px]" : "space-y-1.5 text-xs"}`}>
                <div className="flex items-center gap-1.5">
                  <span className="w-[4.5rem] shrink-0 whitespace-nowrap text-slate-400">{tr("检查结果：", "Verdict:")}</span>
                  <span
                    className={`rounded-md px-2 py-0.5 text-xs font-extrabold ${
                      isFail
                        ? "bg-red-500/20 text-red-300 border border-red-500/40"
                        : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                    }`}
                  >
                    {effectiveVerdict}
                  </span>
                </div>
                <div className="flex items-start gap-1.5">
                  <span className="w-[4.5rem] shrink-0 whitespace-nowrap text-slate-400">{tr("不符合项：", "Violation:")}</span>
                  <span className="font-semibold text-slate-100 leading-snug">{effectiveClause}</span>
                </div>
                <div className="flex items-start gap-1.5">
                  <span className="w-[4.5rem] shrink-0 whitespace-nowrap text-slate-400">{tr("问题记录：", "Details:")}</span>
                  <span className="text-slate-200 leading-snug">{effectiveRecord}</span>
                </div>
              </div>
            </div>

            {/* 精简整改建议（非 compact 且不合格时展示，最多 3 条） */}
            {isFail && result.recommendations && result.recommendations.length > 0 && (
              <div className={`rounded-xl border border-slate-800 bg-slate-900/40 ${compact ? "px-2.5 py-2" : "px-3 py-2.5"}`}>
                <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">{tr("整改建议", "Corrective Actions")}</div>
                <ul className="mt-1 space-y-1">
                  {result.recommendations.slice(0, 3).map((rec, i) => (
                    <li key={i} className="flex items-start gap-1.5 text-[11px] text-slate-300 leading-snug">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-blue-500" />
                      <span>{rec}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  // 非 6S 通用分析结论（顺序与工作台一致：检测摘要 -> 综合说明 -> 匹配资源 -> 行动建议）
  const risk = result?.riskLevel || "低";
  const riskTier = getRiskLevelTier(risk);
  const riskStyle =
    riskTier === "high"
      ? {
          wrap: "border-red-500/40 bg-red-950/20",
          badge: "bg-red-500/20 text-red-300 border-red-500/40",
          Icon: ShieldAlert,
        }
      : riskTier === "medium"
        ? {
            wrap: "border-amber-500/40 bg-amber-950/20",
            badge: "bg-amber-500/20 text-amber-300 border-amber-500/40",
            Icon: AlertTriangle,
          }
        : {
            wrap: "border-emerald-500/40 bg-emerald-950/20",
            badge: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
            Icon: ShieldCheck,
          };
  const RiskIcon = riskStyle.Icon;
  const cardPad = compact ? "p-2.5" : "p-3.5";

  return (
    <div className={compact ? "space-y-2" : "space-y-3"}>
      {result && (
        <>
          <div className={`rounded-xl border ${cardPad} ${riskStyle.wrap}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-blue-400">
                {tr("检测摘要", "Inspection Summary")}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-bold ${riskStyle.badge}`}
              >
                <RiskIcon className="h-3 w-3" />
                {tr("风险等级：", "Risk Level: ")}{localizeRiskLevel(lang, risk)}
              </span>
            </div>
            <h4 className={`mt-1.5 ${compact ? "text-xs" : "text-sm"} font-bold text-slate-100 leading-snug`}>
              {result.headline}
            </h4>
            <p className={`mt-1 ${compact ? "text-[11px] leading-snug" : "text-xs leading-relaxed"} text-slate-300 whitespace-pre-wrap`}>
              {result.summary}
            </p>
          </div>

          {result.matchedResources && result.matchedResources.length > 0 && (
            <div className={`rounded-xl border border-slate-800 bg-slate-900/60 ${cardPad}`}>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-blue-400" />
                {tr("关联知识与匹配资源", "Knowledge & Matched Resources")}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {result.matchedResources.map((res, idx) => (
                  <span
                    key={idx}
                    className="rounded-md border border-slate-700/80 bg-slate-950/70 px-2 py-0.5 text-[10.5px] font-medium text-slate-200"
                  >
                    {res}
                  </span>
                ))}
              </div>
            </div>
          )}

          {result.recommendations && result.recommendations.length > 0 && (
            <div className={`rounded-xl border border-slate-800 bg-slate-900/60 ${cardPad}`}>
              <div className="text-[11px] font-bold uppercase tracking-wider text-blue-400">
                {tr("建议措施", "Recommendations")}
              </div>
              <ul className="mt-1.5 space-y-1">
                {result.recommendations.map((rec, idx) => (
                  <li key={idx} className="flex items-start gap-1.5 text-[11px] text-slate-300 leading-snug">
                    <CheckCircle2 className="h-3.5 w-3.5 text-blue-400 shrink-0 mt-0.5" />
                    <span>{rec}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {markdownResult && (
        <div className={`rounded-xl border border-slate-800 bg-slate-900/50 ${cardPad}`}>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5 mb-1.5">
            <FileText className="h-3.5 w-3.5 text-blue-400" />
            {tr("详细研判报告原文", "Detailed Report")}
          </div>
          <div className="text-[11px] text-slate-200 leading-snug whitespace-pre-wrap font-sans">
            {markdownResult}
          </div>
        </div>
      )}
    </div>
  );
};
