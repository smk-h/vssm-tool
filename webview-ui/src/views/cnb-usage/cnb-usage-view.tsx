import { Codicon } from '@/components/codicon';
import { IconButton } from '@/components/icon-button';
import { useCnbUsage } from '@/hooks/use-cnb-usage';
import type { CnbUsageCard, CnbUsageUnit } from '@/lib/protocol';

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

/** @brief 数值格式化：千分位 + 最多两位小数 */
function formatNumber(value: number): string {
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

/** @brief 按单位格式化额度/用量 */
function formatValue(value: number, unit: CnbUsageUnit): string {
  const text = formatNumber(value);
  return unit === 'credit' ? `${text} Credits` : `${text} 核时`;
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
 * @brief 渲染特权额度的到期时间
 * @details expire 为 null 表示永久有效；有具体时间时标注到期时间，已过期则追加「已过期」标记。
 */
function ExpireLine({ expire }: { expire: string | null }) {
  if (!expire) {
    return <p className="vssm-usage-expire">到期时间：永久有效</p>;
  }
  const expired = isExpired(expire);
  return (
    <p className={`vssm-usage-expire${expired ? ' is-expired' : ''}`}>
      到期时间：{formatTime(expire)}
      {expired && <span className="vssm-usage-expire-tag">已过期</span>}
    </p>
  );
}

/**
 * @brief 单张资源卡片
 * @details 本月无额度且无特权额度时直接展示「暂无配额」；
 *          否则展示本月额度 / 已用 / 剩余、使用进度条（含预冻结段）、免费额度与特权额度（含到期时间）。
 *          剩余额度会扣除预冻结；预冻结仅在大于 0 时显示。
 */
function UsageCard({ card }: { card: CnbUsageCard }) {
  const style = CARD_STYLES[card.id] ?? FALLBACK_CARD_STYLE;
  const { total, free, used, freeze } = card.monthly;
  // 防御性过滤：已过期的特权额度按无配额展示，不显示金额/说明/到期时间
  const privilege = card.privilege && !isExpired(card.privilege.expire) ? card.privilege : null;
  const empty = total <= 0 && privilege === null && freeze <= 0;
  const remaining = Math.max(total - used - freeze, 0);
  const usedPercent = total > 0 ? Math.min(100, Math.max(0, (used / total) * 100)) : 0;
  const freezePercent = total > 0 ? Math.min(100 - usedPercent, Math.max(0, (freeze / total) * 100)) : 0;
  const occupiedPercent = usedPercent + freezePercent;
  const high = occupiedPercent >= 90;
  const freeShare = total > 0 ? Math.min(100, Math.max(0, (free / total) * 100)) : 0;
  const privilegeShare = privilege && total > 0 ? (privilege.amount / total) * 100 : null;

  return (
    <article className={`vssm-usage-card${empty ? ' is-empty' : ''}`}>
      <header className="vssm-usage-card-head">
        <span className={`vssm-usage-card-icon ${style.tint}`}>
          <Codicon name={style.icon} />
        </span>
        <h3 className="vssm-usage-card-title">{card.label}</h3>
      </header>

      {empty ? (
        <p className="vssm-usage-empty">暂无配额</p>
      ) : (
        <>
          <div className="vssm-usage-stats">
            <div className="vssm-usage-stat">
              <span className="vssm-usage-stat-label">本月额度</span>
              <span className="vssm-usage-stat-value">{formatValue(total, card.unit)}</span>
            </div>
            <div className="vssm-usage-stat">
              <span className="vssm-usage-stat-label">已用</span>
              <span className="vssm-usage-stat-value">{formatValue(used, card.unit)}</span>
            </div>
            <div className="vssm-usage-stat">
              <span className="vssm-usage-stat-label">剩余</span>
              <span className="vssm-usage-stat-value">{formatValue(remaining, card.unit)}</span>
            </div>
          </div>

          <div
            className={`vssm-usage-bar${high ? ' is-high' : ''}`}
            role="progressbar"
            aria-label={`${card.label} 使用进度`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(occupiedPercent)}>
            <span className="vssm-usage-bar-fill" style={{ width: `${usedPercent}%` }} />
            {freezePercent > 0 && <span className="vssm-usage-bar-freeze" style={{ width: `${freezePercent}%` }} />}
          </div>

          <div className="vssm-usage-meta">
            <span title={`占本月总额度 ${freeShare.toFixed(1)}%`}>
              免费额度 {formatValue(free, card.unit)} · 占 {freeShare.toFixed(1)}%
            </span>
            <span>已用 {usedPercent.toFixed(1)}%</span>
          </div>

          {freeze > 0 && (
            <div className="vssm-usage-freeze" title="预冻结：in-flight 流水线/工作区预扣费，完成后结算为已用">
              <span className="vssm-usage-freeze-label">预冻结</span>
              <span className="vssm-usage-freeze-value">{formatValue(freeze, card.unit)}</span>
            </div>
          )}

          <div className="vssm-usage-privilege">
            {privilege ? (
              <>
                <div className="vssm-usage-privilege-row">
                  <span className="vssm-usage-privilege-label">特权额度</span>
                  <span className="vssm-usage-privilege-value">
                    {formatValue(privilege.amount, card.unit)}
                    {privilegeShare !== null && (
                      <span className="vssm-usage-share" title={`占本月总额度 ${privilegeShare.toFixed(1)}%`}>
                        占 {privilegeShare.toFixed(1)}%
                      </span>
                    )}
                  </span>
                </div>
                {privilege.description && <p className="vssm-usage-privilege-desc">{privilege.description}</p>}
                <ExpireLine expire={privilege.expire} />
              </>
            ) : (
              <p className="vssm-usage-privilege-empty">特权额度：暂无配额</p>
            )}
          </div>
        </>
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
            <UsageCard key={card.id} card={card} />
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
