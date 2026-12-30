/**
 * @file CNB 组织用量看板 provider：把 API 数据能力接入 webview 视图与注册表
 * @module webview/cnb-usage
 * @details 纯数据获取与映射逻辑在 ./cnb-usage-api，本文件负责 provider 与视图注册。
 *          视图仅在 CNB 云原生开发环境（CNB=true 且存在 CNB_VSCODE_WEB_URL）中可用。
 */

import type { Registration } from '../shared/registration';
import { registerCustomViewProvider, type CustomViewProvider } from './registry';
import { CNB_USAGE_VIEW_ID, isCnbCloudDevEnv, loadCnbUsage, type CnbUsagePayload } from './cnb-usage-api';

export * from './cnb-usage-api';

/**
 * @brief 组织用量看板 provider
 * @class CnbUsageProvider
 * @implements {CustomViewProvider}
 */
export class CnbUsageProvider implements CustomViewProvider {
  /** @brief 对应 webview 侧 views/index.tsx 的登记键 */
  public readonly viewId = CNB_USAGE_VIEW_ID;
  /** @brief 标签页文案 */
  public readonly label = 'CNB Usage';
  /** @brief 标签图标名（webview-ui 的 codicon 图标表 key） */
  public readonly icon = 'usage';

  /** @brief 读取环境变量的来源（默认进程环境，测试可注入） */
  private readonly _env: NodeJS.ProcessEnv;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this._env = env;
  }

  /** @brief 仅在 CNB 云原生开发环境中展示该看板 */
  public isAvailable(): boolean {
    return isCnbCloudDevEnv(this._env);
  }

  /** @brief 拉取当前组织的最新用量数据 */
  public load(): Promise<CnbUsagePayload> {
    return loadCnbUsage({ env: this._env });
  }
}

/** @brief 全局单例：host.ts 的 requestViewList 与 requestCnbUsage 共用 */
export const cnbUsageProvider = new CnbUsageProvider();

/** @brief 注册标识（去重键 + 日志名） */
const REGISTRATION_ID = 'cnb-usage-view';

/**
 * @brief CNB 用量看板能力
 * @details 往自定义视图注册表挂上 provider：仅在 CNB 云原生开发环境可见，
 *          标签按钮由 host.ts 的 requestViewList 自动带上，webview 侧在 views/index.tsx 登记组件。
 */
export const cnbUsageViewRegistration: Registration = {
  id: REGISTRATION_ID,
  register() {
    registerCustomViewProvider(cnbUsageProvider);
    return REGISTRATION_ID;
  }
};
