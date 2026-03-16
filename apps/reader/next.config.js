const path = require('path')

const withBundleAnalyzer = require('@next/bundle-analyzer')({
  enabled: process.env.ANALYZE === 'true',
})
const { withSentryConfig } = require('@sentry/nextjs')
const withPWA = require('next-pwa')({
  dest: 'public',
  register: true,
  skipWaiting: true,
  // 通过环境变量控制是否禁用 PWA，开发模式默认启用以方便调试
  disable: process.env.PWA_DISABLE === 'true',
  // 开发模式使用 development 模式
  mode: process.env.NODE_ENV === 'development' ? 'development' : 'production',
  // 构建时预缓存页面
  buildExcludes: [/middleware-manifest\.json$/],
  // 自定义 Workbox 配置
  runtimeCaching: [
    // 起始页面 - CacheFirst 确保离线可用（构建时预缓存）
    {
      urlPattern: /^\/$/,
      handler: 'CacheFirst',
      options: {
        cacheName: 'start-page',
        expiration: {
          maxEntries: 1,
          maxAgeSeconds: 7 * 24 * 60 * 60, // 7天
        },
        cacheableResponse: {
          statuses: [0, 200],
        },
      },
    },
    // Next.js 页面导航 - StaleWhileRevalidate
    {
      urlPattern: /\/$/,
      handler: 'StaleWhileRevalidate',
      options: {
        cacheName: 'pages',
        expiration: {
          maxEntries: 10,
          maxAgeSeconds: 24 * 60 * 60, // 24小时
        },
        cacheableResponse: {
          statuses: [0, 200],
        },
      },
    },
    // Next.js 静态资源（JS/CSS）- 已在 precache 中，但双重保险
    {
      urlPattern: /\/_next\/static\/.*/i,
      handler: 'CacheFirst',
      options: {
        cacheName: 'next-static',
        expiration: {
          maxEntries: 200,
          maxAgeSeconds: 365 * 24 * 60 * 60, // 1年（带哈希的长期缓存）
        },
        cacheableResponse: {
          statuses: [0, 200],
        },
      },
    },
    // Next.js 图片优化
    {
      urlPattern: /\/_next\/image\?url=.*/i,
      handler: 'StaleWhileRevalidate',
      options: {
        cacheName: 'next-image',
        expiration: {
          maxEntries: 100,
          maxAgeSeconds: 7 * 24 * 60 * 60,
        },
        cacheableResponse: {
          statuses: [0, 200],
        },
      },
    },
    // Manifest 文件
    {
      urlPattern: /\/manifest\.json$/i,
      handler: 'NetworkFirst',
      options: {
        cacheName: 'manifest',
        expiration: {
          maxEntries: 1,
          maxAgeSeconds: 24 * 60 * 60,
        },
        cacheableResponse: {
          statuses: [0, 200],
        },
      },
    },
    // 图标和静态资源
    {
      urlPattern: /\/(icons|browserconfig\.xml)/i,
      handler: 'CacheFirst',
      options: {
        cacheName: 'static-assets',
        expiration: {
          maxEntries: 20,
          maxAgeSeconds: 60 * 24 * 60 * 60,
        },
        cacheableResponse: {
          statuses: [0, 200],
        },
      },
    },
    // Google Fonts
    {
      urlPattern: /^https:\/\/fonts\.(?:gstatic|googleapis)\.com\/.*/i,
      handler: 'CacheFirst',
      options: {
        cacheName: 'google-fonts',
        expiration: {
          maxEntries: 20,
          maxAgeSeconds: 60 * 24 * 60 * 60,
        },
        cacheableResponse: {
          statuses: [0, 200],
        },
      },
    },
    // EPUB 文件
    {
      urlPattern: /.*\.(?:epub|zip)$/i,
      handler: 'NetworkFirst',
      options: {
        cacheName: 'epub-files',
        expiration: {
          maxEntries: 50,
          maxAgeSeconds: 30 * 24 * 60 * 60,
        },
        cacheableResponse: {
          statuses: [0, 200],
        },
      },
    },
    // 其他所有请求 - NetworkFirst 带离线回退
    {
      urlPattern: /^.*$/,
      handler: 'NetworkFirst',
      options: {
        cacheName: 'fallback',
        expiration: {
          maxEntries: 50,
          maxAgeSeconds: 7 * 24 * 60 * 60,
        },
        cacheableResponse: {
          statuses: [0, 200],
        },
      },
    },
  ],
  // 添加额外预缓存资源（包括 HTML）
  additionalManifestEntries: [
    { url: '/', revision: Date.now().toString() },
  ],
})
const withTM = require('next-transpile-modules')([
  '@flow/internal',
  '@flow/epubjs',
  '@material/material-color-utilities',
])

const IS_DEV = process.env.NODE_ENV === 'development'
const IS_DOCKER = process.env.DOCKER

/**
 * @type {import('@sentry/nextjs').SentryWebpackPluginOptions}
 **/
const sentryWebpackPluginOptions = {
  // Additional config options for the Sentry Webpack plugin. Keep in mind that
  // the following options are set automatically, and overriding them is not
  // recommended:
  //   release, url, org, project, authToken, configFile, stripPrefix,
  //   urlPrefix, include, ignore

  silent: true, // Suppresses all logs
  // For all available options, see:
  // https://github.com/getsentry/sentry-webpack-plugin#options.
}

/**
 * @type {import('next').NextConfig}
 **/
const config = {
  pageExtensions: ['ts', 'tsx'],
  webpack(config) {
    return config
  },
  i18n: {
    locales: ['en-US', 'zh-CN', 'ja-JP'],
    defaultLocale: 'en-US',
  },
  ...(IS_DOCKER && {
    output: 'standalone',
    experimental: {
      outputFileTracingRoot: path.join(__dirname, '../../'),
    },
  }),
}

const base = withPWA(withTM(withBundleAnalyzer(config)))

const dev = base
const docker = base
const prod = withSentryConfig(
  base,
  // Make sure adding Sentry options is the last code to run before exporting, to
  // ensure that your source maps include changes from all other Webpack plugins
  sentryWebpackPluginOptions,
)

module.exports = IS_DEV ? dev : IS_DOCKER ? docker : prod
