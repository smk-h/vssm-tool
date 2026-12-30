import * as assert from 'assert';
import {
  buildCnbUsagePayload,
  isCnbCloudDevEnv,
  loadCnbUsage,
  resolveCnbUsageContext,
  type CnbQuotaResponse,
  type CnbSpecialAmountResponse,
  type CnbVolumeResponse
} from '../webview/cnb-usage-api';

/**
 * @file CNB 用量看板纯逻辑测试：环境判断、上下文解析、响应映射与错误处理。
 * @details 只依赖 ./cnb-usage-api（无 vscode 运行时依赖），可用 vscode-test 或 mocha 直接运行。
 */

/** @brief 与当前组织真实数据结构一致的样例响应 */
const SAMPLE_QUOTA: CnbQuotaResponse = {
  ci_in_sec: { total: 12096000, free: 576000 },
  dev_in_sec: { total: 73756800, free: 5760000 },
  ci_gpu_in_sec: { total: 0, free: 0 },
  dev_gpu_in_sec: { total: 0, free: 0 },
  credit_in_milli: { total: 500000, free: 500000 }
};

const SAMPLE_VOLUME: CnbVolumeResponse = {
  ci_in_sec: 99023,
  dev_in_sec: 111853,
  ci_gpu_in_sec: 0,
  dev_gpu_in_sec: 0,
  credit_in_milli: 94020,
  freeze_ci_in_sec: 0,
  freeze_dev_in_sec: 57600,
  freeze_ci_gpu_in_sec: 0,
  freeze_dev_gpu_in_sec: 0,
  freeze_credit_in_milli: 1550
};

const SAMPLE_SPECIAL: CnbSpecialAmountResponse = {
  compute_build_corehour: 3200,
  compute_develop_corehour: 18888,
  compute_build_gpu_corehour: null,
  compute_develop_gpu_corehour: null,
  credit: 1024,
  compute_build_desc: '开源项目激励专属特权',
  compute_develop_desc: 'Lighthouse专属特权',
  compute_build_gpu_desc: '',
  compute_develop_gpu_desc: '',
  credit_desc: '天才程序节限时特权',
  compute_build_expire: null,
  compute_develop_expire: null,
  compute_build_gpu_expire: '2026-10-31T15:59:59Z',
  compute_develop_gpu_expire: '2026-10-31T15:59:59Z',
  credit_expire: '2026-10-31T15:59:59Z'
};

/** @brief 测试用 CNB 环境变量 */
function makeEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    CNB: 'true',
    CNB_VSCODE_WEB_URL: 'https://cnb.cool/sumu.k/docker-learning/-/workspace/vscode-web/demo/',
    CNB_API_ENDPOINT: 'https://api.cnb.cool',
    CNB_WEB_ENDPOINT: 'https://cnb.cool',
    CNB_ROOT_SLUG: 'sumu.k',
    CNB_REPO_SLUG: 'sumu.k/docker-learning',
    CNB_TOKEN: 'test-token',
    ...overrides
  };
}

suite('CNB 云原生开发环境判断', () => {
  test('CNB=true 且存在 CNB_VSCODE_WEB_URL 时判定为云原生开发环境', () => {
    assert.strictEqual(isCnbCloudDevEnv(makeEnv()), true);
  });

  test('缺少 CNB_VSCODE_WEB_URL 时不是云原生开发环境（普通构建）', () => {
    assert.strictEqual(isCnbCloudDevEnv(makeEnv({ CNB_VSCODE_WEB_URL: '' })), false);
    assert.strictEqual(isCnbCloudDevEnv({ CNB: 'true', CNB_REPO_SLUG: 'sumu.k/docker-learning' }), false);
  });

  test('CNB 不为 true 时即使有 web url 也不判定', () => {
    assert.strictEqual(isCnbCloudDevEnv(makeEnv({ CNB: 'false' })), false);
  });
});

suite('CNB 用量上下文解析', () => {
  test('解析组织、接口地址与组织用量管理页地址', () => {
    const context = resolveCnbUsageContext(makeEnv());

    assert.strictEqual(context.organization, 'sumu.k');
    assert.strictEqual(context.apiEndpoint, 'https://api.cnb.cool');
    assert.strictEqual(context.chargeUrl, 'https://cnb.cool/sumu.k/-/settings/charge');
    assert.strictEqual(context.token, 'test-token');
  });

  test('组织优先取 CNB_ROOT_SLUG，其次 CNB_GROUP_SLUG，最后回退仓库 slug', () => {
    assert.strictEqual(
      resolveCnbUsageContext(makeEnv({ CNB_ROOT_SLUG: 'root', CNB_GROUP_SLUG: 'group' })).organization,
      'root'
    );
    assert.strictEqual(
      resolveCnbUsageContext(makeEnv({ CNB_ROOT_SLUG: '', CNB_GROUP_SLUG: 'group' })).organization,
      'group'
    );
    assert.strictEqual(
      resolveCnbUsageContext(makeEnv({ CNB_ROOT_SLUG: '', CNB_GROUP_SLUG: '', CNB_REPO_SLUG: 'fallback/repo' }))
        .organization,
      'fallback'
    );
  });

  test('webEndpoint 缺省时回退协议+主机，接口地址去掉尾部斜杠', () => {
    const context = resolveCnbUsageContext(
      makeEnv({
        CNB_API_ENDPOINT: 'https://api.cnb.cool/',
        CNB_WEB_ENDPOINT: '',
        CNB_WEB_PROTOCOL: 'https',
        CNB_WEB_HOST: 'cnb.cool'
      })
    );

    assert.strictEqual(context.apiEndpoint, 'https://api.cnb.cool');
    assert.strictEqual(context.chargeUrl, 'https://cnb.cool/sumu.k/-/settings/charge');
  });
});

suite('CNB 用量响应映射', () => {
  test('输出固定顺序的五张卡片，并把核秒/milli_credit 换算为核时/Credits（含预冻结）', () => {
    const payload = buildCnbUsagePayload(
      SAMPLE_QUOTA,
      SAMPLE_VOLUME,
      SAMPLE_SPECIAL,
      { organization: 'sumu.k', chargeUrl: 'https://cnb.cool/sumu.k/-/settings/charge' },
      '2026-12-30T00:00:00.000Z'
    );

    assert.strictEqual(payload.organization, 'sumu.k');
    assert.strictEqual(payload.fetchedAt, '2026-12-30T00:00:00.000Z');
    assert.deepStrictEqual(
      payload.cards.map((card) => card.id),
      ['ai-credits', 'build-cpu', 'develop-cpu', 'build-gpu', 'develop-gpu']
    );

    const [credits, buildCpu, developCpu, buildGpu, developGpu] = payload.cards;
    assert.strictEqual(credits.label, 'AI Credits');
    assert.strictEqual(credits.unit, 'credit');
    assert.deepStrictEqual(credits.monthly, { total: 500, free: 500, used: 94.02, freeze: 1.55 });
    assert.strictEqual(credits.privilege, null, '已过期的限时特权额度不应展示（按暂无配额处理）');

    assert.strictEqual(buildCpu.label, '云原生构建-CPU');
    assert.strictEqual(buildCpu.unit, 'coreHour');
    assert.deepStrictEqual(buildCpu.monthly, { total: 3360, free: 160, used: 27.5064, freeze: 0 });
    assert.deepStrictEqual(buildCpu.privilege, {
      amount: 3200,
      description: '开源项目激励专属特权',
      expire: null
    });

    assert.strictEqual(developCpu.label, '云原生开发-CPU');
    assert.deepStrictEqual(developCpu.monthly, { total: 20488, free: 1600, used: 31.0703, freeze: 16 });
    assert.deepStrictEqual(developCpu.privilege, {
      amount: 18888,
      description: 'Lighthouse专属特权',
      expire: null
    });

    assert.strictEqual(buildGpu.label, '云原生构建-GPU');
    assert.deepStrictEqual(buildGpu.monthly, { total: 0, free: 0, used: 0, freeze: 0 });
    assert.strictEqual(buildGpu.privilege, null, '无特权额度时应为 null（页面展示暂无配额）');

    assert.strictEqual(developGpu.label, '云原生开发-GPU');
    assert.strictEqual(developGpu.privilege, null, '特权额度为 null 时不应因 expire 字段而误判为有配额');
  });

  test('五类资源均映射各自对应的预冻结字段（含开发 CPU 与 GPU）', () => {
    const volume: CnbVolumeResponse = {
      freeze_credit_in_milli: 2500,
      freeze_ci_in_sec: 3600,
      freeze_dev_in_sec: 1800,
      freeze_ci_gpu_in_sec: 7200,
      freeze_dev_gpu_in_sec: 900
    };
    const payload = buildCnbUsagePayload(SAMPLE_QUOTA, volume, SAMPLE_SPECIAL, {
      organization: 'sumu.k',
      chargeUrl: 'https://cnb.cool/sumu.k/-/settings/charge'
    });

    assert.deepStrictEqual(
      payload.cards.map((card) => card.monthly.freeze),
      [2.5, 1, 0.5, 2, 0.25],
      'AI Credits / 构建 CPU / 开发 CPU / 构建 GPU / 开发 GPU 应依次换算各自 freeze_* 字段'
    );
  });

  test('额外提供原始单位字段 raw（核秒 / milli_credit），特权展示单位乘以换算系数还原原始量', () => {
    const context = { organization: 'sumu.k', chargeUrl: 'https://cnb.cool/sumu.k/-/settings/charge' };
    // 到期后（样例特权 2026-10-31 到期）：credit 特权不计入 raw.privilegeAmount
    const afterExpire = buildCnbUsagePayload(
      SAMPLE_QUOTA,
      SAMPLE_VOLUME,
      SAMPLE_SPECIAL,
      context,
      '2026-12-30T00:00:00.000Z'
    );
    assert.deepStrictEqual(afterExpire.cards[0].raw, { free: 500000, used: 94020, freeze: 1550, privilegeAmount: 0 });
    assert.deepStrictEqual(afterExpire.cards[1].raw, {
      free: 576000,
      used: 99023,
      freeze: 0,
      privilegeAmount: 3200 * 3600
    });
    assert.deepStrictEqual(afterExpire.cards[2].raw, {
      free: 5760000,
      used: 111853,
      freeze: 57600,
      privilegeAmount: 18888 * 3600
    });

    // 到期前：credit 特权 1024 Credits → 1024000 milli_credit
    const beforeExpire = buildCnbUsagePayload(
      SAMPLE_QUOTA,
      SAMPLE_VOLUME,
      SAMPLE_SPECIAL,
      context,
      '2026-10-01T00:00:00.000Z'
    );
    assert.strictEqual(beforeExpire.cards[0].raw.privilegeAmount, 1024 * 1000);
  });

  test('特权额度在到期前正常展示，到期后视为暂无配额', () => {
    const context = { organization: 'sumu.k', chargeUrl: 'https://cnb.cool/sumu.k/-/settings/charge' };
    const beforeExpire = buildCnbUsagePayload(
      SAMPLE_QUOTA,
      SAMPLE_VOLUME,
      SAMPLE_SPECIAL,
      context,
      '2026-10-01T00:00:00.000Z'
    );
    const afterExpire = buildCnbUsagePayload(
      SAMPLE_QUOTA,
      SAMPLE_VOLUME,
      SAMPLE_SPECIAL,
      context,
      '2026-10-31T15:59:59Z'
    );

    assert.deepStrictEqual(beforeExpire.cards[0].privilege, {
      amount: 1024,
      description: '天才程序节限时特权',
      expire: '2026-10-31T15:59:59Z'
    });
    assert.strictEqual(afterExpire.cards[0].privilege, null, '到期时刻及之后不应再展示该特权额度');
  });

  test('到期时间为 9999 开头的永久哨兵值时按永久有效处理（expire 为 null，与官网一致不显示过期日期）', () => {
    const special: CnbSpecialAmountResponse = {
      ...SAMPLE_SPECIAL,
      credit_expire: '9999-12-31T15:59:59Z'
    };
    const payload = buildCnbUsagePayload(
      SAMPLE_QUOTA,
      SAMPLE_VOLUME,
      special,
      { organization: 'sumu.k', chargeUrl: 'https://cnb.cool/sumu.k/-/settings/charge' },
      '2026-10-01T00:00:00.000Z'
    );

    assert.deepStrictEqual(payload.cards[0].privilege, {
      amount: 1024,
      description: '天才程序节限时特权',
      expire: null
    });
  });

  test('响应字段缺失时按 0 / 空处理，不抛错', () => {
    const payload = buildCnbUsagePayload({}, {}, {}, { organization: 'sumu.k', chargeUrl: 'https://cnb.cool' });

    assert.strictEqual(payload.cards.length, 5);
    for (const card of payload.cards) {
      assert.deepStrictEqual(card.monthly, { total: 0, free: 0, used: 0, freeze: 0 });
      assert.strictEqual(card.privilege, null);
    }
  });
});

suite('CNB 用量拉取', () => {
  /** @brief 构造记录请求并按路径返回样例响应的 fetch 替身 */
  function makeFakeFetch(calls: { url: string; init?: RequestInit }[]): typeof fetch {
    return (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.endsWith('/quota')) {
        return new Response(JSON.stringify(SAMPLE_QUOTA), { status: 200 });
      }
      if (url.endsWith('/volume')) {
        return new Response(JSON.stringify(SAMPLE_VOLUME), { status: 200 });
      }
      if (url.endsWith('/special-amount')) {
        return new Response(JSON.stringify(SAMPLE_SPECIAL), { status: 200 });
      }
      return new Response('{"errcode":5}', { status: 404 });
    }) as typeof fetch;
  }

  test('并发请求三个接口并携带 Bearer 令牌，返回完整看板数据', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const payload = await loadCnbUsage({
      env: makeEnv(),
      fetchImpl: makeFakeFetch(calls),
      now: () => new Date('2026-12-30T00:00:00.000Z')
    });

    assert.strictEqual(calls.length, 3);
    assert.deepStrictEqual(calls.map((call) => call.url).sort(), [
      'https://api.cnb.cool/sumu.k/-/charge/quota',
      'https://api.cnb.cool/sumu.k/-/charge/special-amount',
      'https://api.cnb.cool/sumu.k/-/charge/volume'
    ]);
    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      assert.strictEqual(headers.Authorization, 'Bearer test-token');
      assert.strictEqual(headers.Accept, 'application/json');
    }
    assert.strictEqual(payload.organization, 'sumu.k');
    assert.strictEqual(payload.chargeUrl, 'https://cnb.cool/sumu.k/-/settings/charge');
    assert.strictEqual(payload.cards[0].monthly.total, 500);
    assert.strictEqual(payload.cards[3].privilege, null);
  });

  test('缺少 CNB_TOKEN 时给出明确错误且不发请求', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    await assert.rejects(
      loadCnbUsage({ env: makeEnv({ CNB_TOKEN: '' }), fetchImpl: makeFakeFetch(calls) }),
      /未检测到 CNB_TOKEN/
    );
    assert.strictEqual(calls.length, 0);
  });

  test('缺少组织信息时给出明确错误', async () => {
    await assert.rejects(
      loadCnbUsage({
        env: makeEnv({ CNB_ROOT_SLUG: '', CNB_GROUP_SLUG: '', CNB_REPO_SLUG: '' }),
        fetchImpl: makeFakeFetch([])
      }),
      /未检测到当前仓库所属的 CNB 组织/
    );
  });

  test('接口返回 403 时提示权限不足', async () => {
    const denyFetch = (async () => new Response('{"errcode":1}', { status: 403 })) as typeof fetch;
    await assert.rejects(loadCnbUsage({ env: makeEnv(), fetchImpl: denyFetch }), /group-resource:r/);
  });
});
