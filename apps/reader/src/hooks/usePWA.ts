import { useEffect, useState } from 'react'

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[]
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
  prompt(): Promise<void>
}

// PWA 调试日志前缀
const PWA_LOG = '[PWA Debug]'

export function usePWA() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [isInstallable, setIsInstallable] = useState(false)
  const [isStandalone, setIsStandalone] = useState(false)
  const [isOnline, setIsOnline] = useState(true)

  useEffect(() => {
    console.log(`${PWA_LOG} usePWA hook initialized`)

    // 检查是否已安装（standalone 模式）
    const checkStandalone = () => {
      const displayMode = window.matchMedia('(display-mode: standalone)').matches
      const iosStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone === true
      const androidReferrer = document.referrer.includes('android-app://')

      console.log(`${PWA_LOG} Standalone check:`, {
        displayModeStandalone: displayMode,
        iosStandalone,
        androidReferrer,
        userAgent: navigator.userAgent,
      })

      const standalone = displayMode || iosStandalone || androidReferrer
      setIsStandalone(standalone)
      console.log(`${PWA_LOG} isStandalone set to:`, standalone)
    }

    checkStandalone()

    // 监听安装事件
    const handleBeforeInstallPrompt = (e: Event) => {
      console.log(`${PWA_LOG} beforeinstallprompt event fired!`, e)
      e.preventDefault()
      setDeferredPrompt(e as BeforeInstallPromptEvent)
      setIsInstallable(true)
      console.log(`${PWA_LOG} App is now installable, deferredPrompt saved`)
    }

    // 监听应用已安装
    const handleAppInstalled = () => {
      console.log(`${PWA_LOG} appinstalled event fired! App has been installed.`)
      setDeferredPrompt(null)
      setIsInstallable(false)
      setIsStandalone(true)
    }

    // 监听在线状态
    const handleOnline = () => {
      console.log(`${PWA_LOG} Online event fired`)
      setIsOnline(true)
    }
    const handleOffline = () => {
      console.log(`${PWA_LOG} Offline event fired`)
      setIsOnline(false)
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    // 初始在线状态
    setIsOnline(navigator.onLine)
    console.log(`${PWA_LOG} Initial online status:`, navigator.onLine)

    // 检查 Service Worker 状态
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then((registration) => {
        console.log(`${PWA_LOG} Service Worker registration:`, registration)
        if (registration) {
          console.log(`${PWA_LOG} SW scope:`, registration.scope)
          console.log(`${PWA_LOG} SW state:`, registration.installing?.state || registration.waiting?.state || registration.active?.state)
        } else {
          console.log(`${PWA_LOG} No Service Worker registered yet`)
        }
      })
    } else {
      console.log(`${PWA_LOG} Service Worker not supported in this browser`)
    }

    // 检查 Manifest 加载
    const manifestLink = document.querySelector('link[rel="manifest"]') as HTMLLinkElement
    if (manifestLink) {
      console.log(`${PWA_LOG} Manifest link found:`, manifestLink.href)
      fetch(manifestLink.href)
        .then((res) => res.json())
        .then((manifest) => {
          console.log(`${PWA_LOG} Manifest loaded successfully:`, manifest)
        })
        .catch((err) => {
          console.error(`${PWA_LOG} Failed to load manifest:`, err)
        })
    } else {
      console.warn(`${PWA_LOG} No manifest link found in document`)
    }

    return () => {
      console.log(`${PWA_LOG} Cleaning up event listeners`)
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  const installPWA = async () => {
    if (!deferredPrompt) {
      console.warn(`${PWA_LOG} installPWA called but no deferredPrompt available`)
      return
    }

    console.log(`${PWA_LOG} Calling deferredPrompt.prompt()...`)
    deferredPrompt.prompt()
    const { outcome } = await deferredPrompt.userChoice
    console.log(`${PWA_LOG} User choice outcome:`, outcome)

    if (outcome === 'accepted') {
      console.log(`${PWA_LOG} User accepted installation`)
      setDeferredPrompt(null)
      setIsInstallable(false)
    } else {
      console.log(`${PWA_LOG} User dismissed installation`)
    }
  }

  console.log(`${PWA_LOG} Current state:`, { isInstallable, isStandalone, isOnline, hasDeferredPrompt: !!deferredPrompt })

  return {
    deferredPrompt,
    isInstallable,
    isStandalone,
    isOnline,
    installPWA,
  }
}
