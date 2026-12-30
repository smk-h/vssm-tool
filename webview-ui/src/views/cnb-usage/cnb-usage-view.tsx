import { Codicon } from '@/components/codicon';
import { IconButton } from '@/components/icon-button';
import { useCnbUsage } from '@/hooks/use-cnb-usage';
import type { CnbUsageCard, CnbUsageUnit } from '@/lib/protocol';
import {
  allocateCnbUsage,
  calcCnbPercentText,
  formatCnbAmount,
  formatCnbAmountWithUnit
} from '../../../../src/shared/cnb-usage-stats';

/**
 * @brief CNB 用量看板的 viewId
 * @details 必须与扩展侧 src/webview/cnb-usage.ts 的 CNB_USAGE_VIEW_ID 一致。
 */
const VIEW_ID = 'vssm-tool-cnb-usage';

/** @brief 卡片 id → 图标与色相类；未登记的 id 回退 usage 图标与中性色 */
const CARD_STYLES: Record<string, { icon: string; tint: string }> = {
  'ai-credits': { icon: 'credit', tint: 'is-credits' },
  'build-cpu': { icon: 'cpu', tint: 'is-build-cpu' },
  'develop-cpu': { icon: 'cpu', tint: 'is-develop-cpu' },
  'build-gpu': { icon: 'gpu', tint: 'is-build-gpu' },
  'develop-gpu': { icon: 'gpu', tint: 'is-develop-gpu' }
};

/** @brief 未登记卡片 id 的兜底样式 */
const FALLBACK_CARD_STYLE = { icon: 'usage', tint: 'is-default' };

/**
 * @brief 卡片 id → CNB 官网「用量详情」子路由段
 * @details 取自官网前端 resourceToRoute 映射（d8w.* → fcq.*）：
 *          构建 CPU → events、开发 CPU → workspaces、构建 GPU → events_gpu、开发 GPU → workspaces_gpu、AI Credits → credit。
 */
const DETAIL_ROUTE_MAP: Record<string, string> = {
  'ai-credits': 'credit',
  'build-cpu': 'events',
  'develop-cpu': 'workspaces',
  'build-gpu': 'events_gpu',
  'develop-gpu': 'workspaces_gpu'
};

/**
 * @brief 拼接当前卡片对应的 CNB 官网「用量详情」完整地址
 * @details 官网格式为 `{base}/{org}/-/settings/charge/{子路由}?month=YYYY-MM`，
 *          month 按 Asia/Shanghai 时区取当前月份（UTC+8 无夏令时，加 8 小时后截取 ISO 前 7 位即可）。
 *          未登记的卡片 id 回退到组织用量总页 chargeUrl。
 */
function buildDetailUrl(chargeUrl: string, cardId: string): string {
  if (!chargeUrl) {
    return '';
  }
  const base = chargeUrl.replace(/\/+$/, '');
  const route = DETAIL_ROUTE_MAP[cardId];
  if (!route) {
    return base;
  }
  const month = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 7);
  return `${base}/${route}?month=${month}`;
}

/** @brief 把 ISO 时间格式化为本地时间字符串 */
function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
}

/** @brief 判断 ISO 时间是否已过期（null / 非法时间视为未过期） */
function isExpired(expire: string | null): boolean {
  if (!expire) {
    return false;
  }
  const time = Date.parse(expire);
  return !Number.isNaN(time) && time < Date.now();
}

/**
 * @brief 把 ISO 到期时间格式化为 YYYY-MM-DD（按 Asia/Shanghai 时区，与官网一致）
 * @details 官网用 dayjs(...).tz('Asia/Shanghai').format('YYYY-MM-DD')；
 *          UTC+8 无夏令时，加 8 小时后读 UTC 日期分量即可避免受客户端本地时区影响而差一天。
 */
function formatExpireDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso.slice(0, 10);
  }
  const shanghai = new Date(date.getTime() + 8 * 3600 * 1000);
  const year = shanghai.getUTCFullYear();
  const month = String(shanghai.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shanghai.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * @brief 渲染特权到期日期
 * @details expire 为 null 表示永久有效，与 CNB 官方一致不展示过期文案；
 *          有具体时间时在配额明细行右侧展示「过期于YYYY-MM-DD」。
 */
function ExpireDate({ expire }: { expire: string | null }) {
  if (!expire) {
    return null;
  }
  return (
    <span className={`vssm-usage-expire${isExpired(expire) ? ' is-expired' : ''}`}>
      过期于{formatExpireDate(expire)}
    </span>
  );
}

interface QuotaSectionProps {
  /** @brief 段标题（免费配额固定为「免费配额」，特权段取特权说明） */
  label: string;
  /** @brief 特权段标题使用彩虹渐变字 */
  isPrivilege?: boolean;
  /** @brief 归属该配额的已用量（原始单位：核秒或 milli_credit） */
  usedAmount: number;
  /** @brief 归属该配额的预冻结量（原始单位，大于 0 时才在明细中展示） */
  freezeAmount?: number;
  /** @brief 该段自身配额（原始单位） */
  quotaAmount: number;
  unit: CnbUsageUnit;
  /** @brief 仅特权段传入 ISO 到期时间；undefined 表示免费段不渲染到期信息 */
  expire?: string | null;
}

/**
 * @brief 单个配额分段（免费配额或一项特权配额），格式对齐 CNB 官方用量页
 * @details 首行左侧标题、右侧大号百分比（整数大、小数与 % 小），下方细进度条（四舍五入后 >=100% 显示红色）；
 *          百分比与进度条分子均计入该段预冻结；超额时百分比保留真实值，进度条宽度封顶 100%。
 *          末行展示「已用 x，预冻结 y / 月配额 z」（y 为 0 时不展示预冻结，z 格式化为 0.00 时不展示配额段），
 *          有到期时间的特权在右侧展示过期日期。
 */
function QuotaSection({
  label,
  isPrivilege = false,
  usedAmount,
  freezeAmount = 0,
  quotaAmount,
  unit,
  expire
}: QuotaSectionProps) {
  // 与官网一致用 toFixed(2) 后的字符串判断 >=100：99.999% 显示为 100.00% 时进度条同步变红
  const percentText = calcCnbPercentText(usedAmount, freezeAmount, quotaAmount);
  const percentValue = Number(percentText);
  // 拆成整数与小数两段，便于分别控制字号还原官方大号百分比
  const [intPart, fracPart] = percentText.split('.');
  const quotaText = formatCnbAmount(quotaAmount, unit);
  const barWidth = percentValue > 0 ? `max(3px, ${Math.min(100, percentValue)}%)` : '0%';

  return (
    <section className="vssm-usage-quota">
      <div className="vssm-usage-quota-head">
        <span className={`vssm-usage-quota-label${isPrivilege ? ' is-privilege' : ''}`}>{label}</span>
        <span className="vssm-usage-quota-percent">
          <span className="vssm-usage-quota-percent-int">{intPart}</span>
          <span className="vssm-usage-quota-percent-frac">.{fracPart}%</span>
        </span>
      </div>
      <div
        className={`vssm-usage-quota-bar${percentValue >= 100 ? ' is-full' : ''}`}
        role="progressbar"
        aria-label={`${label} 使用进度`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.max(0, Math.round(percentValue)))}>
        <span className="vssm-usage-quota-bar-fill" style={{ width: barWidth }} />
      </div>
      <div className="vssm-usage-quota-foot">
        <p className="vssm-usage-quota-detail">
          {`已用 ${formatCnbAmountWithUnit(usedAmount, unit)}`}
          {freezeAmount > 0 ? `，预冻结 ${formatCnbAmountWithUnit(freezeAmount, unit)}` : ''}
          {quotaText !== '0.00' ? ` / 月配额 ${formatCnbAmountWithUnit(quotaAmount, unit)}` : ''}
        </p>
        {expire !== undefined && <ExpireDate expire={expire} />}
      </div>
    </section>
  );
}

/**
 * @brief 单张资源卡片（对齐 CNB 官方用量卡片的分段格式）
 * @details 免费配额大于 0 时展示免费配额段，特权额度存在时展示特权段（标题取特权说明，无说明回退「特权额度」）；
 *          免费配额为 0 时只展示特权段（与官方 GPU 卡片一致）；两段都不存在时展示「暂无配额」（避免出现空白卡片）。
 */
function UsageCard({ card, chargeUrl }: { card: CnbUsageCard; chargeUrl: string }) {
  const style = CARD_STYLES[card.id] ?? FALLBACK_CARD_STYLE;
  // 统计与格式化全程用原始单位（核秒 / milli_credit），与官网一致避免浮点舍入误差
  const { free, used, freeze } = card.raw;
  // 防御性过滤：已过期的特权额度按无配额展示，不显示名称/配额/到期时间
  const privilege = card.privilege && !isExpired(card.privilege.expire) ? card.privilege : null;
  const privilegeRaw = privilege ? card.raw.privilegeAmount : null;
  const empty = free <= 0 && privilege === null;
  // 接口只给总已用与总预冻结，分摊规则与官网一致（含预冻结按段剩余额度封顶、末尾段承接超额已用）
  const { freeUsed, freeFreeze, privilegeUsed, privilegeFreeze } = allocateCnbUsage(used, freeze, free, privilegeRaw);
  // 每张卡链接到自己的用量详情子页（含类型子路由与月份），而不是统一的组织用量总页
  const detailUrl = buildDetailUrl(chargeUrl, card.id);

  return (
    <article className={`vssm-usage-card${empty ? ' is-empty' : ''}`}>
      <header className="vssm-usage-card-head">
        <span className={`vssm-usage-card-icon ${style.tint}`}>
          <Codicon name={style.icon} />
        </span>
        <h3 className="vssm-usage-card-title">{card.label}</h3>
        {detailUrl && (
          <a className="vssm-usage-detail-link" href={detailUrl} target="_blank" rel="noreferrer" title={detailUrl}>
            用量详情
          </a>
        )}
      </header>

      {empty ? (
        <p className="vssm-usage-empty">暂无配额</p>
      ) : (
        <div className="vssm-usage-quota-list">
          {free > 0 && (
            <QuotaSection
              label="免费配额"
              usedAmount={freeUsed}
              freezeAmount={freeFreeze}
              quotaAmount={free}
              unit={card.unit}
            />
          )}
          {privilege && privilegeRaw !== null && (
            <QuotaSection
              label={privilege.description || '特权额度'}
              isPrivilege
              usedAmount={privilegeUsed}
              freezeAmount={privilegeFreeze}
              quotaAmount={privilegeRaw}
              unit={card.unit}
              expire={privilege.expire}
            />
          )}
        </div>
      )}
    </article>
  );
}

/**
 * @brief CNB Usage 看板：展示当前组织的 AI Credits、构建/开发 CPU 与 GPU 配额和用量
 * @details 数据来自扩展侧 src/webview/cnb-usage.ts 拉取的 CNB OpenAPI；
 *          顶部提供刷新按钮与「组织用量管理」外链（点击由 VS Code 在系统浏览器打开）。
 */
export function CnbUsageView() {
  const { data, error, organization, chargeUrl, loading, refresh } = useCnbUsage();
  const org = data?.organization || organization;

  return (
    <div className="vssm-usage" data-view={VIEW_ID}>
      <header className="vssm-usage-header">
        <div className="vssm-usage-heading">
          <span className="vssm-usage-org">{org || 'CNB 组织'}</span>
          <span className="vssm-usage-updated">
            {data ? `更新于 ${formatTime(data.fetchedAt)}` : loading ? '正在获取…' : '获取失败'}
          </span>
        </div>
        <div className="vssm-usage-actions">
          <IconButton
            icon="refresh"
            label="刷新用量"
            className={loading ? 'is-refreshing' : undefined}
            onClick={loading ? undefined : refresh}
          />
          {chargeUrl && (
            <a className="vssm-usage-link" href={chargeUrl} target="_blank" rel="noreferrer" title={chargeUrl}>
              组织用量管理
            </a>
          )}
        </div>
      </header>

      {data ? (
        <div className="vssm-usage-grid">
          {data.cards.map((card) => (
            <UsageCard key={card.id} card={card} chargeUrl={data.chargeUrl || chargeUrl} />
          ))}
        </div>
      ) : error ? (
        <div className="vssm-usage-state">
          <p className="vssm-usage-error">{error}</p>
          <button type="button" className="vssm-btn" onClick={refresh}>
            重试
          </button>
        </div>
      ) : (
        <div className="vssm-usage-state">
          <p className="vssm-usage-loading">正在获取组织配额与用量…</p>
        </div>
      )}
    </div>
  );
}
