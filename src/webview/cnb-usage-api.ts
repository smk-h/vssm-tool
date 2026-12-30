/**
 * @file CNB 组织用量 API：读取当前组织的配额、用量与特权额度
 * @module webview/cnb-usage-api
 * @details 数据来自 CNB OpenAPI 的 3 个接口（与 cnb CLI 的 charge 模块一致）：
 *          - `/{slug}/-/charge/quota`          组织月度额度（total / free）
 *          - `/{slug}/-/charge/volume`         当月资源用量
 *          - `/{slug}/-/charge/special-amount` 特权额度及到期时间
 *          看板展示 AI Credits、云原生构建/开发 CPU、云原生构建/开发 GPU 五项卡片。
 *          视图仅在 CNB 云原生开发环境（CNB=true 且存在 CNB_VSCODE_WEB_URL）中可用。
 */

/** @brief 视图 id：webview 侧 views/index.tsx 的登记键，也是 requestCnbUsage 对应的视图 */
export const CNB_USAGE_VIEW_ID = 'vssm-tool-cnb-usage';

/** @brief 卡片数值单位：credit 或核时 */
export type CnbUsageUnit = 'credit' | 'coreHour';

/** @brief 一张卡片的月度额度与用量（已换算到展示单位） */
export interface CnbUsageMonthly {
  /** @brief 本月总额度（含免费、付费、特权额度） */
  total: number;
  /** @brief 其中的免费额度 */
  free: number;
  /** @brief 本月已用 */
  used: number;
  /** @brief 预冻结用量（in-flight 流水线/工作区预扣费，完成后结算为已用） */
  freeze: number;
}

/** @brief 特权额度（仅当额度大于 0 时存在） */
export interface CnbUsagePrivilege {
  /** @brief 特权额度数量 */
  amount: number;
  /** @brief 额度说明文案（如「Lighthouse专属特权」） */
  description: string;
  /** @brief ISO 到期时间；null 表示永久有效 */
  expire: string | null;
}

/** @brief 卡片原始单位数值（核秒或 milli_credit），供与官网一致的整数分摊、百分比与明细计算 */
export interface CnbUsageCardRaw {
  /** @brief 免费配额原始量（核秒或 milli_credit） */
  free: number;
  /** @brief 本月已用原始量（核秒或 milli_credit） */
  used: number;
  /** @brief 预冻结原始量（核秒或 milli_credit） */
  freeze: number;
  /** @brief 生效中的特权配额原始量（核秒或 milli_credit）；无特权或已过期时为 0 */
  privilegeAmount: number;
}

/** @brief 单张用量卡片数据 */
export interface CnbUsageCard {
  /** @brief 稳定 id（ai-credits / build-cpu / develop-cpu / build-gpu / develop-gpu） */
  id: string;
  /** @brief 展示名 */
  label: string;
  /** @brief 数值单位 */
  unit: CnbUsageUnit;
  /** @brief 月度额度与用量 */
  monthly: CnbUsageMonthly;
  /** @brief 原始单位数值（避免先换算再分摊造成的浮点舍入误差，与官网统计口径一致） */
  raw: CnbUsageCardRaw;
  /** @brief 特权额度；无特权额度时为 null（页面显示「暂无配额」） */
  privilege: CnbUsagePrivilege | null;
}

/** @brief 看板完整数据（与 webview-ui/src/lib/protocol.ts 的 CnbUsagePayload 对齐） */
export interface CnbUsagePayload {
  /** @brief 当前组织 slug */
  organization: string;
  /** @brief 组织用量管理页面地址 */
  chargeUrl: string;
  /** @brief 数据抓取时间（ISO 字符串） */
  fetchedAt: string;
  /** @brief 五项资源卡片 */
  cards: CnbUsageCard[];
}

/** @brief 查询接口所需的上下文（全部来自 CNB 注入的环境变量） */
export interface CnbUsageContext {
  /** @brief 当前仓库所属组织 slug */
  organization: string;
  /** @brief OpenAPI 根地址（如 https://api.cnb.cool） */
  apiEndpoint: string;
  /** @brief 组织用量管理页面地址 */
  chargeUrl: string;
  /** @brief 访问令牌 */
  token: string;
}

/** @brief CNB quota 接口响应中的单项额度 */
interface CnbQuotaBucket {
  total?: unknown;
  free?: unknown;
}

/** @brief GET /{slug}/-/charge/quota 的响应（仅列出看板关心的字段） */
export interface CnbQuotaResponse {
  ci_in_sec?: CnbQuotaBucket;
  dev_in_sec?: CnbQuotaBucket;
  ci_gpu_in_sec?: CnbQuotaBucket;
  dev_gpu_in_sec?: CnbQuotaBucket;
  credit_in_milli?: CnbQuotaBucket;
}

/** @brief GET /{slug}/-/charge/volume 的响应（仅列出看板关心的字段） */
export interface CnbVolumeResponse {
  ci_in_sec?: unknown;
  dev_in_sec?: unknown;
  ci_gpu_in_sec?: unknown;
  dev_gpu_in_sec?: unknown;
  credit_in_milli?: unknown;
  /** @brief 预冻结用量（in-flight 流水线预扣费），单位核秒 */
  freeze_ci_in_sec?: unknown;
  freeze_dev_in_sec?: unknown;
  freeze_ci_gpu_in_sec?: unknown;
  freeze_dev_gpu_in_sec?: unknown;
  /** @brief Credit 冻结用量，单位 milli_credit */
  freeze_credit_in_milli?: unknown;
}

/** @brief GET /{slug}/-/charge/special-amount 的响应（仅列出看板关心的字段） */
export interface CnbSpecialAmountResponse {
  compute_build_corehour?: unknown;
  compute_develop_corehour?: unknown;
  compute_build_gpu_corehour?: unknown;
  compute_develop_gpu_corehour?: unknown;
  credit?: unknown;
  compute_build_desc?: unknown;
  compute_develop_desc?: unknown;
  compute_build_gpu_desc?: unknown;
  compute_develop_gpu_desc?: unknown;
  credit_desc?: unknown;
  compute_build_expire?: unknown;
  compute_develop_expire?: unknown;
  compute_build_gpu_expire?: unknown;
  compute_develop_gpu_expire?: unknown;
  credit_expire?: unknown;
}

/** @brief 请求超时毫秒数 */
const CNB_USAGE_TIMEOUT_MS = 8000;

/** @brief milli_credit → credit 的换算系数（1000 milli_credits = 1 credit） */
const MILLI_PER_CREDIT = 1000;

/** @brief 核秒 → 核时的换算系数 */
const SECONDS_PER_HOUR = 3600;

/**
 * @brief 判断当前是否为 CNB 云原生开发环境
 * @param env 进程环境变量（测试可注入）
 * @returns CNB=true 且存在 CNB_VSCODE_WEB_URL 时为 true
 * @details 官方文档约定 CNB_VSCODE_WEB_URL 仅在声明 `services: vscode` 时存在，
 *          因此可用来区分云原生开发环境与普通云原生构建（CI）。
 */
export function isCnbCloudDevEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.CNB === 'true' && Boolean(env.CNB_VSCODE_WEB_URL);
}

/** @brief 去掉 URL 末尾多余的斜杠 */
function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

/**
 * @brief 从环境变量解析 CNB 用量查询上下文
 * @param env 进程环境变量（测试可注入）
 * @returns 组织 slug、OpenAPI 地址、组织用量管理地址与访问令牌
 * @details 组织优先取根组织 CNB_ROOT_SLUG（charge 接口查询的是根组织），
 *          其次取 CNB_GROUP_SLUG，最后回退到仓库 slug 的第一段。
 */
export function resolveCnbUsageContext(env: NodeJS.ProcessEnv = process.env): CnbUsageContext {
  const repoSlug = typeof env.CNB_REPO_SLUG === 'string' ? env.CNB_REPO_SLUG : '';
  const repoOrg = repoSlug.split('/')[0] ?? '';
  const rawOrganization = env.CNB_ROOT_SLUG || env.CNB_GROUP_SLUG || repoOrg || '';
  const organization = String(rawOrganization).replace(/^\/+|\/+$/g, '');
  const apiEndpoint = trimTrailingSlash(
    typeof env.CNB_API_ENDPOINT === 'string' && env.CNB_API_ENDPOINT ? env.CNB_API_ENDPOINT : 'https://api.cnb.cool'
  );
  const webEndpoint = trimTrailingSlash(
    (typeof env.CNB_WEB_ENDPOINT === 'string' && env.CNB_WEB_ENDPOINT) ||
      (env.CNB_WEB_PROTOCOL && env.CNB_WEB_HOST ? `${env.CNB_WEB_PROTOCOL}://${env.CNB_WEB_HOST}` : 'https://cnb.cool')
  );
  const chargeUrl = organization ? `${webEndpoint}/${organization}/-/settings/charge` : `${webEndpoint}/`;
  const token = typeof env.CNB_TOKEN === 'string' ? env.CNB_TOKEN : '';
  return { organization, apiEndpoint, chargeUrl, token };
}

/** @brief 安全读取数值字段，非数字按 0 处理 */
function toNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** @brief 四舍五入到指定小数位，避免单位换算后的浮点噪音 */
function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** @brief 把非空字符串归一化，否则返回空串 */
function toText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** @brief 判断 ISO 到期时间在给定时间点是否已过期（null / 非法时间视为未过期） */
function isExpiredAt(expire: string | null, nowMs: number): boolean {
  if (!expire) {
    return false;
  }
  const time = Date.parse(expire);
  return !Number.isNaN(time) && time <= nowMs;
}

/**
 * @brief 构造单张用量卡片
 * @param args 卡片 id / 展示名 / 单位 / 原始额度、用量、预冻结、特权字段 / 单位换算系数 / 当前时间戳
 * @returns 换算到展示单位后的卡片数据
 * @details 特权额度缺失、为 0 或已过期时 privilege 为 null（页面按暂无配额展示，不再显示到期时间）；
 *          未过期且 expire 为 null 表示永久有效。
 */
function buildCard(args: {
  id: string;
  label: string;
  unit: CnbUsageUnit;
  bucket: CnbQuotaBucket | undefined;
  usedRaw: unknown;
  freezeRaw: unknown;
  divisor: number;
  privilegeAmount: unknown;
  privilegeDesc: unknown;
  privilegeExpire: unknown;
  nowMs: number;
}): CnbUsageCard {
  const privilegeValue = toNumber(args.privilegeAmount);
  // 官网约定以 "9999" 开头的到期时间为永久有效哨兵值（!String(expire_at).startsWith('9999') 才不展示过期文案）
  const privilegeExpire =
    typeof args.privilegeExpire === 'string' && args.privilegeExpire && !args.privilegeExpire.startsWith('9999')
      ? args.privilegeExpire
      : null;
  const privilegeExpired = isExpiredAt(privilegeExpire, args.nowMs);
  const privilege: CnbUsagePrivilege | null =
    privilegeValue > 0 && !privilegeExpired
      ? {
          amount: round(privilegeValue),
          description: toText(args.privilegeDesc),
          expire: privilegeExpire
        }
      : null;

  return {
    id: args.id,
    label: args.label,
    unit: args.unit,
    monthly: {
      total: round(toNumber(args.bucket?.total) / args.divisor),
      free: round(toNumber(args.bucket?.free) / args.divisor),
      used: round(toNumber(args.usedRaw) / args.divisor),
      freeze: round(toNumber(args.freezeRaw) / args.divisor)
    },
    raw: {
      free: toNumber(args.bucket?.free),
      used: toNumber(args.usedRaw),
      freeze: toNumber(args.freezeRaw),
      // 特权接口给的是展示单位（Credits/核时），乘换算系数还原为整数原始单位（与官网 Or(size) 一致）
      privilegeAmount: privilege ? privilegeValue * args.divisor : 0
    },
    privilege
  };
}

/**
 * @brief 把三个接口的原始响应映射成看板数据（纯函数，便于单测）
 * @param quota 额度接口响应
 * @param volume 用量接口响应
 * @param specialAmount 特权额度接口响应
 * @param context 组织与页面地址
 * @param fetchedAt 抓取时间（ISO 字符串）
 * @returns 看板 payload，卡片顺序固定为 AI Credits、构建 CPU、开发 CPU、构建 GPU、开发 GPU
 */
export function buildCnbUsagePayload(
  quota: CnbQuotaResponse,
  volume: CnbVolumeResponse,
  specialAmount: CnbSpecialAmountResponse,
  context: Pick<CnbUsageContext, 'organization' | 'chargeUrl'>,
  fetchedAt: string = new Date().toISOString()
): CnbUsagePayload {
  const parsedFetchedAt = Date.parse(fetchedAt);
  const nowMs = Number.isNaN(parsedFetchedAt) ? Date.now() : parsedFetchedAt;
  const cards: CnbUsageCard[] = [
    buildCard({
      id: 'ai-credits',
      label: 'AI Credits',
      unit: 'credit',
      bucket: quota.credit_in_milli,
      usedRaw: volume.credit_in_milli,
      freezeRaw: volume.freeze_credit_in_milli,
      divisor: MILLI_PER_CREDIT,
      privilegeAmount: specialAmount.credit,
      privilegeDesc: specialAmount.credit_desc,
      privilegeExpire: specialAmount.credit_expire,
      nowMs
    }),
    buildCard({
      id: 'build-cpu',
      label: '云原生构建-CPU',
      unit: 'coreHour',
      bucket: quota.ci_in_sec,
      usedRaw: volume.ci_in_sec,
      freezeRaw: volume.freeze_ci_in_sec,
      divisor: SECONDS_PER_HOUR,
      privilegeAmount: specialAmount.compute_build_corehour,
      privilegeDesc: specialAmount.compute_build_desc,
      privilegeExpire: specialAmount.compute_build_expire,
      nowMs
    }),
    buildCard({
      id: 'develop-cpu',
      label: '云原生开发-CPU',
      unit: 'coreHour',
      bucket: quota.dev_in_sec,
      usedRaw: volume.dev_in_sec,
      freezeRaw: volume.freeze_dev_in_sec,
      divisor: SECONDS_PER_HOUR,
      privilegeAmount: specialAmount.compute_develop_corehour,
      privilegeDesc: specialAmount.compute_develop_desc,
      privilegeExpire: specialAmount.compute_develop_expire,
      nowMs
    }),
    buildCard({
      id: 'build-gpu',
      label: '云原生构建-GPU',
      unit: 'coreHour',
      bucket: quota.ci_gpu_in_sec,
      usedRaw: volume.ci_gpu_in_sec,
      freezeRaw: volume.freeze_ci_gpu_in_sec,
      divisor: SECONDS_PER_HOUR,
      privilegeAmount: specialAmount.compute_build_gpu_corehour,
      privilegeDesc: specialAmount.compute_build_gpu_desc,
      privilegeExpire: specialAmount.compute_build_gpu_expire,
      nowMs
    }),
    buildCard({
      id: 'develop-gpu',
      label: '云原生开发-GPU',
      unit: 'coreHour',
      bucket: quota.dev_gpu_in_sec,
      usedRaw: volume.dev_gpu_in_sec,
      freezeRaw: volume.freeze_dev_gpu_in_sec,
      divisor: SECONDS_PER_HOUR,
      privilegeAmount: specialAmount.compute_develop_gpu_corehour,
      privilegeDesc: specialAmount.compute_develop_gpu_desc,
      privilegeExpire: specialAmount.compute_develop_gpu_expire,
      nowMs
    })
  ];

  return {
    organization: context.organization,
    chargeUrl: context.chargeUrl,
    fetchedAt,
    cards
  };
}

/**
 * @brief 请求 CNB OpenAPI 并解析 JSON
 * @param url 完整请求地址
 * @param token CNB 访问令牌
 * @param fetchImpl fetch 实现（测试可注入）
 * @param timeoutMs 超时毫秒数
 * @returns 解析后的 JSON
 * @details 鉴权使用 Authorization: Bearer；401/403 转为权限提示，其余错误保留 HTTP 状态码。
 */
async function fetchCnbJson<T>(url: string, token: string, fetchImpl: typeof fetch, timeoutMs: number): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`请求 CNB 接口失败：${reason}`);
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error(`查询组织用量被拒绝（HTTP ${response.status}），当前令牌缺少 group-resource:r 权限或已过期`);
    }
    throw new Error(`查询组织用量失败（HTTP ${response.status}）`);
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new Error('CNB 接口返回的内容不是合法 JSON');
  }
}

/** @brief loadCnbUsage 可选参数（默认读取 process.env 与全局 fetch） */
export interface LoadCnbUsageOptions {
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => Date;
}

/**
 * @brief 拉取当前组织的配额、用量与特权额度
 * @param options 可注入环境变量 / fetch / 超时 / 时间（测试用）
 * @returns 看板 payload
 * @throws 缺少组织或 CNB_TOKEN、网络失败、接口返回非 2xx 或非法 JSON 时抛出带说明的 Error
 */
export async function loadCnbUsage(options: LoadCnbUsageOptions = {}): Promise<CnbUsagePayload> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? CNB_USAGE_TIMEOUT_MS;
  const context = resolveCnbUsageContext(env);

  if (!context.organization) {
    throw new Error('未检测到当前仓库所属的 CNB 组织（缺少 CNB_ROOT_SLUG / CNB_GROUP_SLUG）');
  }
  if (!context.token) {
    throw new Error('未检测到 CNB_TOKEN，无法查询组织配额与用量');
  }

  const baseUrl = `${context.apiEndpoint}/${context.organization}/-/charge`;
  const [quota, volume, specialAmount] = await Promise.all([
    fetchCnbJson<CnbQuotaResponse>(`${baseUrl}/quota`, context.token, fetchImpl, timeoutMs),
    fetchCnbJson<CnbVolumeResponse>(`${baseUrl}/volume`, context.token, fetchImpl, timeoutMs),
    fetchCnbJson<CnbSpecialAmountResponse>(`${baseUrl}/special-amount`, context.token, fetchImpl, timeoutMs)
  ]);

  const fetchedAt = (options.now?.() ?? new Date()).toISOString();
  return buildCnbUsagePayload(quota, volume, specialAmount, context, fetchedAt);
}
