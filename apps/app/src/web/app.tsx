import { useCallback, useEffect, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import type { Lang } from './i18n.ts'
import { LANGS, lang, setLang, t } from './i18n.ts'
import { loadPrefs } from './prefs.ts'
import type { BrandRow, Network, RunRow } from './api.ts'
import { api } from './api.ts'
import { Icon, Mark, Menu, Modal, ago, fmt, navigate } from './ui.tsx'
import type { IconName } from 'shades-gradient'
import { Palette } from './palette.tsx'
import { UpdateSheet } from './update.tsx'
import { RunActivity, progressShare, readProgress } from './run-activity.tsx'
import { SETTINGS_PARTS, SettingsPage } from './settings.tsx'
import { useRail } from './rail.ts'
import type { ViewMode } from './json.tsx'
import { readMode, saveMode } from './json.tsx'
import { Home } from './home.tsx'
import { BrandPage } from './brand-page.tsx'
import { PrintBad, PrintCampaign, PrintReport } from './print.tsx'
import type { AuthInfo, Me } from './auth.tsx'
import { AuthScreen, NoAccess, linkFromPath, signOut } from './auth.tsx'
import { People } from './people.tsx'
import { Compare } from './compare.tsx'
import { Activity } from './activity.tsx'
import type { Tab } from './tabs.ts'
import { TABS, tabsFor } from './tabs.ts'

export { TABS, tabsFor }
export type { Tab }
export const TAB_ICON: Record<Tab, IconName> = {
  overview: 'grid',
  comments: 'chat',
  posts: 'image',
  stats: 'arrowOutward',
  voice: 'contrast',
  stories: 'motion',
  ads: 'badge',
  calendar: 'calendar',
  reports: 'file',
  schedules: 'schedule',
  about: 'info',
  settings: 'settings',
  admin: 'lock',
}

/** The rail's areas, in their default order; each person can drag them into their own. */
const RAIL = {
  home: ['home', 'All brands', '/', 'home'],
  people: ['group', 'People', '/people', 'people'],
  activity: ['lock', 'Activity', '/activity', 'activity'],
  settings: ['settings', 'Settings', '/settings', 'settings'],
} as const satisfies Record<string, readonly [IconName, string, string, string]>
const RAIL_IDS = Object.keys(RAIL) as (keyof typeof RAIL)[]

/** A pushpin: keeps the rail wide. */
const PinGlyph = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M9 4h6l-1 6 3 3v2H7v-2l3-3-1-6z" />
    <path d="M12 15v5" />
  </svg>
)

/** Where the app is: the brand list, a new brand, or one brand's tab. Kept in the address path. */
export type Route =
  | { page: 'home' }
  | { page: 'new' }
  | { page: 'brand'; brandId: number; tab: Tab }
  | { page: 'print'; brandId: number }
  | { page: 'people' }
  | { page: 'compare' }
  | { page: 'activity' }
  | { page: 'settings' }

export function readRoute(): Route {
  // Old bookmarks and links used #/b/1/overview; they move to the clean address.
  if (location.hash.startsWith('#/')) history.replaceState(null, '', location.hash.slice(1))
  const [, a, b, c] = location.pathname.split('/')
  if (a === 'new') return { page: 'new' }
  if (a === 'people') return { page: 'people' }
  if (a === 'compare') return { page: 'compare' }
  if (a === 'activity') return { page: 'activity' }
  if (a === 'settings') return { page: 'settings' }
  if (a === 'print' && Number(b) > 0) return { page: 'print', brandId: Number(b) }
  if (a === 'b' && Number(b) > 0) {
    const tab = (TABS.some(([t]) => t === c) ? c : 'overview') as Tab
    return { page: 'brand', brandId: Number(b), tab }
  }
  return { page: 'home' }
}

let lastInput = 0
addEventListener('pointerdown', () => (lastInput = Date.now()), { capture: true })
addEventListener('keydown', () => (lastInput = Date.now()), { capture: true })

/**
 * True while the person is in the middle of something a refresh would disturb: typing in a
 * field, an open menu or sheet, unsaved JSON, or a click in the last two seconds.
 */
function isBusy() {
  const el = document.activeElement as HTMLElement | null
  if (el?.matches('input, textarea, select, [contenteditable="true"]')) return true
  if (document.querySelector('dialog[open], [data-dirty="true"]')) return true
  return Date.now() - lastInput < 2000
}

export interface AppState {
  brands: BrandRow[]
  reload: () => Promise<void>
  /** The update now running, followed every three seconds. */
  running: RunRow | null
  /** Bumps when an update ends, so screens fetch again. */
  version: number
  openUpdate: (brandId?: number) => void
  notify: (text: string) => void
  mode: ViewMode
  /** The signed-in person. */
  me: Me
  /** The header's right side: freshness, view switch, Update. Set by the shell. */
  actions?: ComponentChildren
}

/** What a brand's tabs receive besides the app state. */
export interface BrandView extends AppState {
  brand: BrandRow
  /** '' means every network. */
  network: Network | ''
  /** The window, in days back from today; 0 is all time. */
  days: number
  setNetwork: (n: Network | '') => void
  setDays: (d: number) => void
  /** A place in the page header's filter row a tab can fill, such as Comments' saved views. */
  viewSlot?: HTMLElement | null
}

/** Signs in first, then shows the dashboard. Any 401 from the server comes back here. */
export function App() {
  const [info, setInfo] = useState<AuthInfo | null>(null)
  const [link, setLink] = useState(linkFromPath)
  const check = () =>
    api
      .get<AuthInfo>('/api/auth/me')
      .then(setInfo)
      .catch(() => setInfo({ user: null, setup: false, local: false, mail: false }))
  useEffect(() => {
    check()
    const out = () => check()
    const onHash = () => setLink(linkFromPath())
    addEventListener('sm-signed-out', out)
    addEventListener('popstate', onHash)
    return () => {
      removeEventListener('sm-signed-out', out)
      removeEventListener('popstate', onHash)
    }
  }, [])
  if (!info) return null
  if (info.user && !link) {
    loadPrefs(info.user.prefs)
    // The account's language and theme win over this browser's, so they follow the person.
    const want = info.user.prefs?.lang as Lang | undefined
    if (want && want !== lang && LANGS.some(([l]) => l === want)) {
      setLang(want)
      return null
    }
    const theme = info.user.prefs?.theme as string | undefined
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
    else if (theme === 'auto') delete document.documentElement.dataset.theme
  }
  if (!info.user || link)
    return <AuthScreen info={info} onIn={(user) => setInfo({ ...info, user, setup: false })} />
  // No brand and not a super admin: nothing to show until a super admin gives a role, unless
  // the person was approved (the Shades roles API's "member") and simply has no brand yet.
  if (!info.user.super && !info.user.approved && !info.user.memberships.length)
    return <NoAccess me={info.user} />
  return <Dashboard me={info.user} />
}

function Dashboard({ me }: { me: Me }) {
  const [brands, setBrands] = useState<BrandRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [route, setRoute] = useState<Route>(readRoute)
  const [update, setUpdate] = useState<{ open: boolean; brandId?: number }>({ open: false })
  // A super admin without a second step is asked to add one, once per sign-in (per tab).
  const [askSecond, setAskSecond] = useState(() => {
    try {
      return !!me.needs_second && !sessionStorage.getItem('sm-asked-second')
    } catch {
      return !!me.needs_second
    }
  })
  const later = () => {
    setAskSecond(false)
    try {
      sessionStorage.setItem('sm-asked-second', '1')
    } catch {
      /* no storage: asked again next time */
    }
  }
  const [running, setRunning] = useState<RunRow | null>(null)
  const [version, setVersion] = useState(0)
  const [toast, setToast] = useState<string | null>(null)
  const [finished, setFinished] = useState<RunRow | null>(null)
  const [mode, setMode] = useState<ViewMode>(readMode)
  const [navOpen, setNavOpen] = useState(false)
  const [palette, setPalette] = useState(false)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((v) => !v)
      }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])

  const reload = useCallback(async () => {
    setBrands(await api.get<BrandRow[]>('/api/brands'))
    setLoaded(true)
  }, [])

  useEffect(() => {
    reload().catch((e: Error) => setToast(e.message))
    const onHash = () => {
      setRoute(readRoute())
      scrollTo({ top: 0 })
    }
    addEventListener('popstate', onHash)
    return () => removeEventListener('popstate', onHash)
  }, [reload])

  // Live: the server says when anything changed (an update's progress, Claude, another tab).
  // The screen refreshes its data then, unless the person is in the middle of something.
  // A print page is a snapshot for a PDF: it never listens.
  useEffect(() => {
    if (readRoute().page === 'print') return
    let alive = true
    let pending = false
    const refresh = async () => {
      pending = false
      const runs = await api.get<RunRow[]>('/api/runs').catch(() => [])
      const live = runs.find((r) => r.status === 'running') ?? null
      if (!alive) return
      setRunning((prev) => {
        if (prev && !live) setFinished(runs.find((r) => r.id === prev.id) ?? prev)
        return live
      })
      await reload().catch(() => {})
      setVersion((v) => v + 1)
    }
    const nudge = () => (isBusy() ? (pending = true) : void refresh())
    const events = new EventSource('/api/events')
    events.onmessage = nudge
    // Catch up once the person is done: focus leaves a field, a sheet closes, an edit is saved.
    const later = setInterval(() => pending && !isBusy() && refresh(), 1000)
    // A slow safety net in case the event stream is cut by a proxy.
    const fallback = setInterval(nudge, 30000)
    refresh()
    return () => {
      alive = false
      events.close()
      clearInterval(later)
      clearInterval(fallback)
    }
  }, [reload])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(t)
  }, [toast])

  const brand =
    route.page === 'brand' || route.page === 'print'
      ? brands.find((b) => b.id === route.brandId)
      : undefined
  const scope = brand ? [brand] : brands
  const lastRun = scope
    .flatMap((b) => b.profiles.map((p) => p.last_run_at))
    .filter(Boolean)
    .sort()
    .at(-1)

  const state: AppState = {
    brands,
    reload,
    running,
    version,
    openUpdate: (brandId) =>
      brandId && brands.find((b) => b.id === brandId)?.my_role !== 'admin'
        ? setToast(t("Only this brand's admins can run updates."))
        : setUpdate({ open: true, brandId }),
    notify: setToast,
    mode,
    me,
  }
  const canRun = me.super || me.memberships.some((m) => m.role === 'admin')
  const manages = canRun
  const rail = useRail(RAIL_IDS)

  if (route.page === 'print')
    return loaded && brand ? (
      new URLSearchParams(location.search).get('kind') === 'bad' ? (
        <PrintBad brand={brand} />
      ) : Number(new URLSearchParams(location.search).get('campaign')) > 0 ? (
        <PrintCampaign
          brand={brand}
          campaignId={Number(new URLSearchParams(location.search).get('campaign'))}
        />
      ) : (
        <PrintReport brand={brand} />
      )
    ) : null

  // What every page header carries on its right: freshness, the view switch and the one red action.
  const actions = (
    <>
      <button class="sm-kbd-btn" type="button" onClick={() => setPalette(true)}>
        <Icon name="search" size={14} /> {t('Search')} <kbd>⌘K</kbd>
      </button>
      <div class="g-segmented sm-seg sm-mode" role="radiogroup" aria-label={t('View')}>
        {(['visual', 'json'] as const).map((m) => (
          <button
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => {
              setMode(m)
              saveMode(m)
            }}
          >
            {m === 'visual' ? t('Visual') : 'JSON'}
          </button>
        ))}
      </div>
      {canRun &&
        route.page !== 'people' &&
        route.page !== 'activity' &&
        route.page !== 'settings' &&
        (!brand || brand.my_role === 'admin') && (
          <button
            class="g-btn g-btn--primary g-btn--sm"
            type="button"
            disabled={!brands.length || !!running}
            onClick={() => setUpdate({ open: true, brandId: brand?.id })}
          >
            {t('Update')}
          </button>
        )}
    </>
  )
  const page = { ...state, actions }

  return (
    <div class={`sm-shell${navOpen ? ' is-nav-open' : ''}${rail.pinned ? ' is-rail-pinned' : ''}`}>
      <aside class="sm-nav" aria-label={t('Navigation')}>
        <div class={`sm-rail${rail.expanded ? ' is-expanded' : ''}`} {...rail.railProps}>
          <div class="sm-rail__head">
            <a class="sm-rail__logo" href="/" aria-label={t('SocialMonitor, all brands')}>
              <Mark />
            </a>
            <button
              class="sm-rail__pin"
              type="button"
              aria-pressed={rail.pinned}
              aria-label={rail.pinned ? t('Unpin the rail') : t('Pin the rail')}
              title={rail.pinned ? t('Unpin the rail') : t('Pin the rail')}
              onClick={rail.togglePin}
            >
              <PinGlyph />
            </button>
          </div>
          {rail.order.map((id) => {
            const [icon, label, href, page] = RAIL[id]
            if ((id === 'people' || id === 'activity') && !manages) return null
            return (
              <a
                {...rail.dragProps(id)}
                class="sm-rail__btn"
                href={href}
                aria-current={route.page === page ? 'page' : undefined}
                aria-label={t(label)}
                onClick={() => !rail.pinned && rail.collapse()}
              >
                <Icon name={icon} size={18} />
                <span class="sm-rail__label g-rail__label">{t(label)}</span>
                {id === 'home' && brands.some((b) => (b.counts.needs_reply ?? 0) > 0) && (
                  <span class="sm-rail__dot" aria-hidden="true" />
                )}
              </a>
            )
          })}
          <span class="sm-rail__spacer" />
          <button
            class="sm-rail__btn"
            type="button"
            aria-label={t('Search and jump (⌘K)')}
            onClick={() => {
              rail.collapse()
              setPalette(true)
            }}
          >
            <Icon name="search" size={18} />
            <span class="sm-rail__label g-rail__label">{t('Search')}</span>
          </button>
          <div class="sm-rail__me">
            <Menu
              label={t('Account')}
              align="start"
              items={[
                { label: me.name || me.email, onSelect: () => navigate('/settings') },
                { label: t('Sign out'), onSelect: () => void signOut() },
              ]}
            >
              <span class="sm-nav__avatar" aria-hidden="true">
                {(me.name || me.email).slice(0, 1).toUpperCase()}
              </span>
              <span class="sm-rail__label g-rail__label">{me.name || me.email}</span>
            </Menu>
          </div>
        </div>

        <div class="sm-navpanel">
          <div class="sm-navpanel__head">
            <b>
              {route.page === 'people'
                ? t('People')
                : route.page === 'settings'
                  ? t('Settings')
                  : t('Brands')}
            </b>
            <button
              class="sm-navpanel__icon"
              type="button"
              aria-label={t('Search and jump (⌘K)')}
              onClick={() => setPalette(true)}
            >
              <Icon name="search" size={15} />
            </button>
            {me.super && (
              <a
                class="sm-navpanel__icon"
                href="/new"
                aria-label={t('Add a brand')}
                title={t('Add a brand')}
              >
                <Icon name="add" size={15} />
              </a>
            )}
            <button
              class="sm-navpanel__icon sm-nav__close"
              type="button"
              aria-label={t('Close menu')}
              onClick={() => setNavOpen(false)}
            >
              <Icon name="close" size={15} />
            </button>
          </div>
          {route.page === 'settings' ? (
            <nav class="sm-nav__list" onClick={() => setNavOpen(false)}>
              {SETTINGS_PARTS.filter(([k]) => k !== 'workspace' || me.super).map(([k, text]) => (
                <button
                  class="sm-nav__item"
                  type="button"
                  onClick={() =>
                    document
                      .getElementById(`settings-${k}`)
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                >
                  <Icon
                    name={k === 'general' ? 'settings' : k === 'account' ? 'lock' : 'layers'}
                    size={15}
                  />
                  <span class="sm-nav__name">{t(text)}</span>
                </button>
              ))}
            </nav>
          ) : (
            <nav class="sm-nav__list" onClick={() => setNavOpen(false)}>
              <a
                class="sm-nav__item"
                href="/"
                aria-current={route.page === 'home' ? 'page' : undefined}
              >
                <Icon name="grid" size={15} />
                <span class="sm-nav__name">{t('All brands')}</span>
                <span class="sm-nav__num g-num">{brands.length}</span>
              </a>
              {brands.length > 1 && (
                <a
                  class="sm-nav__item"
                  href="/compare"
                  aria-current={route.page === 'compare' ? 'page' : undefined}
                >
                  <Icon name="layers" size={15} />
                  <span class="sm-nav__name">{t('Compare brands')}</span>
                </a>
              )}
              <p class="sm-nav__group">{t('Brands')}</p>
              {brands.map((b) => {
                const open = brand?.id === b.id
                const waiting = b.counts.needs_reply ?? 0
                return (
                  <div class={`sm-nav__brand${open ? ' is-open' : ''}`}>
                    <a
                      class="sm-nav__item"
                      href={`/b/${b.id}/overview`}
                      aria-current={
                        open && route.page === 'brand' && route.tab === 'overview'
                          ? 'page'
                          : undefined
                      }
                    >
                      <span class="sm-nav__initial" aria-hidden="true">
                        {b.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span class="sm-nav__name">{b.name}</span>
                      {waiting > 0 ? (
                        <span class="sm-nav__count g-num" title={t('Waiting for an answer')}>
                          {waiting}
                        </span>
                      ) : (
                        <span class="sm-nav__num g-num">{fmt(b.counts.total ?? 0)}</span>
                      )}
                    </a>
                    {open && route.page === 'brand' && (
                      <div class="sm-nav__sub">
                        {tabsFor(b, me.super).map(([k, text]) => (
                          <a
                            class="sm-nav__item"
                            href={`/b/${b.id}/${k}`}
                            aria-current={route.tab === k ? 'page' : undefined}
                          >
                            <Icon name={TAB_ICON[k]} size={15} />
                            <span class="sm-nav__name">{t(text)}</span>
                            {k === 'comments' && (
                              <span class="sm-nav__num g-num">{fmt(b.counts.total ?? 0)}</span>
                            )}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </nav>
          )}
          <div class="sm-navpanel__foot">
            <span class="sm-live-dot" aria-hidden="true" data-on={running ? '1' : undefined} />
            <span class="sm-navpanel__status">
              {running ? t('Reading…') : t('Updated {when}', { when: ago(lastRun) })}
            </span>
          </div>
        </div>
      </aside>
      <button
        class="sm-nav__scrim"
        type="button"
        aria-label={t('Close menu')}
        onClick={() => setNavOpen(false)}
      />

      <div class="sm-main">
        <button
          class="g-icon-btn sm-nav__open"
          type="button"
          aria-label={t('Menu')}
          onClick={() => setNavOpen(true)}
        >
          <Icon name="menu" />
        </button>
        {!loaded ? null : route.page === 'people' && manages ? (
          <People {...page} />
        ) : route.page === 'compare' ? (
          <Compare {...page} />
        ) : route.page === 'activity' && manages ? (
          <Activity {...page} />
        ) : route.page === 'settings' ? (
          <SettingsPage {...page} />
        ) : route.page === 'brand' && brand ? (
          <BrandPage {...page} brand={brand} tab={route.tab} />
        ) : (
          <Home {...page} adding={route.page === 'new'} />
        )}
      </div>

      <RunNotice
        running={running}
        finished={finished}
        brands={brands}
        version={version}
        onClose={() => setFinished(null)}
      />
      <UpdateSheet
        open={update.open}
        brandId={update.brandId}
        onClose={() => setUpdate({ open: false })}
        {...state}
      />
      {askSecond && (
        <Modal title={t('Protect your super admin account')} onClose={later}>
          <div class="sm-ask">
            <h2>{t('Protect your super admin account')}</h2>
            <p>
              {t(
                'You can change everything in SocialMonitor, so add a passkey or an authenticator app. Until then, you sign in with a code by email.',
              )}
            </p>
            <div class="sm-sheet__actions">
              <button
                class="g-btn g-btn--primary"
                type="button"
                autofocus
                onClick={() => {
                  later()
                  navigate('/settings')
                }}
              >
                {t('Add one now')}
              </button>
              <button class="g-btn g-btn--ghost" type="button" onClick={later}>
                {t('Later')}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {palette && (
        <Palette
          {...state}
          brand={brand}
          manages={manages}
          onClose={() => setPalette(false)}
          openSettings={() => navigate('/settings')}
          openUpdate={(id) => setUpdate({ open: true, brandId: id })}
        />
      )}
      {toast && (
        <div class="g-toast sm-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}

const NET_NAME: Record<string, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
}

/**
 * The running update, in the corner of every page: what it reads now, a progress bar and Stop.
 * It follows the run on the server, so leaving a page or reopening the dashboard changes nothing.
 * When it ends, it links to its report until closed.
 */
function RunNotice({
  running,
  finished,
  brands,
  version,
  onClose,
}: {
  running: RunRow | null
  finished: RunRow | null
  brands: BrandRow[]
  version: number
  onClose: () => void
}) {
  const [stopping, setStopping] = useState(false)
  const [details, setDetails] = useState<number | null>(null)
  useEffect(() => setStopping(false), [running?.id])
  const sheet = details !== null && (
    <RunActivity runId={details} version={version} open onClose={() => setDetails(null)} />
  )
  if (running) {
    const p = readProgress(running)
    const share = progressShare(p)
    const text =
      p.step === 'sort'
        ? t('Sorting comments with AI: post {done} of {total}', {
            done: (p.done ?? 0) + 1,
            total: p.total ?? 0,
          })
        : p.brand
          ? `${p.brand} · ${NET_NAME[p.network ?? ''] ?? ''}${p.total ? ` · ${t('post {done} of {total}', { done: (p.done ?? 0) + 1, total: p.total })}` : ''}`
          : t('Starting…')
    return (
      <div class="sm-run" role="status">
        <div class="sm-run__head">
          <b>{p.step === 'sort' ? t('Almost done') : t('Updating')}</b>
          {p.profiles && p.step !== 'sort' ? (
            <span class="sm-quiet">
              {t('account {n} of {total}', { n: p.profile ?? 1, total: p.profiles })}
            </span>
          ) : null}
          <button
            class="sm-textbtn"
            type="button"
            disabled={stopping}
            onClick={() => {
              setStopping(true)
              void api.post(`/api/runs/${running.id}/stop`).catch(() => setStopping(false))
            }}
          >
            {stopping ? t('Stopping…') : t('Stop')}
          </button>
        </div>
        <button
          class="sm-run__open"
          type="button"
          aria-label={t('Show what the update is doing')}
          onClick={() => setDetails(running.id)}
        >
          <span class="sm-run__text">{text}</span>
          <span class="sm-run__bar">
            <span style={{ width: `${Math.max(3, Math.round(share * 100))}%` }} />
          </span>
          <span class="sm-run__more">{t('Show details')}</span>
        </button>
        {sheet}
      </div>
    )
  }
  if (!finished) return sheet || null
  const scope = JSON.parse(finished.scope || '{}') as { brandIds?: number[] }
  const brandId = scope.brandIds?.find((id) => brands.some((b) => b.id === id))
  return (
    <div class="sm-run sm-run--done" role="status">
      <div class="sm-run__head">
        <b>
          {finished.status === 'stopped'
            ? t('Update stopped')
            : finished.status === 'error'
              ? t('Update failed')
              : finished.status === 'postponed'
                ? t('Update postponed')
                : t('Update finished')}
        </b>
        <button class="g-icon-btn" type="button" aria-label={t('Close')} onClick={onClose}>
          <Icon name="close" size={14} />
        </button>
      </div>
      <div class="sm-run__links">
        {brandId && (
          <a class="sm-run__link" href={`/b/${brandId}/reports`} onClick={onClose}>
            {t('Open the report')}
          </a>
        )}
        <button class="sm-textbtn" type="button" onClick={() => setDetails(finished.id)}>
          {t('What happened')}
        </button>
      </div>
      {sheet}
    </div>
  )
}
