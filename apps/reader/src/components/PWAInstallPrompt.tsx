import { MdAddToHomeScreen, MdClose, MdOfflineBolt, MdWifiOff } from 'react-icons/md'
import { useEffect, useState } from 'react'
import { usePWA } from '../hooks/usePWA'
import { Button } from './Button'

const PWA_LOG = '[PWA Debug]'

export function PWAInstallPrompt() {
  const { isInstallable, isStandalone, isOnline, installPWA } = usePWA()
  const [showPrompt, setShowPrompt] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [showOfflineToast, setShowOfflineToast] = useState(false)

  // 延迟显示安装提示，避免打扰用户
  useEffect(() => {
    console.log(`${PWA_LOG} [InstallPrompt] isInstallable:`, isInstallable, 'isStandalone:', isStandalone, 'dismissed:', dismissed)

    if (!isInstallable || isStandalone || dismissed) {
      console.log(`${PWA_LOG} [InstallPrompt] Prompt will not show. Reason:`, {
        notInstallable: !isInstallable,
        isStandalone,
        dismissed,
      })
      return
    }

    // 检查是否已经提示过（使用 localStorage）
    const hasPrompted = localStorage.getItem('flow-pwa-prompt-dismissed')
    console.log(`${PWA_LOG} [InstallPrompt] Previously dismissed:`, hasPrompted)
    if (hasPrompted === 'true') {
      console.log(`${PWA_LOG} [InstallPrompt] Not showing because user previously dismissed`)
      return
    }

    console.log(`${PWA_LOG} [InstallPrompt] Will show prompt in 5 seconds...`)
    const timer = setTimeout(() => {
      console.log(`${PWA_LOG} [InstallPrompt] Showing install prompt now`)
      setShowPrompt(true)
    }, 5000) // 5秒后显示

    return () => clearTimeout(timer)
  }, [isInstallable, isStandalone, dismissed])

  // 监听离线状态变化
  useEffect(() => {
    console.log(`${PWA_LOG} [InstallPrompt] Online status changed:`, isOnline)
    if (!isOnline) {
      setShowOfflineToast(true)
      const timer = setTimeout(() => setShowOfflineToast(false), 3000)
      return () => clearTimeout(timer)
    }
  }, [isOnline])

  const handleDismiss = () => {
    console.log(`${PWA_LOG} [InstallPrompt] User dismissed install prompt`)
    setShowPrompt(false)
    setDismissed(true)
    localStorage.setItem('flow-pwa-prompt-dismissed', 'true')
  }

  const handleInstall = async () => {
    console.log(`${PWA_LOG} [InstallPrompt] User clicked install button`)
    await installPWA()
    setShowPrompt(false)
  }

  console.log(`${PWA_LOG} [InstallPrompt] Render: isInstallable=${isInstallable}, isStandalone=${isStandalone}, showPrompt=${showPrompt}`)

  // 如果不可安装或已安装，不显示
  if (!isInstallable || isStandalone) {
    return (
      <>
        {/* 离线提示 Toast */}
        {showOfflineToast && (
          <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 transform">
            <div className="flex items-center gap-2 rounded-lg bg-inverse-surface px-4 py-2 text-inverse-on-surface shadow-lg">
              <MdWifiOff size={18} />
              <span className="typescale-label-medium">已切换到离线模式</span>
            </div>
          </div>
        )}
      </>
    )
  }

  // 安装提示横幅
  if (!showPrompt) return null

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 p-4">
      <div className="mx-auto flex max-w-md items-center gap-4 rounded-xl bg-surface-container-high p-4 shadow-lg">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-primary-container">
          <MdAddToHomeScreen size={24} className="text-on-primary-container" />
        </div>
        <div className="flex-1">
          <h3 className="typescale-title-small text-on-surface">安装 Flow</h3>
          <p className="typescale-body-small text-on-surface-variant">
            添加到主屏幕，离线阅读更流畅
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleDismiss}
            className="rounded-full p-2 text-on-surface-variant hover:bg-surface-variant"
            aria-label="关闭"
          >
            <MdClose size={20} />
          </button>
          <Button variant="primary" compact onClick={handleInstall}>
            安装
          </Button>
        </div>
      </div>
    </div>
  )
}

// 简单的离线指示器（在标题栏或角落显示）
export function OfflineIndicator() {
  const { isOnline, isStandalone } = usePWA()

  console.log(`${PWA_LOG} [OfflineIndicator] isOnline:`, isOnline, 'isStandalone:', isStandalone)

  if (isOnline || !isStandalone) return null

  return (
    <div className="flex items-center gap-1 rounded-full bg-tertiary-container px-2 py-0.5 text-on-tertiary-container typescale-label-small">
      <MdOfflineBolt size={14} />
      <span>离线</span>
    </div>
  )
}
