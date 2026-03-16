import { Overlay } from '@literal-ui/core'
import clsx from 'clsx'
import { ComponentProps, useEffect, useState, createContext, useContext, useMemo, useCallback } from 'react'
import { IconType } from 'react-icons'
import {
  MdFormatUnderlined,
  MdOutlineImage,
  MdSearch,
  MdToc,
  MdTimeline,
  MdMenu,
  MdClose,
} from 'react-icons/md'
import { RiFontSize, RiHome6Line, RiSettings5Line, RiRobotLine } from 'react-icons/ri'
import { useRecoilState } from 'recoil'

import {
  Env,
  Action,
  useAction,
  useBackground,
  useColorScheme,
  useMobile,
  useSetAction,
  useTranslation,
} from '../hooks'
import { reader, useReaderSnapshot } from '../models'
import { navbarState } from '../state'
import { activeClass } from '../styles'

import { SplitView, useSplitViewItem } from './base'
import { Settings } from './pages'
import { AnnotationView } from './viewlets/AnnotationView'
import { ImageView } from './viewlets/ImageView'
import { SearchView } from './viewlets/SearchView'
import { TimelineView } from './viewlets/TimelineView'
import { TocView } from './viewlets/TocView'
import { TypographyView } from './viewlets/TypographyView'
import { AIView } from './viewlets/AIView'

// 移动端菜单状态上下文
interface MobileMenuContextType {
  closeAllMenus: () => void
}
const MobileMenuContext = createContext<MobileMenuContextType>({ closeAllMenus: () => {} })
export const useMobileMenu = () => useContext(MobileMenuContext)

export const Layout: React.FC = ({ children }) => {
  useColorScheme()

  const [ready, setReady] = useState(false)
  const setAction = useSetAction()
  const mobile = useMobile()
  const [action] = useAction()
  const [navbarVisible, setNavbarVisible] = useRecoilState(navbarState)

  // 移动端侧边栏状态
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

  // 关闭所有菜单的回调
  const closeAllMenus = useCallback(() => {
    // 关闭侧边栏
    if (action) {
      setSidebarCollapsed(true)
    }
    // 关闭底部导航栏
    if (navbarVisible) {
      setNavbarVisible(false)
    }
    // 取消菜单选中状态
    if (action) {
      setAction(undefined)
    }
  }, [action, navbarVisible, setNavbarVisible, setAction])

  // 当 action 变化时重置侧边栏状态
  useEffect(() => {
    if (mobile && action) {
      setSidebarCollapsed(false)
    }
  }, [action, mobile])

  useEffect(() => {
    if (mobile === undefined) return
    setAction(mobile ? undefined : 'toc')
    setReady(true)
  }, [mobile, setAction])

  const menuContextValue = useMemo(() => ({ closeAllMenus }), [closeAllMenus])

  return (
    <MobileMenuContext.Provider value={menuContextValue}>
      <div id="layout" className="select-none">
        <SplitView>
          {mobile === false && <ActivityBar />}
          {mobile === true && <NavigationBar />}
          {ready && <SideBar collapsed={sidebarCollapsed} setCollapsed={setSidebarCollapsed} />}
          {ready && <Reader>{children}</Reader>}
        </SplitView>
      </div>
    </MobileMenuContext.Provider>
  )
}

interface IAction {
  name: string
  title: string
  Icon: IconType
  env: number
}
interface IViewAction extends IAction {
  name: Action
  View: React.FC<any>
}

const viewActions: IViewAction[] = [
  {
    name: 'toc',
    title: 'toc',
    Icon: MdToc,
    View: TocView,
    env: Env.Desktop | Env.Mobile,
  },
  {
    name: 'search',
    title: 'search',
    Icon: MdSearch,
    View: SearchView,
    env: Env.Desktop | Env.Mobile,
  },
  {
    name: 'annotation',
    title: 'annotation',
    Icon: MdFormatUnderlined,
    View: AnnotationView,
    env: Env.Desktop | Env.Mobile,
  },
  {
    name: 'ai',
    title: 'ai',
    Icon: RiRobotLine,
    View: AIView,
    env: Env.Desktop | Env.Mobile,
  },
  {
    name: 'image',
    title: 'image',
    Icon: MdOutlineImage,
    View: ImageView,
    env: Env.Desktop,
  },
  {
    name: 'timeline',
    title: 'timeline',
    Icon: MdTimeline,
    View: TimelineView,
    env: Env.Desktop,
  },
  {
    name: 'typography',
    title: 'typography',
    Icon: RiFontSize,
    View: TypographyView,
    env: Env.Desktop | Env.Mobile,
  },
]

const ActivityBar: React.FC = () => {
  useSplitViewItem(ActivityBar, {
    preferredSize: 48,
    minSize: 48,
    maxSize: 48,
  })
  return (
    <div className="ActivityBar flex flex-col justify-between">
      <ViewActionBar env={Env.Desktop} />
      <PageActionBar env={Env.Desktop} />
    </div>
  )
}

interface EnvActionBarProps extends ComponentProps<'div'> {
  env: Env
}

function ViewActionBar({ className, env }: EnvActionBarProps) {
  const [action, setAction] = useAction()
  const t = useTranslation()

  return (
    <ActionBar className={className}>
      {viewActions
        .filter((a) => a.env & env)
        .map(({ name, title, Icon }) => {
          const active = action === name
          return (
            <Action
              title={t(`${title}.title`)}
              Icon={Icon}
              active={active}
              onClick={() => setAction(active ? undefined : name)}
              key={name}
            />
          )
        })}
    </ActionBar>
  )
}

function PageActionBar({ env }: EnvActionBarProps) {
  const mobile = useMobile()
  const [action, setAction] = useState('Home')
  const t = useTranslation()

  interface IPageAction extends IAction {
    Component?: React.FC
    disabled?: boolean
  }

  const pageActions: IPageAction[] = useMemo(
    () => [
      {
        name: 'home',
        title: 'home',
        Icon: RiHome6Line,
        env: Env.Mobile,
      },
      {
        name: 'settings',
        title: 'settings',
        Icon: RiSettings5Line,
        Component: Settings,
        env: Env.Desktop | Env.Mobile,
      },
    ],
    [],
  )

  return (
    <ActionBar>
      {pageActions
        .filter((a) => a.env & env)
        .map(({ name, title, Icon, Component, disabled }, i) => (
          <Action
            title={t(`${title}.title`)}
            Icon={Icon}
            active={mobile ? action === name : undefined}
            disabled={disabled}
            onClick={() => {
              Component ? reader.addTab(Component) : reader.clear()
              setAction(name)
            }}
            key={i}
          />
        ))}
    </ActionBar>
  )
}

function NavigationBar() {
  const r = useReaderSnapshot()
  const readMode = r.focusedTab?.isBook
  const [visible, setVisible] = useRecoilState(navbarState)

  return (
    <div className="NavigationBar bg-surface border-surface-variant fixed inset-x-0 bottom-0 z-10 border-t">
      {readMode ? (
        <ViewActionBar
          env={Env.Mobile}
          className={clsx(visible || 'hidden')}
        />
      ) : (
        <PageActionBar env={Env.Mobile} />
      )}
    </div>
  )
}

interface ActionBarProps extends ComponentProps<'ul'> {}
function ActionBar({ className, ...props }: ActionBarProps) {
  return (
    <ul className={clsx('ActionBar flex sm:flex-col', className)} {...props} />
  )
}

interface ActionProps extends ComponentProps<'button'> {
  Icon: IconType
  active?: boolean
}
const Action: React.FC<ActionProps> = ({
  className,
  Icon,
  active,
  ...props
}) => {
  const mobile = useMobile()
  return (
    <button
      className={clsx(
        'Action relative flex h-12 w-12 flex-1 items-center justify-center sm:flex-initial',
        active ? 'text-on-surface-variant' : 'text-outline/70',
        props.disabled ? 'text-on-disabled' : 'hover:text-on-surface-variant ',
        className,
      )}
      {...props}
    >
      {active &&
        (mobile || (
          <div
            className={clsx('absolute', 'inset-y-0 left-0 w-0.5', activeClass)}
          />
        ))}
      <Icon size={28} />
    </button>
  )
}

interface SideBarProps {
  collapsed: boolean
  setCollapsed: (collapsed: boolean) => void
}

const SideBar: React.FC<SideBarProps> = ({ collapsed, setCollapsed }) => {
  const [action, setAction] = useAction()
  const mobile = useMobile()
  const t = useTranslation()

  const { size } = useSplitViewItem('SideBar', {
    preferredSize: 400,
    minSize: 280,
    visible: !!action && !collapsed,
  })

  return (
    <>
      {action && mobile && !collapsed && (
        <Overlay
          className="!pointer-events-none !bg-black/20"
          onClick={() => setCollapsed(true)}
        />
      )}
      <div
        className={clsx(
          'SideBar bg-surface flex flex-col transition-transform duration-200',
          !action && '!hidden',
          mobile && collapsed && 'translate-x-full',
          mobile ? 'absolute inset-y-0 right-0 z-10' : '',
        )}
        style={{ width: mobile ? '80%' : size }}
      >
        {/* 移动端收起按钮 */}
        {mobile && action && (
          <button
            onClick={() => {
              setCollapsed(true)
              setAction(undefined)
            }}
            className="absolute left-2 top-2 z-20 rounded p-1 text-outline hover:bg-outline/10"
          >
            <MdClose size={20} />
          </button>
        )}
        {/* 移动端展开按钮（收起状态显示） */}
        {mobile && action && collapsed && (
          <button
            onClick={() => setCollapsed(false)}
            className="absolute right-0 top-1/2 z-10 -translate-x-full rounded-l-lg bg-surface p-2 text-on-surface-variant shadow-lg"
          >
            <MdMenu size={20} />
          </button>
        )}
        {viewActions.map(({ name, title, View }) => (
          <View
            key={name}
            name={t(`${name}.title`)}
            title={t(`${title}.title`)}
            className={clsx(name !== action && '!hidden')}
          />
        ))}
      </div>
    </>
  )
}

interface ReaderProps extends ComponentProps<'div'> {}
const Reader: React.FC = ({ children, className, ...props }: ReaderProps) => {
  useSplitViewItem(Reader, {
    preferredSize: 800,
    minSize: 400,
  })
  const [bg] = useBackground()

  const r = useReaderSnapshot()
  const readMode = r.focusedTab?.isBook

  return (
    <div
      className={clsx(
        'Reader flex-1 overflow-hidden',
        readMode || 'mb-12 sm:mb-0',
        bg,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

// 移动端浮动菜单按钮已移除

