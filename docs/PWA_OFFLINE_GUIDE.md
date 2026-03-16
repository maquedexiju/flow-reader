# PWA 离线使用指南

本文档说明 Flow 阅读器的 PWA 离线功能及缓存策略设计。

## 缓存策略概览

### 1. 页面导航 (HTML)
**策略**: `NetworkFirst` (网络优先)

| 资源类型 | 缓存名称 | 条目数 | 过期时间 | 网络超时 |
|---------|---------|--------|---------|---------|
| 根路径 `/` | start-page | 1 | 7天 | 3秒 |
| 多语言首页 | i18n-pages | 4 | 7天 | 3秒 |
| 阅读器页面 | reader-pages | 50 | 30天 | 3秒 |

**原理**:
- 优先尝试从网络获取最新内容
- 网络失败或超时时，立即返回缓存
- 确保用户始终看到最新内容，但离线时仍可阅读

### 2. 静态资源 (JS/CSS)
**策略**: `CacheFirst` (缓存优先)

| 资源类型 | 缓存名称 | 条目数 | 过期时间 |
|---------|---------|--------|---------|
| Next.js 静态资源 | next-static | 200 | 1年 |

**原理**:
- 构建时生成的资源文件名包含 hash，永不改变
- 直接从缓存读取，无需网络请求
- Service Worker 安装时预缓存

### 3. 图片资源
**策略**: `StaleWhileRevalidate` (先返回缓存，后台更新)

| 资源类型 | 缓存名称 | 条目数 | 过期时间 |
|---------|---------|--------|---------|
| Next.js 优化图片 | next-image | 100 | 30天 |
| 普通图片 | images | 100 | 60天 |

**原理**:
- 立即返回缓存的图片，页面渲染不等待
- 后台自动更新缓存（如果有新版本）
- 适合不频繁更新的资源

### 4. 字体资源
**策略**: `CacheFirst` (缓存优先)

| 资源类型 | 缓存名称 | 条目数 | 过期时间 |
|---------|---------|--------|---------|
| Google Fonts | google-fonts | 20 | 1年 |

### 5. PWA 核心文件
**策略**: `StaleWhileRevalidate` / `CacheFirst`

| 资源类型 | 策略 | 缓存名称 | 过期时间 |
|---------|------|---------|---------|
| manifest.json | StaleWhileRevalidate | manifest | 1天 |
| 图标 | CacheFirst | static-assets | 1年 |

### 6. EPUB 书籍文件
**策略**: `CacheFirst` (缓存优先)

| 资源类型 | 缓存名称 | 条目数 | 过期时间 |
|---------|---------|--------|---------|
| EPUB/ZIP 文件 | epub-files | 100 | 1年 |

**特殊配置**:
- 支持 Range 请求（断点续传）
- 大文件缓存，避免重复下载

### 7. API 请求
**策略**: `NetworkFirst` (网络优先)

| 资源类型 | 缓存名称 | 条目数 | 过期时间 |
|---------|---------|--------|---------|
| API 响应 | api-cache | 100 | 7天 |

## 离线功能特性

### 1. 智能预缓存
Service Worker 安装时自动预缓存：
- 应用 shell (JS/CSS)
- 首页 (`/`)
- 多语言首页 (`/zh-CN`, `/en-US`)
- 关键图标和资源

### 2. 离线回退页面
当所有缓存都失败时显示 `/offline.html`：
- 友好的离线提示
- 显示最近阅读的书籍
- 一键返回书架
- 自动检测网络恢复

### 3. 缓存管理
通过 `usePWA` hook 提供：
- 实时缓存信息查看
- 存储空间监控
- 手动清理过期缓存
- 预缓存关键资源

### 4. 背景同步（待实现）
```typescript
// 保存操作到后台同步队列
if ('sync' in registration) {
  await registration.sync.register('sync-books');
}
```

## 使用建议

### 首次使用（在线）
1. 访问应用，确保所有资源加载完成
2. 等待 Service Worker 安装（看控制台日志）
3. 浏览几本 EPUB 书籍，让它们被缓存

### 离线前准备
```typescript
// 在应用中预缓存关键资源
const { precacheCriticalResources } = usePWA();

// 在用户即将离线前调用
useEffect(() => {
  // 预缓存首页和关键资源
  precacheCriticalResources();
}, []);
```

### 监控缓存状态
```typescript
const {
  isOnline,      // 是否在线
  isReady,       // Service Worker 是否就绪
  cacheInfo,     // 缓存信息列表
  storageInfo,   // 存储空间使用情况
  formatBytes,   // 格式化字节
} = usePWA();

// 显示缓存信息
{cacheInfo.map(cache => (
  <div key={cache.name}>
    {cache.name}: {formatBytes(cache.size)} ({cache.itemCount} 项)
  </div>
))}

// 显示存储空间
{storageInfo && (
  <div>
    已用: {formatBytes(storageInfo.usage)} / {formatBytes(storageInfo.quota)}
    ({storageInfo.percent}%)
  </div>
)}
```

### 清理缓存
```typescript
const { cleanupCaches, refreshCacheInfo } = usePWA();

// 清理过期缓存
await cleanupCaches();

// 刷新缓存信息
await refreshCacheInfo();
```

## 常见问题

### Q: 为什么离线时某些页面无法访问？
A: 只有访问过的页面才会被缓存。首次访问需要在线，之后才能离线访问。

### Q: EPUB 文件缓存会过期吗？
A: EPUB 缓存有效期为 1 年，通常不会自动过期。如需清理，可手动调用 `cleanupCaches()`。

### Q: 如何知道 Service Worker 是否激活？
A: 使用 `usePWA` 的 `isReady` 状态：
```typescript
const { isReady } = usePWA();
if (isReady) {
  console.log('PWA 已就绪，支持离线使用');
}
```

### Q: 存储空间满了怎么办？
A: 系统会自动清理最旧的缓存，但建议定期手动清理：
```typescript
const { cleanupCaches, storageInfo } = usePWA();

// 当使用率超过 80% 时清理
useEffect(() => {
  if (storageInfo && storageInfo.percent > 80) {
    cleanupCaches();
  }
}, [storageInfo]);
```

### Q: 如何强制更新 Service Worker？
A: 使用 `clear-sw.js`：
```javascript
// 在控制台执行
fetch('/clear-sw.js').then(() => location.reload());
```

## 性能优化建议

1. **延迟加载非关键资源**: 只预缓存首页，其他页面按需缓存
2. **定期清理**: 建议每月清理一次过期缓存
3. **监控存储**: 在设置页显示存储使用情况
4. **智能预加载**: 预测用户行为，预加载可能阅读的 EPUB

## 调试技巧

### Chrome DevTools
1. **Application > Service Workers**: 查看 SW 状态
2. **Application > Cache Storage**: 查看缓存内容
3. **Network**: 勾选 "Offline" 模拟离线环境

### 控制台命令
```javascript
// 查看所有缓存
await caches.keys();

// 查看特定缓存内容
const cache = await caches.open('epub-files');
await cache.keys();

// 清理所有缓存
await Promise.all(
  (await caches.keys()).map(name => caches.delete(name))
);

// 获取存储估算
await navigator.storage.estimate();
```

## 相关文件

- `next.config.js`: PWA 和 Workbox 配置
- `public/offline.html`: 离线回退页面
- `src/hooks/usePWA.ts`: PWA 状态管理 hook
- `public/sw.js`: 生成的 Service Worker
