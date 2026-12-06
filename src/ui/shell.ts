import type { Engine } from '../engine'

/**
 * UI 壳（spec：哑层）——只做视图路由与事件转发，不含业务规则；
 * 一切业务状态来自引擎命令的返回（命令面逐票长出后接入渲染）。
 */

let engine: Engine

/** 壳持有的引擎引用：后续票的界面事件经此转发为命令（练习/测验/档案…） */
export function currentEngine(): Engine {
  return engine
}

/** 视图路由（原型 showView 语义）：切换唯一可见视图；档案选择屏为整屏独立态 */
export function showView(id: string): void {
  document.body.classList.toggle('picking', id === 'view-pick')
  for (const v of Array.from(document.querySelectorAll<HTMLElement>('.view'))) {
    v.hidden = v.id !== id
  }
  for (const t of Array.from(document.querySelectorAll<HTMLElement>('.tab'))) {
    t.classList.toggle('on', t.dataset.view === id)
  }
  window.scrollTo({ top: 0 })
}

/** 壳初始化：接好导航（tab / 档案 chip / 带路由意图的按钮），并落到档案选择屏 */
export function initShell(appEngine: Engine): void {
  engine = appEngine

  for (const t of Array.from(document.querySelectorAll<HTMLButtonElement>('.tab'))) {
    t.addEventListener('click', () => showView(t.dataset.view!))
  }
  document.getElementById('chip')!.addEventListener('click', () => showView('view-pick'))
  for (const b of Array.from(document.querySelectorAll<HTMLElement>('[data-view]:not(.tab)'))) {
    b.addEventListener('click', () => showView(b.dataset.view!))
  }

  // 应用每次加载都从档案选择页开始（spec：不自动进入上次档案）
  showView('view-pick')
}
