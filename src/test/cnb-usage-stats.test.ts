import * as assert from 'assert';
import {
  allocateCnbUsage,
  calcCnbPercentText,
  formatCnbAmount,
  formatCnbAmountWithUnit
} from '../shared/cnb-usage-stats';

/**
 * @file CNB 用量卡片统计口径测试：预冻结计入百分比、免费/特权分摊、超额、原始单位精度与数值格式化。
 * @details 期望规则来自 CNB 官网用量管理页前端源码（卡片 p3 组件与 formattedPacks 映射）；
 *          所有计算输入均为接口原始整数单位（核秒或 milli_credit），与官网一致只在最后一步 toFixed(2)。
 *          纯函数无 vscode 依赖，可用 vscode-test 或 mocha --ui tdd 直接运行。
 */

suite('CNB 用量分摊（allocateCnbUsage，原始单位）', () => {
  test('截图场景：免费已用满 500 Credits，总已用与预冻结超出部分全部归入特权段', () => {
    const result = allocateCnbUsage(4169620, 746650, 500000, 6666000);

    assert.deepStrictEqual(result, {
      freeUsed: 500000,
      freeFreeze: 0,
      privilegeUsed: 3669620,
      privilegeFreeze: 746650
    });
    // 与官网截图一致：特权 66.25%，免费 100.00%
    assert.strictEqual(calcCnbPercentText(result.privilegeUsed, result.privilegeFreeze, 6666000), '66.25');
    assert.strictEqual(calcCnbPercentText(result.freeUsed, result.freeFreeze, 500000), '100.00');
  });

  test('免费未用满：预冻结先填满免费剩余额度，超出部分顺延给特权段', () => {
    // 免费配额 160 核时（576000 秒）已用 100 核时（360000 秒）→ 剩余 60 核时由预冻结占用，共 80 核时预冻结，其余 20 核时顺延
    const result = allocateCnbUsage(360000, 288000, 576000, 11520000);

    assert.deepStrictEqual(result, { freeUsed: 360000, freeFreeze: 216000, privilegeUsed: 0, privilegeFreeze: 72000 });
    assert.strictEqual(calcCnbPercentText(result.freeUsed, result.freeFreeze, 576000), '100.00');
    assert.strictEqual(calcCnbPercentText(result.privilegeUsed, result.privilegeFreeze, 11520000), '0.63');
  });

  test('特权段预冻结不超过特权剩余配额，已用+预冻结最多到 100%', () => {
    const result = allocateCnbUsage(7100000, 200000, 500000, 6666000);

    assert.strictEqual(result.privilegeUsed, 6600000);
    assert.strictEqual(result.privilegeFreeze, 66000, '特权仅剩 66 Credits 配额空间，预冻结最多计入 66');
    assert.strictEqual(calcCnbPercentText(result.privilegeUsed, result.privilegeFreeze, 6666000), '100.00');
  });

  test('超额已用由最后一个配额段承接：特权已用不截断且不展示预冻结，百分比可超过 100', () => {
    const result = allocateCnbUsage(8000000, 100000, 500000, 6666000);

    assert.strictEqual(result.freeUsed, 500000);
    assert.strictEqual(result.privilegeUsed, 7500000, '末尾特权段承接全部超出免费的已用');
    assert.strictEqual(result.privilegeFreeze, 0, '特权已用超额后不再分摊预冻结');
    assert.strictEqual(calcCnbPercentText(result.privilegeUsed, result.privilegeFreeze, 6666000), '112.51');
  });

  test('无特权段时免费段为末尾段：超额已用归免费段，不被静默丢弃', () => {
    const result = allocateCnbUsage(2160000, 180000, 1800000, null);

    assert.deepStrictEqual(result, { freeUsed: 2160000, freeFreeze: 0, privilegeUsed: 0, privilegeFreeze: 0 });
    assert.strictEqual(calcCnbPercentText(result.freeUsed, result.freeFreeze, 1800000), '120.00');
  });

  test('免费配额为 0（如 GPU 卡）：全部已用与预冻结归特权段', () => {
    const result = allocateCnbUsage(288000, 14400, 0, 3686400);

    assert.deepStrictEqual(result, { freeUsed: 0, freeFreeze: 0, privilegeUsed: 288000, privilegeFreeze: 14400 });
    assert.strictEqual(calcCnbPercentText(result.privilegeUsed, result.privilegeFreeze, 3686400), '8.20');
  });

  test('负数与非有限输入防御性归零，不产生负百分比', () => {
    const result = allocateCnbUsage(-10, -5, -100, null);

    assert.deepStrictEqual(result, { freeUsed: 0, freeFreeze: 0, privilegeUsed: 0, privilegeFreeze: 0 });
    assert.strictEqual(calcCnbPercentText(-10, -5, 500), '0.00');
    assert.strictEqual(calcCnbPercentText(Number.NaN, Number.NaN, 500), '0.00');
  });
});

suite('CNB 百分比与格式化（官网口径）', () => {
  test('百分比按已用+预冻结计算并保留两位小数，展示值不封顶 100', () => {
    assert.strictEqual(calcCnbPercentText(3669620, 0, 6666000), '55.05');
    assert.strictEqual(calcCnbPercentText(3669620, 746650, 6666000), '66.25');
    assert.strictEqual(calcCnbPercentText(50000000, 50000000, 100000000), '100.00');
    assert.strictEqual(calcCnbPercentText(120, 0, 100), '120.00');
  });

  test('四舍五入后达到 100.00 的边界与配额为 0 的边界', () => {
    assert.strictEqual(calcCnbPercentText(99999, 0, 100000), '100.00');
    assert.strictEqual(Number(calcCnbPercentText(99999, 0, 100000)) >= 100, true);

    assert.strictEqual(calcCnbPercentText(0, 0, 0), '0.00');
    assert.strictEqual(calcCnbPercentText(1, 0, 0), '100.00');
    assert.strictEqual(calcCnbPercentText(0, 1, 0), '100.00');
  });

  test('极小原始单位精度：先各自换算四舍五入再相加会出错，原始整数相加与官网一致', () => {
    // 配额 1 核时 = 3600 秒：已用 2 秒 + 预冻结 1 秒 = 3/3600 = 0.08333...% → 0.08%
    // （若先各保留 4 位小数变成 0.0006 + 0.0003 = 0.0009 会错算成 0.09%）
    assert.strictEqual(calcCnbPercentText(2, 1, 3600), '0.08');
    assert.strictEqual(calcCnbPercentText(2, 19, 3600), '0.58');
    assert.strictEqual(formatCnbAmountWithUnit(2, 'coreHour'), '0.00');
  });

  test('浮点 .xx5 临界值与官网位级一致：用原始整数单次除法，不受展示单位浮点误差影响', () => {
    // 官网执行 (762525/1000).toFixed(2) 得 "762.52"（762525/1000 在 IEEE754 中略小于 762.525）；
    // 若先在 Credits 展示单位下做减法 2392.525 - 1630 可能得到略大于 762.525 的浮点而误显示 762.53
    assert.strictEqual(formatCnbAmount(762525, 'credit'), '762.52');
    // (9013577 / 20000 * 100) = 45067.885 精确临界 → 官网 toFixed(2) 为 "45067.89"
    const alloc = allocateCnbUsage(9393577, 0, 380000, 20000);
    assert.strictEqual(calcCnbPercentText(alloc.privilegeUsed, alloc.privilegeFreeze, 20000), '45067.89');
  });

  test('数值格式化：从原始单位换算，Credit 不带千分位与单位，核时带千分位且非 0.00 时附「核时」', () => {
    assert.strictEqual(formatCnbAmount(6666000, 'credit'), '6666.00');
    assert.strictEqual(formatCnbAmount(123456700, 'credit'), '123456.70');
    assert.strictEqual(formatCnbAmountWithUnit(3669620, 'credit'), '3669.62');
    assert.strictEqual(formatCnbAmountWithUnit(0, 'credit'), '0.00');

    assert.strictEqual(formatCnbAmount(11520000, 'coreHour'), '3,200.00');
    assert.strictEqual(formatCnbAmountWithUnit(11520000, 'coreHour'), '3,200.00 核时');
    assert.strictEqual(formatCnbAmountWithUnit(30772, 'coreHour'), '8.55 核时');
    assert.strictEqual(formatCnbAmountWithUnit(0, 'coreHour'), '0.00');
  });
});
