/**
 * UI 壳（spec：哑层）——只做视图渲染与事件转发：渲染引擎命令返回的视图模型、
 * 把界面事件转成引擎命令；不含任何业务规则（校验/拒绝原因/导航意图/提示文案都在引擎）。
 */
import type { AppVm, Engine, ProfileCardVm } from '../engine'
import { AVATAR_COLORS, NAME_MAX } from '../engine'

/** 视图 id 沿用原型约定（view-pick/home/practice/…），档案选择屏为整屏独立态 */
const VIEW_PICK = 'view-pick'
const VIEW_HOME = 'view-home'

function $<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T
}

function queryAll<T extends Element>(selector: string): T[] {
  return Array.from(document.querySelectorAll<T>(selector))
}

function esc(s: string): string {
  return s.replace(/[&<"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '"': '&quot;' })[c]!)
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

/* ---- toast（一次性提示；文案来自引擎 vm.notice） ---- */
let toastTimer: number | undefined

function toast(msg: string): void {
  const el = $('toast')
  el.textContent = msg
  el.hidden = false
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    el.hidden = true
  }, 3000)
}

/* ---- 渲染：全部从 vm 派生，壳不做计算 ---- */

function avatarHtml(p: ProfileCardVm, cls = ''): string {
  return `<span class="avatar av${p.av} ${cls}">${esc(p.name.slice(0, 1))}</span>`
}

function renderPick(vm: AppVm): void {
  $('pick-grid').innerHTML = vm.profiles
    .map(
      (p) => `<button class="profile-card" data-id="${p.id}">${avatarHtml(p, 'lg')}
        <b>${esc(p.name)}</b><span class="pc-sub">${esc(p.sub)} · 独立数据</span></button>`,
    )
    .join('')
  const empty = $('pick-empty')
  empty.hidden = vm.pickHint === null
  empty.textContent = vm.pickHint ?? ''
}

function renderChip(vm: AppVm): void {
  $('chip').innerHTML = vm.current
    ? `${avatarHtml(vm.current)}<span><b>${esc(vm.current.name)}</b>（${esc(vm.current.sub)}）</span>`
    : '选择档案'
}

function renderProfileRows(vm: AppVm): void {
  $('profile-rows').innerHTML = vm.profiles
    .map((p) => {
      const isCurrent = vm.current?.id === p.id
      return `<div class="profile-row">${avatarHtml(p)}
        <span class="pr-info"><b>${esc(p.name)}</b> <span class="note">${esc(p.sub)} · 错题本与记录独立</span></span>
        ${isCurrent ? '<span class="tag oktag">当前档案</span>' : ''}
        <button class="btn mini pm-rename" data-id="${p.id}">改名</button>
        <button class="btn mini danger pm-del" data-id="${p.id}">删除</button></div>`
    })
    .join('')
}

/** 应用一份视图模型：重渲染 + 导航意图 + 一次性提示 */
function applyVm(vm: AppVm): void {
  renderPick(vm)
  renderChip(vm)
  renderProfileRows(vm)
  if (vm.nav === 'pick') showView(VIEW_PICK)
  else if (vm.nav === 'home') showView(VIEW_HOME)
  if (vm.notice) toast(vm.notice)
}

/* ---- 通用确认框（回调只由壳持有；删除的两次确认在此链成两段） ---- */
let cfOnOk: (() => void) | null = null

function openConfirm(opts: { title: string; body: string; ok: string; danger?: boolean; onOk: () => void }): void {
  $('cf-title').textContent = opts.title
  $('cf-body').textContent = opts.body
  const ok = $('cf-ok')
  ok.textContent = opts.ok
  ok.className = `btn ${opts.danger ? 'danger' : 'primary'}`
  cfOnOk = opts.onOk
  $('confirm-modal').hidden = false
}

/* ---- 档案编辑器（新建 / 改名共用） ---- */
type ProfileFormMode = { mode: 'create' } | { mode: 'rename'; id: string }
let pmMode: ProfileFormMode = { mode: 'create' }
let editorAv = 0

function nameInput(): HTMLInputElement {
  return $('pm-name') as HTMLInputElement
}

function renderAvatarPicker(): void {
  $('pm-avs').innerHTML = Array.from({ length: AVATAR_COLORS }, (_, i) => `<button type="button" class="avpick av${i}${i === editorAv ? ' on' : ''}" data-i="${i}" aria-label="头像色${i + 1}"></button>`).join('')
}

function openProfileModal(mode: ProfileFormMode, vm: AppVm): void {
  pmMode = mode
  const existing = mode.mode === 'rename' ? vm.profiles.find((p) => p.id === mode.id) : undefined
  editorAv = existing ? existing.av : vm.suggestedAv // 默认色来自引擎，壳不派生
  $('pm-title').textContent = mode.mode === 'create' ? '新建档案（无密码）' : '给档案改名'
  nameInput().value = existing ? existing.name : ''
  $('pm-ok').textContent = mode.mode === 'create' ? '创建' : '保存'
  renderAvatarPicker()
  $('profile-modal').hidden = false
  nameInput().focus()
}

/** 壳初始化：接好导航与档案流转，打开应用（每次加载都落到档案选择页） */
export function initShell(engine: Engine): void {
  for (const b of queryAll<HTMLElement>('[data-view]')) {
    b.addEventListener('click', () => showView(b.dataset.view!))
  }
  // 顶栏档案 chip：随时回到选择页（纯导航；不改变会话内当前档案）
  $('chip').addEventListener('click', () => showView(VIEW_PICK))

  let vm = engine.openApp()

  // 选择页：点卡片进入档案（唯一入口，经引擎命令）；新建按钮开编辑器
  $('pick-grid').addEventListener('click', (e) => {
    const card = (e.target as Element).closest<HTMLElement>('.profile-card')
    if (!card) return
    vm = engine.selectProfile(card.dataset.id!)
    applyVm(vm)
  })
  $('pick-new').addEventListener('click', () => openProfileModal({ mode: 'create' }, vm))
  $('set-new-profile').addEventListener('click', () => openProfileModal({ mode: 'create' }, vm))

  // 档案编辑器：选色 / 取消 / 提交（校验与拒绝原因来自引擎）
  $('pm-avs').addEventListener('click', (e) => {
    const swatch = (e.target as Element).closest<HTMLElement>('.avpick')
    if (!swatch) return
    editorAv = Number(swatch.dataset.i)
    renderAvatarPicker()
  })
  $('pm-cancel').addEventListener('click', () => {
    $('profile-modal').hidden = true
  })
  nameInput().maxLength = NAME_MAX // 名字上限单源于引擎
  $('pm-ok').addEventListener('click', () => {
    const name = nameInput().value
    const result =
      pmMode.mode === 'create'
        ? engine.createProfile({ name, av: editorAv })
        : engine.renameProfile(pmMode.id, { name, av: editorAv })
    if (!result.ok) {
      toast(result.notice ?? '操作未生效') // 拒绝：编辑器留着改
      return
    }
    vm = result
    $('profile-modal').hidden = true
    applyVm(vm)
  })

  // 设置页档案管理：改名 / 删除（删除两次确认在壳层串链，删不删由引擎裁定）
  $('profile-rows').addEventListener('click', (e) => {
    const renameBtn = (e.target as Element).closest<HTMLElement>('.pm-rename')
    if (renameBtn) {
      openProfileModal({ mode: 'rename', id: renameBtn.dataset.id! }, vm)
      return
    }
    const delBtn = (e.target as Element).closest<HTMLElement>('.pm-del')
    if (!delBtn) return
    const id = delBtn.dataset.id!
    const target = vm.profiles.find((p) => p.id === id)
    if (!target) return
    openConfirm({
      title: `删除档案【${target.name}】？`,
      body: `会连同 ${target.name} 的错题本、练习与测验记录一起删除，且无法恢复。建议先在学情报告里导出备份。这是第一次确认。`,
      ok: '继续',
      onOk: () =>
        openConfirm({
          title: `再确认一次：真的删除【${target.name}】？`,
          body: '这是第二次确认。删除后数据不可找回。',
          ok: '确认删除',
          danger: true,
          onOk: () => {
            vm = engine.deleteProfile(id)
            applyVm(vm)
          },
        }),
    })
  })

  // 确认框按钮 / 弹层点击空白 / Esc 关闭
  $('cf-ok').addEventListener('click', () => {
    $('confirm-modal').hidden = true
    const fn = cfOnOk
    cfOnOk = null
    fn?.()
  })
  $('cf-cancel').addEventListener('click', () => {
    $('confirm-modal').hidden = true
  })
  $('confirm-modal').addEventListener('click', (e) => {
    if (e.target === $('confirm-modal')) $('confirm-modal').hidden = true
  })
  $('profile-modal').addEventListener('click', (e) => {
    if (e.target === $('profile-modal')) $('profile-modal').hidden = true
  })
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    $('confirm-modal').hidden = true
    $('profile-modal').hidden = true
  })

  // 应用每次加载都从档案选择页开始（spec：不自动进入上次档案）
  applyVm(vm)
}
