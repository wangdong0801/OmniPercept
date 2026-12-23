export type QwenEnvKey = "mine" | "boss";

export interface QwenEnvPreset {
  env: QwenEnvKey;
  workspaceId: string;
  baseUrl: string;
  endpoint: string;
  apiKey: string;
}

const getEnvVar = (key: string, fallback = ""): string => {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const val = env?.[key];
  return typeof val === "string" && val.trim() ? val.trim() : fallback;
};

// 通义千问 (Qwen / DashScope) 云端环境预设（密钥统一由 .env.local 注入，禁止硬编码）
export const QWEN_ENV_PRESETS: Record<QwenEnvKey, QwenEnvPreset> = {
  boss: {
    env: "boss",
    workspaceId: "ws-t4w9zybkwmpgja5b",
    baseUrl: "https://ws-t4w9zybkwmpgja5b.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
    endpoint: "https://ws-t4w9zybkwmpgja5b.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions",
    apiKey: getEnvVar("VITE_APP_QWEN_BOSS_API_KEY") || getEnvVar("VITE_APP_QWEN_API_KEY"),
  },
  mine: {
    env: "mine",
    workspaceId: "llm-caf480svrgpyy5jj",
    baseUrl: "https://llm-caf480svrgpyy5jj.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
    endpoint: "https://llm-caf480svrgpyy5jj.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions",
    apiKey: getEnvVar("VITE_APP_QWEN_MINE_API_KEY") || getEnvVar("VITE_APP_QWEN_API_KEY"),
  },
};

const rawEnv = getEnvVar("VITE_APP_QWEN_ENV", "boss").toLowerCase();
export const CURRENT_QWEN_ENV: QwenEnvKey = rawEnv === "mine" ? "mine" : "boss";
export const ACTIVE_QWEN_CONFIG: QwenEnvPreset = QWEN_ENV_PRESETS[CURRENT_QWEN_ENV];

export interface ResolvedQwenRequestConfig {
  apiKey: string;
  baseUrl: string;
  endpoint: string;
  workspaceId?: string;
}

export const resolveQwenRequestConfig = (customApiKey?: string | null): ResolvedQwenRequestConfig => {
  const trimmedCustom = (customApiKey ?? "").trim();

  if (!trimmedCustom) {
    return {
      apiKey: ACTIVE_QWEN_CONFIG.apiKey,
      baseUrl: ACTIVE_QWEN_CONFIG.baseUrl,
      endpoint: ACTIVE_QWEN_CONFIG.endpoint,
      workspaceId: ACTIVE_QWEN_CONFIG.workspaceId,
    };
  }

  if (
    (QWEN_ENV_PRESETS.mine.apiKey && trimmedCustom === QWEN_ENV_PRESETS.mine.apiKey) ||
    trimmedCustom.startsWith("sk-ws-H.PIIYRYP.")
  ) {
    return {
      apiKey: trimmedCustom,
      baseUrl: QWEN_ENV_PRESETS.mine.baseUrl,
      endpoint: QWEN_ENV_PRESETS.mine.endpoint,
      workspaceId: QWEN_ENV_PRESETS.mine.workspaceId,
    };
  }

  if (
    (QWEN_ENV_PRESETS.boss.apiKey && trimmedCustom === QWEN_ENV_PRESETS.boss.apiKey) ||
    trimmedCustom.startsWith("sk-ws-H.EDYRHDL.")
  ) {
    return {
      apiKey: trimmedCustom,
      baseUrl: QWEN_ENV_PRESETS.boss.baseUrl,
      endpoint: QWEN_ENV_PRESETS.boss.endpoint,
      workspaceId: QWEN_ENV_PRESETS.boss.workspaceId,
    };
  }

  if (trimmedCustom.startsWith("sk-ws-")) {
    return {
      apiKey: trimmedCustom,
      baseUrl: ACTIVE_QWEN_CONFIG.baseUrl,
      endpoint: ACTIVE_QWEN_CONFIG.endpoint,
      workspaceId: ACTIVE_QWEN_CONFIG.workspaceId,
    };
  }

  return {
    apiKey: trimmedCustom,
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    endpoint: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
  };
};
