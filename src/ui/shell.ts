/**
 * UI 壳（spec：哑层）——只做视图路由与事件转发，不含业务规则；
 * 一切业务状态来自引擎命令的返回（命令面逐票长出后接入渲染）。
 */

/** 视图 id 沿用原型约定（view-pick/home/practice/…），档案选择屏为整屏独立态 */
const VIEW_PICK = 'view-pick'

function queryAll<T extends Element>(selector: string): T[] {
  return Array.from(document.querySelectorAll<T>(selector))
}

/** 视图路由（原型 showView 语义）：切换唯一可见视图 */
export function showView(id: string): void {
  document.body.classList.toggle('picking', id === VIEW_PICK)
  for (const v of queryAll<HTMLElement>('.view')) {
    v.hidden = v.id !== id
  }
  for (const t of queryAll<HTMLElement>('.tab')) {
    t.classList.toggle('on', t.dataset.view === id)
  }
  window.scrollTo({ top: 0 })
}

/** 壳初始化：接好导航（tab 与带 data-view 的按钮 / 档案 chip），并落到档案选择屏 */
export function initShell(): void {
  for (const b of queryAll<HTMLElement>('[data-view]')) {
    b.addEventListener('click', () => showView(b.dataset.view!))
  }
  document.getElementById('chip')!.addEventListener('click', () => showView(VIEW_PICK))

  // 应用每次加载都从档案选择页开始（spec：不自动进入上次档案）
  showView(VIEW_PICK)
}
