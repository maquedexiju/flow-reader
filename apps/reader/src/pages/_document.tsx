import { Html, Head, Main, NextScript } from 'next/document'

export default function Document() {
  return (
    // https://github.com/vercel/next.js/issues/10285
    // Next injects `<style data-next-hide-fouc="true">body{display:none}</style>`,
    // so we should set background on `html`
    <Html className="bg-default">
      <Head>
        <GoogleTagManager />
        <link rel="icon" href="icons/192.png"></link>
        <PWA />
        <PreventFlash />
      </Head>
      <body>
        <GoogleTagManagerNoScript />
        <Main />
        <NextScript />
      </body>
    </Html>
  )
}

function PWA() {
  // 在服务端渲染时执行，但 console 不会显示
  // 添加一个内联脚本在客户端执行
  const pwaDebugScript = `
    (function() {
      const log = (msg, data) => console.log('[PWA Debug] [Document]', msg, data || '');
      log('PWA meta tags injected');

      // 检查所有 PWA 相关的 meta 和 link 标签
      const manifestLink = document.querySelector('link[rel="manifest"]');
      log('Manifest link:', manifestLink ? manifestLink.href : 'NOT FOUND');

      const themeColor = document.querySelector('meta[name="theme-color"]');
      log('Theme color:', themeColor ? themeColor.getAttribute('content') : 'NOT FOUND');

      const appleTouchIcon = document.querySelector('link[rel="apple-touch-icon"]');
      log('Apple touch icon:', appleTouchIcon ? appleTouchIcon.href : 'NOT FOUND');

      const icons = document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]');
      log('Total icons found:', icons.length);
      icons.forEach((icon, i) => log('Icon ' + i + ':', icon.getAttribute('href')));
    })();
  `;

  return (
    <>
      {/* Web App Manifest */}
      <link rel="manifest" href="/manifest.json" />

      {/* Apple Touch Icons */}
      <link rel="apple-touch-icon" href="icons/192.png" />
      <link rel="apple-touch-icon" sizes="152x152" href="icons/192.png" />
      <link rel="apple-touch-icon" sizes="180x180" href="icons/192.png" />
      <link rel="apple-touch-icon" sizes="167x167" href="icons/192.png" />

      {/* Apple Web App */}
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-status-bar-style" content="default" />
      <meta name="apple-mobile-web-app-title" content="Flow" />

      {/* Android Web App */}
      <meta name="mobile-web-app-capable" content="yes" />

      {/* Microsoft Windows Tiles */}
      <meta name="msapplication-TileColor" content="#ffffff" />
      <meta name="msapplication-TileImage" content="icons/192.png" />
      <meta name="msapplication-config" content="browserconfig.xml" />

      {/* Description */}
      <meta name="description" content="Flow - Redefine EPUB reader" />

      {/* Theme Color - 使用 id 以便 JavaScript 动态修改 */}
      <meta id="theme-color" name="theme-color" content="#ffffff" />

      {/* PWA Debug Script */}
      <script dangerouslySetInnerHTML={{ __html: pwaDebugScript }} />
    </>
  )
}

const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID

function GoogleTagManager() {
  if (!GTM_ID) return null
  return (
    // eslint-disable-next-line @next/next/next-script-for-ga
    <script
      dangerouslySetInnerHTML={{
        __html: `
          (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
          new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
          j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
          'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
          })(window,document,'script','dataLayer', '${GTM_ID}');
          `,
      }}
    />
  )
}

function GoogleTagManagerNoScript() {
  if (!GTM_ID) return null
  return (
    <noscript>
      <iframe
        src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`}
        height="0"
        width="0"
        style={{ display: 'none', visibility: 'hidden' }}
      ></iframe>
    </noscript>
  )
}

const background = {
  light: 'white',
  dark: '#24292e',
}

// external import in `_document.tsx` will break fast refresh,
// so move it to `_document.tsx`
function PreventFlash() {
  const setColorScheme = () => {
    const mql = window.matchMedia('(prefers-color-scheme: dark)')
    const scheme = localStorage.getItem('literal-color-scheme') ?? 'system'

    if (scheme === '"dark"' || (scheme === '"system"' && mql.matches)) {
      document.documentElement.classList.toggle('dark', true)
      document
        .querySelector('#theme-color')
        ?.setAttribute('content', background.dark)
    }
  }

  return (
    <>
      <style>{`
        .bg-default, .hover\\:bg-default:hover {
          background: ${background.light};
        }
        .dark.bg-default, .dark .bg-default, .dark .hover\\:bg-default:hover {
          background: ${background.dark};
        }
      `}</style>
      <script
        dangerouslySetInnerHTML={{
          __html: `const background=${JSON.stringify(background)}`,
        }}
      ></script>
      <script
        dangerouslySetInnerHTML={{ __html: `(${setColorScheme})()` }}
      ></script>
    </>
  )
}
