import { AnalysisHistoryItem } from "../types";

// 快捷抽屉默认展示最近 10 条
export const MAX_HISTORY_LENGTH = 10;
// 完整历史归档库软上限（IndexedDB）
export const MAX_ARCHIVE_LENGTH = 500;

/**
 * 校验分析记录是否有效
 */
export const isValidHistoryItem = (item: Partial<AnalysisHistoryItem>): item is AnalysisHistoryItem => {
  if (!item) {
    console.warn("History item is null or undefined");
    return false;
  }

  // 必须包含的核心字段
  const hasCoreFields = !!(
    item.id &&
    item.timestamp &&
    item.templateId &&
    item.templateName &&
    item.mode &&
    item.trace &&
    item.result
  );

  if (!hasCoreFields) {
    console.warn("History item missing core fields:", {
      id: !!item.id,
      timestamp: !!item.timestamp,
      templateId: !!item.templateId,
      templateName: !!item.templateName,
      mode: !!item.mode,
      trace: !!item.trace,
      result: !!item.result,
    });
    return false;
  }

  // 进一步校验 trace 和 result 的内部结构
  const isTraceValid = !!(item.trace?.nodes && item.trace.nodes.length > 0);
  const isResultValid = !!(item.result?.headline && item.result.summary);

  if (!isTraceValid || !isResultValid) {
    console.warn("History item trace or result invalid:", { isTraceValid, isResultValid });
  }

  return isTraceValid && isResultValid;
};

/**
 * 添加新的分析记录到列表，支持自定义上限 (FIFO)
 */
export const addToHistory = (
  currentHistory: AnalysisHistoryItem[],
  newItem: AnalysisHistoryItem,
  maxLength: number = MAX_ARCHIVE_LENGTH
): AnalysisHistoryItem[] => {
  if (!isValidHistoryItem(newItem)) {
    console.error("Invalid analysis history item, skipping save.");
    return currentHistory;
  }

  // 避免重复添加 (通过 ID 校验)
  if (currentHistory.some((item) => item.id === newItem.id)) {
    return currentHistory;
  }

  const updatedHistory = [newItem, ...currentHistory];
  return updatedHistory.slice(0, maxLength);
};
