# WebDAV 调试指南

## 问题修复

### 无限重新渲染问题
**问题**：进入设置页面时出现 "Too many re-renders" 错误

**原因**：在组件渲染时直接调用了 `setSelectedProvider`，导致无限循环

**修复**：将配置加载逻辑移到 `useEffect` 中，只在组件挂载时运行一次

## 调试功能

### 1. 设置页面调试模式

在设置页面中，按下 **Ctrl + Shift + D** 可以切换调试模式。

启用后，你会在控制台看到详细的日志信息：
- `[WebDAV Debug] Enabled` - 调试模式已启用
- 提供者的变更日志
- WebDAV 配置加载日志
- 连接测试的详细过程

### 2. 全局 WebDAV 调试

在浏览器控制台中输入：

```javascript
window.__WEBDAV_DEBUG = true
```

这将启用所有 WebDAV 操作的详细日志，包括：
- 配置加载
- HTTP 请求详情
- HTTP 响应详情
- 文件列表解析
- 上传/下载操作

要关闭调试模式：

```javascript
window.__WEBDAV_DEBUG = false
```

### 3. 查看当前状态

在控制台中查看当前配置：

```javascript
// 查看 WebDAV 配置
console.log(JSON.parse(localStorage.getItem('webdav-config')))

// 查看同步提供者
console.log(localStorage.getItem('sync-provider'))
```

## 调试日志说明

### 设置页面日志

- `[Sync] Initial provider from localStorage:` - 从 localStorage 加载的提供者
- `[Sync] Provider changed to:` - 用户切换提供者
- `[WebDAV] Loaded config:` - 加载的 WebDAV 配置（不显示密码）
- `[WebDAV] Attempting connection:` - 尝试连接时的参数
- `[WebDAV] Connection successful!` - 连接成功
- `[WebDAV] Connection failed:` - 连接失败及错误信息

### WebDAV 提供者日志

- `[WebDAV] Config loaded:` - 配置加载
- `[WebDAV] Saving config:` - 保存配置
- `[WebDAV] Request:` - HTTP 请求详情
- `[WebDAV] Response:` - HTTP 响应详情
- `[WebDAV] Parsing PROPFIND response:` - 解析文件列表
- `[WebDAV] PROPFIND response XML:` - XML 响应（前 500 字符）
- `[WebDAV] File downloaded:` - 文件下载成功
- `[WebDAV] File uploaded successfully` - 文件上传成功

## 常见问题排查

### 1. 连接失败 (401)

**检查项**：
- 用户名和密码是否正确
- Token 是否正确
- 服务器地址是否包含完整的路径
- 服务器地址末尾是否有 `/`

**调试步骤**：
1. 打开调试模式（Ctrl+Shift+D）
2. 查看控制台中的认证头信息
3. 检查服务器日志

### 2. 连接失败 (404)

**检查项**：
- WebDAV 服务器地址是否正确
- 对于 Nextcloud，路径应该是 `/remote.php/dav/files/username/`
- 确保路径存在

**调试步骤**：
1. 启用全局调试：`window.__WEBDAV_DEBUG = true`
2. 查看请求的完整 URL
3. 使用 curl 或 Postman 手动测试该 URL

### 3. XML 解析失败

**检查项**：
- 服务器返回的 XML 格式是否正确
- 命名空间前缀是否为 `D:` 或 `d:`

**调试步骤**：
1. 启用全局调试
2. 查看控制台中的 XML 响应
3. 检查 XML 结构

### 4. 无限重新渲染

**如果再次出现此问题**：
1. 检查是否在组件渲染时直接调用了 setState
2. 确保所有副作用都在 useEffect 中
3. 查看浏览器控制台中的调用堆栈

## 手动测试

### 使用浏览器控制台测试

```javascript
// 1. 导入 WebDAV 提供者
import { createWebdavProvider } from '@flow/reader/sync-providers/webdav'

// 2. 创建提供者实例
const provider = createWebdavProvider()

// 3. 测试认证
console.log('Authenticated:', provider.isAuthenticated())

// 4. 测试文件列表
provider.listFiles('/').then(files => {
  console.log('Files:', files)
}).catch(err => {
  console.error('Error:', err)
})

// 5. 测试上传
const testData = JSON.stringify({ test: 'data' })
provider.uploadFile('/test.json', testData).then(() => {
  console.log('Upload successful')
}).catch(err => {
  console.error('Upload failed:', err)
})
```

## 性能调试

如果发现同步速度慢，可以检查：

1. **网络请求时间**：
   - 打开浏览器开发者工具的 Network 标签
   - 查看 WebDAV 请求的耗时
   - 检查是否有重定向或慢速响应

2. **文件大小**：
   - 查看上传/下载的文件大小
   - 考虑是否需要压缩或分块传输

## 日志级别

当前实现的日志级别：
- **INFO**: 重要的操作（连接、配置变更）
- **DEBUG**: 详细的请求/响应信息（需启用调试模式）
- **ERROR**: 错误信息（总是显示）

## 下一步

如果问题仍然存在：
1. 收集调试日志
2. 检查服务器端日志
3. 确认 WebDAV 服务器兼容性
4. 考虑使用网络抓包工具（如 Wireshark）分析请求
