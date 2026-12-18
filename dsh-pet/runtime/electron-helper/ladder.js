/**
 * 独立梯子窗的渲染引导：按主进程给的窗口宽 / 本体宽比例反推宠物尺寸，加载共享梯子样式。
 *
 * 不用 query 里的像素尺寸，是因为窗口宽度本来就由主进程按比例算好；这样窗口被重新定位或
 * 缩放时，梯子仍按 `--dsh-pet-size` 自动等比，不会和宠物身体脱节。显隐由主进程操作 #ladder 的
 * `is-on` 类，本文件只负责尺寸变量与样式注入。
 * @module dsh-pet/runtime/electron-helper/ladder
 */
'use strict';

(() => {
  const ratio = Number(new URLSearchParams(location.search).get('ratio')) || 0.36;
  document.documentElement.style.setProperty('--dsh-pet-size', 'calc(100vw / ' + ratio + ')');
  // 共享梯子样式只认 CSS 变量；本地页按自己相对包根的路径找到两张木梯素材。
  const assetUrl = (name) => new URL('../../assets/pic/' + name, location.href).href;
  document.documentElement.style.setProperty('--dsh-ladder-rung-art', 'url("' + assetUrl('ladder-rung-v3.png') + '")');
  document.documentElement.style.setProperty('--dsh-ladder-rail-art', 'url("' + assetUrl('ladder-rail-v3.png') + '")');
  const style = document.createElement('style');
  style.dataset.plugin = 'dsh-pet-ladder';
  style.textContent = window.PetShared.LADDER_CSS;
  document.head.appendChild(style);
})();
