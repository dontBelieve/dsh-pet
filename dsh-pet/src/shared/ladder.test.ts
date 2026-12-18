/**
 * 梯子显隐判定的契约测试。
 *
 * 重点只有一条：只有配置成 up / down 的移动动作才触发梯子，默认的 facing 与未知动画都不能误触发；
 * 这样浏览器与桌面 helper 共用同一个判定，不会一个显示一个不显示。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LADDER_CSS,
  LADDER_FEET_RATIO,
  LADDER_OVERLAP_RATIO,
  isLadderAnimation,
  ladderGeometry,
  ladderSpec,
} from './ladder.ts';
import type { Animations, MovesConfig } from './types.ts';

/** 只填 moves 的最小输入；梯子判定与规格只读这里。 */
function withMoves(actions: MovesConfig['actions'], defaults: MovesConfig['default'] = {}): Pick<Animations, 'moves'> {
  return { moves: { default: defaults, actions } };
}

describe('isLadderAnimation —— 爬梯层显隐判定', () => {
  test('up / down 移动动作触发，默认 facing 不触发', () => {
    const animations = withMoves([
      { name: 'climb-up', direction: 'up' },
      { name: 'climb-down', direction: 'down' },
      { name: 'walk' },
      { name: 'walk-facing', direction: 'facing' },
    ]);
    assert.equal(isLadderAnimation(animations, 'climb-up'), true);
    assert.equal(isLadderAnimation(animations, 'climb-down'), true);
    assert.equal(isLadderAnimation(animations, 'walk'), false);
    assert.equal(isLadderAnimation(animations, 'walk-facing'), false);
  });

  test('名字不在移动池里不触发', () => {
    const animations = withMoves([{ name: 'climb-up', direction: 'up' }]);
    assert.equal(isLadderAnimation(animations, 'idle'), false);
    assert.equal(isLadderAnimation(animations, ''), false);
  });

  test('没有移动动作时不触发', () => {
    assert.equal(isLadderAnimation(withMoves([]), 'climb-up'), false);
  });
});

describe('ladderSpec —— 固定梯子的方向与行程', () => {
  test('按动作覆盖值优先，再按宠物尺寸缩放 maxDist', () => {
    const animations = withMoves(
      [
        { name: 'climb-up', direction: 'up', params: { maxDist: 300 } },
        { name: 'climb-down', direction: 'down' },
      ],
      { maxDist: 260, minDist: 100 },
    );
    assert.deepEqual(ladderSpec(animations, 'climb-up', 462), { direction: 'up', travel: 300 });
    assert.deepEqual(ladderSpec(animations, 'climb-down', 231), { direction: 'down', travel: 130 });
  });

  test('非爬梯动作与无效尺寸返回 null', () => {
    const animations = withMoves([{ name: 'walk' }, { name: 'climb-up', direction: 'up' }]);
    assert.equal(ladderSpec(animations, 'walk', 462), null);
    assert.equal(ladderSpec(animations, 'climb-up', 0), null);
  });
});

describe('ladderGeometry —— 短梯只覆盖本次行程', () => {
  test('向上从脚底起点往上走', () => {
    const geometry = ladderGeometry({ direction: 'up', travel: 200 }, 400, 500);
    const overlap = 400 * LADDER_OVERLAP_RATIO;
    assert.equal(geometry.height, 200 + overlap * 2);
    assert.equal(geometry.top, 500 - 200 - overlap);
  });

  test('向下从脚底起点往下走', () => {
    const geometry = ladderGeometry({ direction: 'down', travel: 200 }, 400, 500);
    const overlap = 400 * LADDER_OVERLAP_RATIO;
    assert.equal(geometry.height, 200 + overlap * 2);
    assert.equal(geometry.top, 500 - overlap);
  });

  test('脚底比例来自视频舞台的 FEET_Y / CANVAS_H', () => {
    assert.equal(LADDER_FEET_RATIO, 330 / 360);
  });
});

describe('LADDER_CSS —— 木梯画面走资源图而不是临时渐变', () => {
  test('横档与竖轨分别引用两段木梯图，不再烘死金色渐变', () => {
    assert.match(LADDER_CSS, /--dsh-ladder-rung-art/);
    assert.match(LADDER_CSS, /--dsh-ladder-rail-art/);
    assert.match(LADDER_CSS, /::before\{left:calc\(var\(--dsh-pet-size/);
    assert.doesNotMatch(LADDER_CSS, /#e7c493|#cf9e66|#f3d6a9/);
  });
});
