/**
 * @file webview ⇄ 扩展 的消息协议
 * @module lib/protocol
 * @details 与扩展侧 src/webview/host.ts 的 _handleMessage / postMessageToWebview 逐项对齐。
 *          两个方向各一个联合类型——新增消息时只在这里加一个成员，两端即刻受类型约束，
 *          不再靠 `data.type === '...'` 字符串硬比对。
 *          扩展侧已实现下列全部消息；webview 侧目前用到 ready / sendMessage / requestViewList /
 *          requestExtensionInfo / requestFileIcons / requestSnapshot / requestCnbUsage，其余为已对齐的契约预留。
 */

/** @brief 导航栏一个视图入口（扩展侧 viewList 的下发项） */
export interface ViewListEntry {
  /** @brief 'chat'，或某个 provider 的 viewId */
  id: string;
  /** @brief 展示名（标签文案与顶栏标题） */
  label: string;
  /** @brief 图标名，对应 components/codicon.tsx 的图标表 key */
  icon?: string;
}

/** @brief 仓库信息（与扩展侧 extension-info.ts 的 RepositoryInfo 一致） */
export interface RepositoryInfo {
  /** @brief 可直接打开的 https 地址 */
  url: string;
  /** @brief 展示名（通常是 owner/repo，只显示用户名与仓库名） */
  label: string;
}

/**
 * @brief 欢迎页展示的扩展元信息
 * @details 字段与扩展侧 src/webview/extension-info.ts 的 ExtensionInfo 保持一致。
 */
export interface ExtensionInfo {
  /** @brief 插件展示名 */
  name: string;
  /** @brief 版本号（不含 v 前缀） */
  version: string;
  /** @brief 仓库信息；package.json 未声明 repository 时为 undefined */
  repository?: RepositoryInfo;
}

/**
 * @brief 打包内置的文件图标集
 * @details key 见扩展侧 src/webview/file-icons.ts 的 FILE_ICON_FILES；
 *          值是 webview 可访问的 SVG 地址。图标不随用户的图标主题/配色主题变化。
 */
export type FileIconSet = Record<string, string>;

/**
 * @brief 树节点快照（扩展侧 SnapshottableProvider.getSnapshot() 的产物）
 * @details 与扩展侧 src/webview/registry.ts 的 SnapNode 逐字段对齐。
 */
export interface SnapNode {
  /** @brief 一次快照内唯一且稳定，供点击回传定位 */
  id: string;
  label: string;
  description?: string;
  /**
   * @brief 节点对应的文件系统绝对路径（可选）
   * @details 悬停气泡用它展示完整路径（与资源管理器一致）；
   *          扩展侧未提供时省略，webview 回退显示 label。
   */
  path?: string;
  /** @brief 归一化图标 key，webview 侧自行映射 */
  icon?: string;
  collapsibleState: 'none' | 'collapsed' | 'expanded';
  children?: SnapNode[];
  /** @brief 点击节点要执行的动作，webview 原样回传给扩展侧 executeCommand */
  command?: { command: string; args?: unknown[] };
}

/** @brief 树节点右键菜单的动作（扩展侧 nodeContextMenu 处理） */
export type NodeContextAction = 'reveal' | 'copyPath' | 'rename';

/** @brief CNB 用量卡片数值单位：credit 或核时 */
export type CnbUsageUnit = 'credit' | 'coreHour';

/** @brief 单张用量卡片的月度额度与用量（已换算到展示单位） */
export interface CnbUsageMonthly {
  total: number;
  free: number;
  used: number;
  /** @brief 预冻结用量（in-flight 预扣费） */
  freeze: number;
}

/** @brief 特权额度（仅当额度大于 0 时存在） */
export interface CnbUsagePrivilege {
  amount: number;
  description: string;
  /** @brief ISO 到期时间；null 表示永久有效 */
  expire: string | null;
}

/** @brief 卡片原始单位数值（核秒或 milli_credit，与扩展侧 CnbUsageCardRaw 对齐） */
export interface CnbUsageCardRaw {
  free: number;
  used: number;
  freeze: number;
  /** @brief 生效中的特权配额原始量（无特权或已过期为 0） */
  privilegeAmount: number;
}

/** @brief 单张用量卡片（与扩展侧 src/webview/cnb-usage.ts 的 CnbUsageCard 对齐） */
export interface CnbUsageCard {
  id: string;
  label: string;
  unit: CnbUsageUnit;
  monthly: CnbUsageMonthly;
  /** @brief 原始单位数值（核秒或 milli_credit），用于精确分摊与百分比计算 */
  raw: CnbUsageCardRaw;
  privilege: CnbUsagePrivilege | null;
}

/** @brief CNB 组织用量看板数据（与扩展侧 src/webview/cnb-usage.ts 的 CnbUsagePayload 对齐） */
export interface CnbUsagePayload {
  organization: string;
  /** @brief 组织用量管理页面地址 */
  chargeUrl: string;
  /** @brief 数据抓取时间（ISO 字符串） */
  fetchedAt: string;
  cards: CnbUsageCard[];
}

/** @brief 页面 → 扩展 */
export type WebviewMessage =
  | { type: 'ready' }
  | { type: 'sendMessage'; value: string }
  | { type: 'requestViewList' }
  | { type: 'requestExtensionInfo' }
  | { type: 'requestFileIcons' }
  | { type: 'requestSnapshot'; viewId: string }
  | { type: 'nodeCommand'; command: string; args?: unknown[] }
  | {
      type: 'nodeContextMenu';
      viewId: string;
      nodeId: string;
      action: NodeContextAction;
      /** @brief rename 必填：行内编辑器提交的新名称（reveal 时省略） */
      name?: string;
    }
  | { type: 'refreshView'; viewId: string }
  | { type: 'requestCnbUsage' };

/** @brief 扩展 → 页面 */
export type ExtensionMessage =
  | { type: 'info'; value: string }
  | { type: 'reply'; value: string }
  | { type: 'viewList'; views: ViewListEntry[] }
  | ({ type: 'extensionInfo' } & ExtensionInfo)
  | { type: 'fileIcons'; icons: FileIconSet }
  | { type: 'snapshot'; viewId: string; tree: SnapNode[] }
  | { type: 'cnbUsage'; ok: true; data: CnbUsagePayload }
  | { type: 'cnbUsage'; ok: false; error: string; organization: string; chargeUrl: string };
