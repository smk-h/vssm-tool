import { useEffect, useState } from 'react';
import { vscode } from '@/lib/vscode-api';
import { useExtensionMessage } from '@/hooks/use-extension-message';
import type { CnbUsagePayload } from '@/lib/protocol';

/** @brief 看板数据与请求状态 */
interface CnbUsageState {
  /** @brief 成功返回的数据；加载中或失败时为 null */
  data: CnbUsagePayload | null;
  /** @brief 失败提示；成功时为 null */
  error: string | null;
  /** @brief 当前组织 slug（失败时由扩展侧一并回传） */
  organization: string;
  /** @brief 组织用量管理页地址（失败时也保留，便于用户直接跳转） */
  chargeUrl: string;
  /** @brief 是否正在请求 */
  loading: boolean;
}

/**
 * @brief 拉取当前组织的 CNB 配额与用量
 * @returns data / error / organization / chargeUrl / loading 以及 refresh 重新请求函数
 * @details 挂载时发送 requestCnbUsage，扩展侧拉取三个 CNB OpenAPI 后回推 cnbUsage；
 *          所有消息监听统一走 useExtensionMessage，组件不自行挂 window 监听。
 */
export function useCnbUsage() {
  const [state, setState] = useState<CnbUsageState>({
    data: null,
    error: null,
    organization: '',
    chargeUrl: '',
    loading: true
  });

  useExtensionMessage((message) => {
    if (message.type !== 'cnbUsage') {
      return;
    }
    if (message.ok) {
      setState({
        data: message.data,
        error: null,
        organization: message.data.organization,
        chargeUrl: message.data.chargeUrl,
        loading: false
      });
      return;
    }
    setState((prev) => ({
      ...prev,
      data: null,
      error: message.error,
      organization: message.organization,
      chargeUrl: message.chargeUrl,
      loading: false
    }));
  });

  useEffect(() => {
    vscode.postMessage({ type: 'requestCnbUsage' });
  }, []);

  /** @brief 重新请求：保留当前组织与页面地址，进入加载态并清空旧错误 */
  const refresh = () => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    vscode.postMessage({ type: 'requestCnbUsage' });
  };

  return { ...state, refresh };
}
