import type ExcelJS from "exceljs";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { AnalysisHistoryItem, ReviewStatus } from "../types";
import { resolvePublicAssetUrl } from "../lib/assetUrl";

export interface ExportXlsxOptions {
  filenamePrefix?: string;
  maxImagesPerRow?: number;
  onProgress?: (current: number, total: number, message: string) => void;
}

export interface ExportXlsxResult {
  fileName: string;
  platform: "web" | "native";
  count: number;
  savedPath?: string;
  shared?: boolean;
}

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  pending: "待复核",
  confirmed: "已确认",
  false_positive: "误报",
  resolved: "已整改",
};

function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function buildFileTimestamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 8192;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * 将任意 DataURL / Blob URL / 图片地址通过 Canvas 归一化为标准 JPEG Base64，
 * 避免 ExcelJS 不支持 WebP 或大图 OOM 的问题，并返回原始宽高以保持比例。
 */
async function normalizeImageToJpeg(
  imageSrc: string,
  maxSide = 1280
): Promise<{ base64: string; width: number; height: number } | null> {
  if (!imageSrc || typeof document === "undefined") return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(null);
          return;
        }
        const scale = Math.min(1, maxSide / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        // 填充白底，防止透明 PNG 转 JPEG 变黑
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        const commaIdx = dataUrl.indexOf(",");
        const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        resolve({ base64, width: targetW, height: targetH });
      } catch (err) {
        console.warn("[exportHistoryExcel] 图片转码失败:", err);
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = resolvePublicAssetUrl(imageSrc);
  });
}

function fitIntoBox(width: number, height: number, maxW: number, maxH: number) {
  const ratio = Math.min(maxW / width, maxH / height);
  return {
    width: Math.max(20, Math.round(width * ratio)),
    height: Math.max(20, Math.round(height * ratio)),
  };
}

function getEffectiveVerdictText(item: AnalysisHistoryItem): {
  label: string;
  tone: "danger" | "warning" | "success" | "neutral";
} {
  const s6 = item.result?.sixSData;
  if (s6) {
    const threshold = item.sixSThreshold ?? s6.threshold ?? 60;
    const isFail = s6.disorderScore >= threshold;
    return isFail
      ? { label: "不合格", tone: "danger" }
      : { label: "合格", tone: "success" };
  }
  const risk = item.result?.riskLevel;
  if (risk === "高") return { label: "高风险", tone: "danger" };
  if (risk === "中") return { label: "中风险", tone: "warning" };
  if (risk === "低") return { label: "低风险", tone: "success" };
  return { label: "已完成", tone: "neutral" };
}

/**
 * 导出分析历史记录为带内嵌现场原图的标准 .xlsx 台账，自动适配 Web 下载与 Android APK 保存/分享
 */
export async function exportHistoryToXlsx(
  records: AnalysisHistoryItem[],
  options: ExportXlsxOptions = {}
): Promise<ExportXlsxResult> {
  if (!records || records.length === 0) {
    throw new Error("没有可导出的分析记录");
  }

  const maxImagesPerRow = Math.max(1, Math.min(4, options.maxImagesPerRow ?? 3));
  const onProgress = options.onProgress;

  onProgress?.(0, records.length, "正在初始化 Excel 引擎...");

  const excelMod: any = await import("exceljs");
  const ExcelRuntime =
    excelMod?.Workbook
      ? excelMod
      : excelMod?.default?.Workbook
        ? excelMod.default
        : (globalThis as any).ExcelJS;

  if (!ExcelRuntime?.Workbook) {
    throw new Error("ExcelJS 导出引擎加载失败，请刷新后重试");
  }

  const workbook: ExcelJS.Workbook = new ExcelRuntime.Workbook();
  workbook.creator = "ULTRONBOT SYSTEM";
  workbook.created = new Date();
  workbook.modified = new Date();

  const sheet = workbook.addWorksheet("AI分析历史归档", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  // 根据本次导出记录中最多包含的图片数动态规划图片列（至少 1 列“现场主图”）
  const maxCaptureCount = Math.max(
    1,
    Math.min(
      maxImagesPerRow,
      ...records.map((r) => (r.captures?.length || 0))
    )
  );

  // 实际取记录最大图片数（与 maxImagesPerRow 取较小值）
  const actualMaxImages = Math.max(
    1,
    Math.min(
      maxImagesPerRow,
      records.reduce((max, r) => Math.max(max, r.captures?.length || 0), 0)
    )
  );
  void maxCaptureCount;

  const baseColumns: Partial<ExcelJS.Column>[] = [
    { header: "序号", key: "index", width: 7 },
    { header: "分析时间", key: "time", width: 20 },
    { header: "分析模式", key: "mode", width: 11 },
    { header: "分析模板", key: "template", width: 26 },
    { header: "推理模型", key: "model", width: 18 },
    { header: "判定/风险", key: "verdict", width: 13 },
    { header: "偏离度/分级", key: "score", width: 19 },
    { header: "不符合项", key: "clause", width: 26 },
    { header: "问题记录 / 分析摘要", key: "summary", width: 38 },
    { header: "判断依据", key: "basis", width: 36 },
    { header: "整改建议", key: "recommendations", width: 34 },
    { header: "复核状态", key: "reviewStatus", width: 12 },
    { header: "复核备注", key: "reviewNote", width: 24 },
  ];

  const firstImageColIndex = baseColumns.length; // 0-based
  for (let i = 0; i < actualMaxImages; i++) {
    baseColumns.push({
      header: i === 0 ? "现场主图" : `现场附图 ${i + 1}`,
      key: `img_${i}`,
      width: 27,
    });
  }
  baseColumns.push({ header: "素材统计", key: "mediaSummary", width: 18 });

  sheet.columns = baseColumns;

  // 表头样式
  const headerRow = sheet.getRow(1);
  headerRow.height = 30;
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF1E293B" },
    };
    cell.font = {
      name: "Microsoft YaHei",
      size: 10,
      bold: true,
      color: { argb: "FFFFFFFF" },
    };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FF334155" } },
      bottom: { style: "medium", color: { argb: "FF3B82F6" } },
      left: { style: "thin", color: { argb: "FF334155" } },
      right: { style: "thin", color: { argb: "FF334155" } },
    };
  });

  // 逐行写入数据与内嵌图片
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    onProgress?.(i + 1, records.length, `正在处理第 ${i + 1}/${records.length} 条记录及现场图片...`);

    const s6 = rec.result?.sixSData;
    const verdictInfo = getEffectiveVerdictText(rec);
    const threshold = rec.sixSThreshold ?? s6?.threshold ?? 60;
    const isSixSFail = s6 ? s6.disorderScore >= threshold : false;

    const scoreText = s6 ? `${s6.disorderScore}% (${s6.gradeLabel})` : "-";
    const clauseText = s6
      ? isSixSFail
        ? s6.nonCompliantClause
        : "无不符合项"
      : "-";
    const summaryText = s6
      ? s6.issueRecord || rec.result?.summary || ""
      : [rec.result?.headline, rec.result?.summary].filter(Boolean).join("\n");
    const basisText = s6?.basisList?.length
      ? s6.basisList.map((b, idx) => `${idx + 1}. ${b}`).join("\n")
      : (rec.result?.matchedResources || []).join("、") || "-";
    const recText = rec.result?.recommendations?.length
      ? rec.result.recommendations.map((r, idx) => `${idx + 1}. ${r}`).join("\n")
      : "-";

    const reviewStatus: ReviewStatus = rec.reviewStatus || "pending";
    const captureCount = rec.captures?.length || 0;
    const videoCount = rec.videos?.length || 0;
    const audioCount = rec.audios?.length || 0;
    const extraImgNote = captureCount > actualMaxImages ? `（另有 ${captureCount - actualMaxImages} 张图未展开）` : "";
    const mediaParts = [
      captureCount > 0 ? `图 ${captureCount}` : "",
      videoCount > 0 ? `视频 ${videoCount}` : "",
      audioCount > 0 ? `音频 ${audioCount}` : "",
    ].filter(Boolean);
    const mediaSummaryText = (mediaParts.length > 0 ? mediaParts.join(" / ") : "无素材") + extraImgNote;

    const rowData: Record<string, string | number> = {
      index: i + 1,
      time: formatDateTime(rec.timestamp),
      mode: rec.mode === "realtime" ? "实时分析" : "离线分析",
      template: rec.templateName || rec.templateId,
      model: rec.modelName || "-",
      verdict: verdictInfo.label,
      score: scoreText,
      clause: clauseText,
      summary: summaryText,
      basis: basisText,
      recommendations: recText,
      reviewStatus: REVIEW_STATUS_LABELS[reviewStatus],
      reviewNote: rec.reviewNote || "-",
      mediaSummary: mediaSummaryText,
    };

    for (let imgIdx = 0; imgIdx < actualMaxImages; imgIdx++) {
      rowData[`img_${imgIdx}`] = captureCount === 0 && imgIdx === 0 ? "无现场图片" : "";
    }

    const row = sheet.addRow(rowData);
    const rowNumber = row.number; // 1-based

    // 先按内容估算合理行高，若有图片则保证最小 108pt
    const maxLineCount = Math.max(
      1,
      summaryText.split("\n").length,
      basisText.split("\n").length,
      recText.split("\n").length,
      Math.ceil(summaryText.length / 24),
      Math.ceil(basisText.length / 24)
    );
    const textHeight = Math.min(220, Math.max(28, maxLineCount * 16 + 10));
    row.height = captureCount > 0 ? Math.max(112, textHeight) : textHeight;

    const isEvenRow = i % 2 === 1;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = {
        name: "Microsoft YaHei",
        size: 9.5,
        color: { argb: "FF0F172A" },
      };
      cell.alignment = {
        vertical: "middle",
        horizontal:
          colNumber === 1 || colNumber === 2 || colNumber === 3 || colNumber === 5 || colNumber === 6 || colNumber === 7 || colNumber === 12
            ? "center"
            : "left",
        wrapText: true,
      };
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
      if (isEvenRow) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF8FAFC" },
        };
      }
    });

    // 判定列着色
    const verdictCell = row.getCell("verdict");
    if (verdictInfo.tone === "danger") {
      verdictCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEE2E2" } };
      verdictCell.font = { name: "Microsoft YaHei", size: 9.5, bold: true, color: { argb: "FFB91C1C" } };
    } else if (verdictInfo.tone === "warning") {
      verdictCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF3C7" } };
      verdictCell.font = { name: "Microsoft YaHei", size: 9.5, bold: true, color: { argb: "FFB45309" } };
    } else if (verdictInfo.tone === "success") {
      verdictCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDCFCE7" } };
      verdictCell.font = { name: "Microsoft YaHei", size: 9.5, bold: true, color: { argb: "FF15803D" } };
    }

    // 复核状态列着色
    const reviewCell = row.getCell("reviewStatus");
    if (reviewStatus === "resolved") {
      reviewCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDCFCE7" } };
      reviewCell.font = { name: "Microsoft YaHei", size: 9.5, bold: true, color: { argb: "FF15803D" } };
    } else if (reviewStatus === "confirmed") {
      reviewCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDBEAFE" } };
      reviewCell.font = { name: "Microsoft YaHei", size: 9.5, bold: true, color: { argb: "FF1D4ED8" } };
    } else if (reviewStatus === "false_positive") {
      reviewCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
      reviewCell.font = { name: "Microsoft YaHei", size: 9.5, bold: true, color: { argb: "FF475569" } };
    } else {
      reviewCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF9C3" } };
      reviewCell.font = { name: "Microsoft YaHei", size: 9.5, bold: true, color: { argb: "FFA16207" } };
    }

    // 嵌入现场原图（按比例缩放适应单元格区域）
    const imagesToEmbed = (rec.captures || []).slice(0, actualMaxImages);
    for (let imgIdx = 0; imgIdx < imagesToEmbed.length; imgIdx++) {
      const cap = imagesToEmbed[imgIdx];
      if (!cap?.image) continue;
      const normalized = await normalizeImageToJpeg(cap.image, 1280);
      if (!normalized) {
        row.getCell(`img_${imgIdx}`).value = "图片加载失败";
        continue;
      }
      const imageId = workbook.addImage({
        base64: normalized.base64,
        extension: "jpeg",
      });
      const fitted = fitIntoBox(normalized.width, normalized.height, 178, 132);
      sheet.addImage(imageId, {
        tl: {
          col: firstImageColIndex + imgIdx + 0.06,
          row: rowNumber - 1 + 0.08,
        },
        ext: {
          width: fitted.width,
          height: fitted.height,
        },
        editAs: "oneCell",
      });
    }
  }

  onProgress?.(records.length, records.length, "正在打包生成 .xlsx 文件...");

  const buffer = await workbook.xlsx.writeBuffer();
  const prefix = options.filenamePrefix || "AI分析历史归档";
  const fileName = `${prefix}_${buildFileTimestamp()}.xlsx`;

  // Android / iOS Capacitor 原生端：写入本地文档目录并呼起系统分享
  if (Capacitor.isNativePlatform()) {
    const base64Data = arrayBufferToBase64(buffer as ArrayBuffer);
    let writeResult: { uri: string } | null = null;
    let savedPath = "";

    try {
      const targetPath = `OmniPercept/${fileName}`;
      writeResult = await Filesystem.writeFile({
        path: targetPath,
        data: base64Data,
        directory: Directory.Documents,
        recursive: true,
      });
      savedPath = `Documents/${targetPath}`;
    } catch (docErr) {
      console.warn("[exportHistoryExcel] 写入 Documents 失败，回退 Cache:", docErr);
      writeResult = await Filesystem.writeFile({
        path: fileName,
        data: base64Data,
        directory: Directory.Cache,
        recursive: true,
      });
      savedPath = `Cache/${fileName}`;
    }

    let shared = false;
    if (writeResult?.uri) {
      try {
        await Share.share({
          title: fileName,
          text: `ULTRONBOT AI分析历史归档台账（共 ${records.length} 条记录）`,
          url: writeResult.uri,
          dialogTitle: "保存或分享分析归档 Excel",
        });
        shared = true;
      } catch (shareErr) {
        // 用户主动取消分享面板不视为失败，文件本身已写入本地
        console.info("[exportHistoryExcel] 系统分享面板已关闭:", shareErr);
      }
    }

    return {
      fileName,
      platform: "native",
      count: records.length,
      savedPath,
      shared,
    };
  }

  // Web 浏览器端：直接触发文件下载
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);

  return {
    fileName,
    platform: "web",
    count: records.length,
  };
}
