/**
 * @file CNB 用量看板的配额分摊、百分比与数值格式化纯函数（原始整数单位计算）
 * @module shared/cnb-usage-stats
 * @details 口径逐项对齐 CNB 官网「设置 - 用量管理」页前端实现（卡片分段 p3 组件与 formattedPacks 映射）：
 *          1. 官网全程在原始整数单位（CPU/GPU 为核秒 sec、Credit 为 milli_credit）上分配已用与预冻结，
 *             并在原始单位上计算百分比 A/d*100 与明细除法 m/g，只在最后一步 toFixed(2)；
 *             若先换算成核时/Credits 并保留小数再相加或相减，浮点误差会在 .xx5 舍入边界造成 0.01 的显示偏差。
 *          2. 百分比与进度条分子均为「已用 + 归属该段的预冻结」，分母为该段自身配额；
 *             分摊顺序为「先免费、后特权」：非末尾段已用封顶为自身配额，末尾段承接全部剩余已用（允许超额 >100%）；
 *             预冻结只分给「已用尚未占满配额」的段，且不超过该段剩余额度（配额已占满时该段不展示预冻结）。
 *          3. 明细数值格式：Credit 不带千分位逗号与单位后缀，核时带千分位逗号并在数值非 0.00 时附「核时」。
 *          本文件不依赖 Node / vscode / React，供扩展侧单测与 webview 视图共同引用。
 */

/** @brief 数值单位：credit（接口原始单位为 milli_credit）或 coreHour（接口原始单位为核秒 sec） */
export type CnbUsageStatsUnit = 'credit' | 'coreHour';

/** @brief milli_credit → credit 换算系数（与官网 N$ 一致） */
const MILLI_PER_CREDIT = 1000;
/** @brief 核秒 → 核时换算系数（与官网 g/D8 一致） */
const SECONDS_PER_HOUR = 3600;
/** @brief 按单位返回原始值 → 展示值的除数 */
function rawDivisor(unit: CnbUsageStatsUnit): number {
  return unit === 'credit' ? MILLI_PER_CREDIT : SECONDS_PER_HOUR;
}

/** @brief 已用与预冻结按配额段分摊后的结果（均为原始单位：核秒或 milli_credit） */
export interface CnbUsageAllocation {
  /** @brief 免费配额段已用（免费段存在时有效） */
  freeUsed: number;
  /** @brief 免费配额段分得的预冻结 */
  freeFreeze: number;
  /** @brief 特权配额段已用（特权段存在时有效，可能超过特权配额） */
  privilegeUsed: number;
  /** @brief 特权配额段分得的预冻结 */
  privilegeFreeze: number;
}

/** @brief 把原始接口数值归一化为非负有限数（负数/NaN 防御性归零） */
function toNonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(value, 0) : 0;
}

/**
 * @brief 把卡片总已用与总预冻结（原始单位）分摊到「免费配额」与「特权额度」两段
 * @param usedRaw 本月总已用原始量（核秒或 milli_credit）
 * @param freezeRaw 本月总预冻结原始量（核秒或 milli_credit）
 * @param freeRaw 免费配额原始量（核秒或 milli_credit，<=0 表示无免费配额段）
 * @param privilegeRaw 特权配额原始量（核秒或 milli_credit，null 或 <=0 表示无特权配额段）
 * @returns 两段在原始单位下的已用与预冻结（调用方仅在对应段存在时读取渲染）
 * @details 整数运算与官网 formattedPacks 循环逐项等价：
 *          非末尾段 x = min(u, E)，末尾段 x = u，u -= x；
 *          预冻结仅在 x < E 且剩余预冻结 > 0 时分配 min(i, E - x)，随后 i -= 分配量。
 */
export function allocateCnbUsage(
  usedRaw: number,
  freezeRaw: number,
  freeRaw: number,
  privilegeRaw: number | null
): CnbUsageAllocation {
  const safeUsed = toNonNegative(usedRaw);
  const safeFreeze = toNonNegative(freezeRaw);
  const safeFree = toNonNegative(freeRaw);
  const hasPrivilege = privilegeRaw !== null && privilegeRaw > 0;

  const freeUsed = safeFree > 0 ? (hasPrivilege ? Math.min(safeUsed, safeFree) : safeUsed) : 0;
  const freeFreeze = Math.min(safeFreeze, Math.max(safeFree - freeUsed, 0));

  if (!hasPrivilege || privilegeRaw === null) {
    return { freeUsed, freeFreeze, privilegeUsed: 0, privilegeFreeze: 0 };
  }

  const safePrivilege = toNonNegative(privilegeRaw);
  const privilegeUsed = Math.max(safeUsed - safeFree, 0);
  const remainingFreeze = Math.max(safeFreeze - freeFreeze, 0);
  const privilegeFreeCapacity = Math.max(safePrivilege - privilegeUsed, 0);
  const privilegeFreeze = privilegeUsed < safePrivilege ? Math.min(remainingFreeze, privilegeFreeCapacity) : 0;

  return { freeUsed, freeFreeze, privilegeUsed, privilegeFreeze };
}

/**
 * @brief 计算配额段展示用百分比字符串（原始单位整数参与计算，固定两位小数如 "66.25"）
 * @param usedRaw 归属该段的已用（原始单位）
 * @param freezeRaw 归属该段的预冻结（原始单位）
 * @param quotaRaw 该段自身配额（原始单位）
 * @returns 百分比数值字符串（未带 %）；配额 <=0 时按官网规则返回 "100.00" 或 "0.00"
 * @details 与官网 A=(c||0)+(C||0)、S=(A/d*100).toFixed(2) 完全相同的运算顺序，位级一致。
 */
export function calcCnbPercentText(usedRaw: number, freezeRaw: number, quotaRaw: number): string {
  const used = toNonNegative(usedRaw);
  const freeze = toNonNegative(freezeRaw);
  if (!(quotaRaw > 0)) {
    return used > 0 || freeze > 0 ? '100.00' : '0.00';
  }
  return (((used + freeze) / quotaRaw) * 100).toFixed(2);
}

/**
 * @brief 从原始单位格式化为明细数值部分（不含单位）：Credit 直接 /1000 后 toFixed(2)（无千分位），核时 /3600 后加千分位
 * @param valueRaw 原始单位数值（milli_credit 或核秒）
 * @param unit 单位类型
 * @returns 数值字符串（如 Credit "6666.00"，核时 "3,200.00"）
 * @details 对齐官网 Rr：Credit 走 m(e)=(e/1e3).toFixed(2)，核时走 w(g(e))（g 为 (e/3600).toFixed(2)，w 加千分位）。
 */
export function formatCnbAmount(valueRaw: number, unit: CnbUsageStatsUnit): string {
  const safe = toNonNegative(valueRaw);
  const fixed = (safe / rawDivisor(unit)).toFixed(2);
  return unit === 'credit' ? fixed : fixed.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * @brief 从原始单位格式化明细行中的「数值 + 单位」片段
 * @param valueRaw 原始单位数值（milli_credit 或核秒）
 * @param unit 单位类型
 * @returns 如 "3669.62"（Credit 无单位后缀）、"3,200.00 核时"、"0.00"（数值为 0.00 时省略单位）
 * @details 官网当格式化值为 "0.00" 时把单位置为空串，避免「已用 0.00 核时」中的冗余单位。
 */
export function formatCnbAmountWithUnit(valueRaw: number, unit: CnbUsageStatsUnit): string {
  const amountText = formatCnbAmount(valueRaw, unit);
  if (unit === 'credit' || amountText === '0.00') {
    return amountText;
  }
  return `${amountText} 核时`;
}
