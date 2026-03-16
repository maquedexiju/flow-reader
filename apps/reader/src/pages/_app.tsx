import './styles.css'
import '../styles/scroll.css'
import 'react-photo-view/dist/react-photo-view.css'

import { LiteralProvider } from '@literal-ui/core'
import { ErrorBoundary } from '@sentry/nextjs'
import type { AppProps } from 'next/app'
import { useRouter } from 'next/router'
import { RecoilRoot } from 'recoil'
import { useEffect } from 'react'

import { Layout, Theme } from '../components'
import { PWAInstallPrompt } from '../components/PWAInstallPrompt'

export default function MyApp({ Component, pageProps }: AppProps) {
  const router = useRouter()

  useEffect(() => {
    console.log('[PWA Debug] [_app] App mounted')
    console.log('[PWA Debug] [_app] Current path:', router.pathname)
    console.log('[PWA Debug] [_app] Display mode:', window.matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'browser')
  }, [router.pathname])

  if (router.pathname === '/success') return <Component {...pageProps} />

  return (
    <ErrorBoundary fallback={<Fallback />}>
      <LiteralProvider>
        <RecoilRoot>
          <Theme />
          <Layout>
            <Component {...pageProps} />
          </Layout>
          <PWAInstallPrompt />
        </RecoilRoot>
      </LiteralProvider>
    </ErrorBoundary>
  )
}

const Fallback: React.FC = () => {
  return <div>Something went wrong.</div>
}
