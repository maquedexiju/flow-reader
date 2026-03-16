# WebDAV 配置指南

## 什么是 WebDAV？

WebDAV（Web Distributed Authoring and Versioning）是一种基于 HTTP 的协议，允许用户远程管理和编辑文件。许多云存储服务都支持 WebDAV，例如：

- **Nextcloud** / **ownCloud**
- **Seafile**
- **Yandex.Disk**
- **pCloud**
- 以及其他支持 WebDAV 的服务

## 如何配置 WebDAV 同步

### 1. 在设置中选择 WebDAV

1. 打开应用的设置页面
2. 找到"同步"部分
3. 在下拉菜单中选择 "WebDAV"

### 2. 获取 WebDAV 服务器地址

不同的服务有不同的 WebDAV URL 格式：

#### Nextcloud / ownCloud
```
https://your-nextcloud.com/remote.php/dav/files/your-username/
```

例如：
```
https://cloud.example.com/remote.php/dav/files/john/
```

#### Seafile
```
https://your-seafile.com/seafhttp/webdav/
```

#### Yandex.Disk
```
https://webdav.yandex.com/
```

#### pCloud
```
https://webdav.pcloud.com/
```

### 3. 获取认证信息

#### 用户名和密码方式
- **用户名**：你的云服务账户用户名
- **密码**：你的云服务账户密码

#### Token 认证方式（推荐）
某些服务支持生成应用专用密码（App Password）或 Token：

- **Nextcloud**：设置 → 安全 → 应用密码
- 创建一个新的应用密码，用于 Flow 同步

### 4. 填写配置

在设置页面中：

1. **WebDAV 服务器地址**：填写上面获取的 URL
2. **选择认证方式**：
   - 不勾选 "使用 Token 认证"：输入用户名和密码
   - 勾选 "使用 Token 认证"：输入 Token（应用密码）
3. 点击"保存并测试连接"

### 5. 验证连接

点击"保存并测试连接"后，应用会尝试连接到你的 WebDAV 服务器：

- 如果连接成功，页面会显示"连接成功！即将重新加载..."
- 如果连接失败，会显示错误信息

## 常见问题

### 连接失败

**问题**：显示 "WebDAV PROPFIND failed: 401"

**解决方案**：
- 检查用户名、密码或 Token 是否正确
- 确保 WebDAV URL 末尾有 `/`
- 对于 Nextcloud，确保 URL 格式正确

**问题**：显示 "WebDAV PROPFIND failed: 404"

**解决方案**：
- 检查 WebDAV URL 是否正确
- 确保路径存在
- 对于 Nextcloud，路径应该是 `/remote.php/dav/files/username/`

**问题**：显示 "Invalid server URL"

**解决方案**：
- 确保输入的是完整的 URL，包括 `https://` 或 `http://`
- URL 格式必须正确

### 使用 HTTPS

强烈建议使用 HTTPS 而不是 HTTP，以确保数据传输的安全性。

### 同步数据存储在哪里？

同步的数据会存储在你的 WebDAV 服务器的根目录下，文件名为 `data.json`。

### 如何切换回 Dropbox？

在设置页面的同步部分，从下拉菜单中选择 "Dropbox"，然后重新授权即可。

## 安全提示

1. **使用应用专用密码**：如果服务支持，建议使用应用专用密码而不是主密码
2. **使用 HTTPS**：确保 WebDAV URL 使用 HTTPS
3. **定期检查**：定期检查同步设置，确保连接正常

## 技术细节

- 使用 WebDAV 的 `PROPFIND` 方法列出文件
- 使用 `GET` 方法下载文件
- 使用 `PUT` 方法上传文件
- 支持 Basic Authentication 和 Bearer Token 认证
- 所有配置信息保存在浏览器的 localStorage 中（密码会被加密存储）

## 故障排除

如果遇到其他问题：

1. 检查浏览器控制台（F12）中的错误信息
2. 确保你的 WebDAV 服务器支持标准的 WebDAV 协议
3. 查看 [WebDAV 同步设计文档](./webdav.md) 了解更多信息
