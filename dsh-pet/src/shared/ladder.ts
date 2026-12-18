/**
 * 上下移动的固定梯子层：判断当前动画该不该显示梯子，给出两端共用的梯子尺寸与样式。
 *
 * 判定只看当前动画是否属于 moves.actions 中 direction 为 up / down 的动作；不要求本次真的走了位——
 * 从菜单点播同一段爬梯动作时也应该有梯子背景。浏览器卡按动画名实时渲染，桌面 helper 在换源时把
 * 同一判定结果发给主进程，两端对显隐时机的口径因此保持一致。
 *
 * 梯子只覆盖本次竖直移动的完整行程：renderer 在动作开始时按当前动作的 maxDist、宠物尺寸与脚底
 * 屏幕位置算出短梯的 top/height；长度按 maxDist 固定，同一动作上下或重复播都是同一架。之后窗口移动，
 * 梯子固定在屏幕上不跟着走。要让脚从首档走到末档，爬梯动作的 minDist 与 maxDist 要设成同一固定值。
 * 样式按宠物宽度缩放；浏览器端继承宠物根节点的 --dsh-pet-size，桌面端独立梯子窗把该变量设成
 * 实际渲染宽度（主进程按窗口坐标里的本体宽度传入）。`is-on` 负责显隐。
 * @module dsh-pet/src/shared/ladder
 */
import { CANVAS_H, FEET_Y, PET_REF_WIDTH } from './constants.ts';
import type { Animations, MoveDirection } from './types.ts';

/**
 * 梯子两端到首尾横档中心的距离，按宠物宽度取比例。
 * 配合当前 4 档、档距为梯宽 0.375 倍的横档图，脚落点正好踩在首尾横档中心。
 */
export const LADDER_OVERLAP_RATIO = 0.05625;

/** 当前爬梯动作的方向与按宠物尺寸缩放后的最大行程。 */
export interface LadderSpec {
  direction: Exclude<MoveDirection, 'facing'>;
  /** 本次动作最多会竖直移动的 px（配置 maxDist × 当前尺寸 / 基准尺寸）。 */
  travel: number;
}

/** 固定梯子在屏幕 / 窗口坐标里的竖直位置与高度（px）。 */
export interface LadderGeometry {
  top: number;
  height: number;
}

/** 当前动画对应的 moves.actions 条目；名字不在移动池或方向不是 up / down 时为 null。 */
function ladderActionOf(animations: Pick<Animations, 'moves'>, current: string) {
  return (
    animations.moves.actions.find(
      (action) => action.name === current && (action.direction === 'up' || action.direction === 'down'),
    ) ?? null
  );
}

/** 当前动画是否是配置为竖直移动的爬梯动作。 */
export function isLadderAnimation(animations: Pick<Animations, 'moves'>, current: string): boolean {
  return ladderActionOf(animations, current) !== null;
}

/**
 * 取当前爬梯动作的几何规格。
 *
 * @param animations - 宠物动画配置（只读 moves）。
 * @param current - 正在播的动画名。
 * @param size - 宠物渲染宽度（px）。
 * @returns 方向与最大行程；不是爬梯动作或尺寸无效时为 null。
 */
export function ladderSpec(animations: Pick<Animations, 'moves'>, current: string, size: number): LadderSpec | null {
  const action = ladderActionOf(animations, current);
  if (!action || !(size > 0)) return null;
  const params = { ...animations.moves.default, ...(action.params ?? {}) };
  const maxDist = Number(params.maxDist);
  return {
    direction: action.direction as LadderSpec['direction'],
    travel: (Number.isFinite(maxDist) ? Math.max(0, maxDist) : 0) * (size / PET_REF_WIDTH),
  };
}

/**
 * 算出固定梯子屏幕 / 窗口坐标里的短梯范围。
 *
 * 向上：脚底从下端横档中心走到上端横档中心；向下反向。两端各留 `overlap`，正好到首尾横档中心。
 *
 * @param spec - 本次爬梯动作规格。
 * @param size - 宠物渲染宽度（px，用于伸缩重叠）。
 * @param feetY - 宠物脚底线在目标坐标系里的 y（px）。
 * @returns 梯子 top 与 height（px）。
 */
export function ladderGeometry(spec: LadderSpec, size: number, feetY: number): LadderGeometry {
  const overlap = size * LADDER_OVERLAP_RATIO;
  const height = spec.travel + overlap * 2;
  const top = spec.direction === 'up' ? feetY - spec.travel - overlap : feetY - overlap;
  return { top, height };
}

/** 宠物脚底线相对舞台顶部的比例：视频里人物脚底固定站在 FEET_Y / CANVAS_H 处。 */
export const LADDER_FEET_RATIO = FEET_Y / CANVAS_H;

/**
 * 梯子样式：固定竖条、按宠物宽度缩放；显隐由 `.is-on` 切换。
 *
 * 木梯外观不写在 CSS 里：横档用 `--dsh-ladder-rung-art` 给定的一张阶梯图纵向平铺，
 * 左右竖轨用 `--dsh-ladder-rail-art` 给定的一张竖木纹理铺满并由伪元素圆角收头。
 * 两张图按宠物宽度缩放，竖轨压在横档上；高度由外层短梯窗口 / inline style 决定。
 */
export const LADDER_CSS = [
  '.dsh-pet-ladder{',
  // 固定层：贴视口上下边缘；浏览器卡由 root 的 z-index 上下文把它压在宠物下面，
  // 桌面端则直接占满独立梯子窗口。left 由浏览器按宠物中心或角落覆盖；独立窗里居中。
  'position:fixed;top:0;bottom:0;left:50%;',
  'width:calc(var(--dsh-pet-size,462px)*.3);',
  'transform:translateX(-50%);',
  'opacity:0;transition:opacity .18s ease;pointer-events:none;',
  // 横档：一张图里一格，纵向重复；步距由图片宽高比和宠物尺寸决定。
  'background-image:var(--dsh-ladder-rung-art,none);',
  'background-repeat:repeat-y;background-size:100% auto;background-position:0 0;',
  'filter:drop-shadow(0 6px 10px rgba(0,0,0,.18))}',
  '.dsh-pet-ladder::before,.dsh-pet-ladder::after{',
  'content:"";position:absolute;top:0;bottom:0;',
  'width:calc(var(--dsh-pet-size,462px)*.04);border-radius:999px;',
  'background-image:var(--dsh-ladder-rail-art,none);',
  'background-size:100% 100%;background-repeat:no-repeat;',
  'box-shadow:0 0 0 1px rgba(34,24,18,.8),0 2px 7px rgba(0,0,0,.25)}',
  // 竖轨向内收一点，让横档的圆头从两侧露出来；比齐边的工程梯更像小玩具。
  '.dsh-pet-ladder::before{left:calc(var(--dsh-pet-size,462px)*.02)}.dsh-pet-ladder::after{right:calc(var(--dsh-pet-size,462px)*.02)}',
  '.dsh-pet-ladder.is-on{opacity:1}',
  '@media (prefers-reduced-motion:reduce){.dsh-pet-ladder{transition:none}}',
].join('');
