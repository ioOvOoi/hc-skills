import test from 'node:test';
import assert from 'node:assert/strict';
import { choose, cost, summarize } from '../skills/hc-pi/scripts/routing.mjs';

const rates = { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 };
const usage = (over = {}) => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: { total: 0 }, ...over });

test('cost 按每百万单价换算四个 token 桶', () => {
  const used = usage({ input: 1_000_000, output: 2_000_000, cacheRead: 1_000_000, cacheWrite: 1_000_000 });
  assert.equal(cost(used, rates), 3 + 30 + 0.3 + 3.75);
  assert.equal(cost(usage({ input: 500_000 }), rates), 1.5);
});

test('cost 优先采用供应商真实账单，目录估算不冒充账单', () => {
  const billed = usage({ input: 1_000_000, cost: { total: 1.23, totalFromProvider: true } });
  assert.equal(cost(billed, rates), 1.23);
  // totalFromProvider 不为真时忽略 cost.total，改用传入单价。
  const estimate = usage({ input: 1_000_000, cost: { total: 99 } });
  assert.equal(cost(estimate, rates), 3);
});

test('cost 对未知费用返回 null 而不是零', () => {
  assert.equal(cost(usage({ input: 1_000_000 }), {}), null);
  assert.equal(cost(usage({ output: 1_000_000 }), { input: 3 }), null);
  assert.equal(cost(usage({ input: 1 }), { input: Number.NaN }), null);
  assert.equal(cost(usage({ input: -1 }), rates), null);
  assert.equal(cost(usage({ input: '3' }), rates), null);
  assert.equal(cost(null, rates), null);
  assert.equal(cost(undefined, rates), null);
});

test('cost 在无 token 时为零，显式免费单价也算已知', () => {
  assert.equal(cost(usage(), undefined), 0);
  assert.equal(cost(usage({ input: 1_000_000 }), { ...rates, input: 0 }), 0);
});

test('cost 计入缓存读写，缺省桶按零处理', () => {
  const used = { cacheRead: 1_000_000, cacheWrite: 2_000_000 };
  assert.equal(cost(used, rates), 0.3 + 7.5);
});

const entry = (model, ok, cost = 0.1, kind = 'code') => ({ model, kind, ok, cost });

test('choose 在达标模型里选平均费用最低的一档', () => {
  const models = ['cheap', 'mid', 'exp'];
  const history = [
    entry('cheap', false, 0.01), entry('cheap', false, 0.01),
    entry('mid', true, 0.1), entry('mid', true, 0.1),
    entry('exp', true, 1), entry('exp', true, 1),
  ];
  assert.equal(choose(models, history, 'code', 0), 'mid');
});

test('choose 用失败次数逐档升级，封顶最贵一档', () => {
  const models = ['cheap', 'mid', 'exp'];
  const history = [entry('mid', true), entry('mid', true)];
  assert.equal(choose(models, history, 'code', 1), 'exp');
  assert.equal(choose(models, history, 'code', 9), 'exp');
});

test('choose 成功后回退更便宜一档，历史差的档位不下探', () => {
  const models = ['cheap', 'mid'];
  const bad = [entry('cheap', false), entry('cheap', false), entry('mid', true), entry('mid', true)];
  // 最近一次成功在 mid，但 cheap 通过率为零，停在 mid。
  assert.equal(choose(models, bad, 'code', 0), 'mid');

  const good = [entry('cheap', true), entry('cheap', true), entry('mid', true), entry('mid', true)];
  // 最近一次成功在 mid，cheap 也达标，回退到更便宜一档。
  assert.equal(choose(models, good, 'code', 0), 'cheap');
});

test('choose 冷启动走最低价，并按失败次数升级', () => {
  const models = ['cheap', 'mid', 'exp'];
  assert.equal(choose(models, [], 'code', 0), 'cheap');
  assert.equal(choose(models, [], 'code', 2), 'exp');
  assert.equal(choose(models, [], 'code', 99), 'exp');
});

test('choose 只统计同类任务，undefined 类别统计全部', () => {
  const models = ['cheap', 'exp'];
  const history = [entry('cheap', true, 0.01, 'docs'), entry('cheap', true, 0.01, 'docs'), entry('exp', true, 1, 'code')];
  assert.equal(choose(models, history, 'code', 0), 'exp');
  // 不限类别时两档都达标，选平均费用最低的 cheap，随后成功回退仍停在 cheap。
  assert.equal(choose(models, history, undefined, 0), 'cheap');
});

test('choose 拒绝空模型梯子', () => {
  assert.throws(() => choose([], [], 'code', 0), /models/);
  assert.throws(() => choose(['  '], [], 'code', 0), /models/);
  assert.throws(() => choose(null, [], 'code', 0), /models/);
});

test('choose 在全部不达标时选通过率最高的一档', () => {
  const models = ['cheap', 'mid'];
  const history = [entry('cheap', false), entry('cheap', false), entry('mid', true), entry('mid', false)];
  assert.equal(choose(models, history, 'code', 0), 'mid');
});

test('summarize 输出确定的中文摘要并保留任务、约束、事件与证据', () => {
  const state = {
    mission: '把路由模块接到派发器',
    constraints: ['只改 routing.mjs', '不提交'],
    events: [{ type: 'spawn', ok: true, path: 'reports/a.md' }, { type: 'ask', ok: false }],
    evidence: ['reports/a.md', 'logs/run.txt'],
  };
  const first = summarize(state);
  const second = summarize(state);
  assert.equal(first, second);
  assert.match(first, /# 任务/);
  assert.match(first, /把路由模块接到派发器/);
  assert.match(first, /- 只改 routing\.mjs/);
  assert.match(first, /# 最新事件/);
  assert.match(first, /"type":"ask"/);
  assert.match(first, /reports\/a\.md/);
  assert.match(first, /logs\/run\.txt/);
  // 事件里的 path 也进证据，且与显式路径去重。
  assert.equal(first.match(/reports\/a\.md/g).length, 2);
});

test('summarize 缺省字段给出可读占位', () => {
  const text = summarize({});
  assert.match(text, /未记录/);
  assert.match(text, /- 无/);
  assert.equal([...text].length <= 4000, true);
});

test('summarize 超长时先丢最早事件，保留最新', () => {
  const events = Array.from({ length: 600 }, (_, i) => ({ index: i, detail: '事件细节'.repeat(20) }));
  const text = summarize({ mission: '压测', events });
  assert.equal([...text].length <= 4000, true);
  assert.match(text, /略去最早 \d+ 条事件/);
  // 最新一条一定还在，最早一条已被丢。
  assert.match(text, /"index":599/);
  assert.doesNotMatch(text, /"index":0,/);
});

test('summarize 事件仍然超长时截断证据与约束并守住 4000 字', () => {
  const state = {
    mission: '标题'.repeat(500),
    constraints: Array.from({ length: 200 }, (_, i) => `约束${i}：` + '很长的约束说明'.repeat(10)),
    evidence: Array.from({ length: 200 }, (_, i) => `docs/evidence-${i}.txt`),
    events: [],
  };
  const text = summarize(state);
  assert.equal([...text].length <= 4000, true);
  assert.match(text, /# 任务/);
});

test('summarize 大量事件路径时保留最新证据而不是挤掉最新事件', () => {
  const events = Array.from({ length: 300 }, (_, i) => ({ index: i, detail: '证据'.repeat(30), path: `reports/e${i}.md` }));
  const text = summarize({ mission: '压测', events });
  assert.equal([...text].length <= 4000, true);
  assert.match(text, /"index":299/);
  assert.match(text, /reports\/e299\.md/);
  // 旧事件的路径先被丢弃，不占最新事件的预算。
  assert.doesNotMatch(text, /reports\/e0\.md/);
});

test('summarize 对循环引用与非法数值保持确定', () => {
  const event = { type: 'loop', n: Number.NaN };
  event.self = event;
  const text = summarize({ mission: '循环', events: [event] });
  assert.match(text, /<循环>/);
  assert.equal(text, summarize({ mission: '循环', events: [event] }));
});
