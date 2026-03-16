import { useRouter } from 'next/router'
import { useCallback } from 'react'

import locales from '../../locales'

export function useTranslation(scope?: string) {
  const router = useRouter()
  const locale = router?.locale || 'zh-CN'

  return useCallback(
    (key: string) => {
      const localeData = locales[locale as keyof typeof locales] as Record<string, string> | undefined
      if (!localeData) return key
      return localeData[scope ? `${scope}.${key}` : key] as string
    },
    [locale, scope],
  )
}
