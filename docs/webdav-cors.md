# WebDAV 服务器 CORS 配置指南

## 概述

Flow 阅读器现在支持直接使用 WebDAV 协议进行同步。由于浏览器安全策略，WebDAV 服务器必须配置 CORS（跨域资源共享）才能允许前端直接访问。

## CORS 错误示例

如果未配置 CORS，你会在浏览器控制台看到类似错误：

```
Access to fetch at 'https://example.com:7123/' from origin 'http://localhost:7117'
has been blocked by CORS policy: Response to preflight request doesn't pass access control check
```

## 服务器配置方案

### 方案 A: Apache 服务器

在 WebDAV 目录的 `.htaccess` 文件或虚拟主机配置中添加：

```apache
<IfModule mod_headers.c>
    # 允许的源（生产环境请指定具体域名）
    Header set Access-Control-Allow-Origin "*"

    # 或者指定具体域名（更安全）
    # Header set Access-Control-Allow-Origin "https://your-domain.com"

    # 允许的方法
    Header set Access-Control-Allow-Methods "GET, POST, PUT, DELETE, OPTIONS, PROPFIND, MKCOL, COPY, MOVE"

    # 允许的头
    Header set Access-Control-Allow-Headers "Content-Type, Depth, Authorization, Origin"

    # 允许携带凭证
    Header set Access-Control-Allow-Credentials "true"

    # 暴露给客户端的头
    Header set Access-Control-Expose-Headers "Content-Length, Content-Type"

    # 处理预检请求 (OPTIONS)
    RewriteEngine On
    RewriteCond %{REQUEST_METHOD} OPTIONS
    RewriteRule ^(.*)$ $1 [R=200,L]
</IfModule>
```

### 方案 B: Nginx 服务器

在你的 server 配置块中添加：

```nginx
server {
    listen 7123 ssl;
    server_name example.com;

    # ... 其他 SSL 配置 ...

    location / {
        # 处理预检请求
        if ($request_method = 'OPTIONS') {
            add_header 'Access-Control-Allow-Origin' '*';
            add_header 'Access-Control-Allow-Methods' 'GET, POST, PUT, DELETE, OPTIONS, PROPFIND, MKCOL, COPY, MOVE';
            add_header 'Access-Control-Allow-Headers' 'Content-Type, Depth, Authorization, Origin';
            add_header 'Access-Control-Allow-Credentials' 'true';
            add_header 'Access-Control-Max-Age' '1728000';
            add_header 'Content-Type' 'text/plain; charset=utf-8';
            add_header 'Content-Length' '0';
            return 204;
        }

        # 正常请求的 CORS 头
        add_header 'Access-Control-Allow-Origin' '*' always;
        add_header 'Access-Control-Allow-Methods' 'GET, POST, PUT, DELETE, OPTIONS, PROPFIND, MKCOL, COPY, MOVE' always;
        add_header 'Access-Control-Allow-Headers' 'Content-Type, Depth, Authorization, Origin' always;
        add_header 'Access-Control-Allow-Credentials' 'true' always;

        # WebDAV 配置
        dav_methods PUT DELETE MKCOL COPY MOVE;
        dav_ext_methods PROPFIND OPTIONS;
        dav_access user:rw group:rw all:r;

        # ... 其他配置 ...
    }
}
```

### 方案 C: Nextcloud

Nextcloud 有自己的 CORS 配置机制。

#### 1. 修改 `config/config.php`

```php
<?php
$CONFIG = array (
  // ... 其他配置 ...

  'cors.allowed-domains' => [
    'http://localhost:7117',
    'https://your-domain.com',
  ],

  'cors.allowed-headers' => [
    'Authorization',
    'Content-Type',
    'Depth',
    'Origin',
    'Overwrite',
    'Destination',
  ],

  'cors.allowed-methods' => [
    'GET',
    'POST',
    'PUT',
    'DELETE',
    'OPTIONS',
    'PROPFIND',
    'MKCOL',
    'COPY',
    'MOVE',
  ],
);
```

#### 2. 如果使用 Apache，还需修改 `.htaccess`

在 Nextcloud 根目录的 `.htaccess` 中添加：

```apache
<IfModule mod_headers.c>
  Header set Access-Control-Allow-Origin "*"
  Header set Access-Control-Allow-Methods "GET, POST, PUT, DELETE, OPTIONS, PROPFIND, MKCOL, COPY, MOVE"
  Header set Access-Control-Allow-Headers "Content-Type, Depth, Authorization, Origin, Overwrite, Destination"
  Header set Access-Control-Allow-Credentials "true"
</IfModule>
```

### 方案 D: ownCloud

ownCloud 的配置与 Nextcloud 类似：

#### 修改 `config/config.php`

```php
<?php
$CONFIG = array (
  // ... 其他配置 ...

  'cors.allowed-domains' => [
    'http://localhost:7117',
    'https://your-domain.com',
  ],
);
```

## 验证 CORS 配置

配置完成后，使用 curl 测试：

```bash
# 测试预检请求
curl -X OPTIONS https://example.com:7123/ \
  -H "Origin: http://localhost:7117" \
  -H "Access-Control-Request-Method: PROPFIND" \
  -H "Access-Control-Request-Headers: Authorization, Depth" \
  -v
```

期望的响应头：
```
< HTTP/1.1 204 No Content
< Access-Control-Allow-Origin: *
< Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS, PROPFIND, MKCOL, COPY, MOVE
< Access-Control-Allow-Headers: Content-Type, Depth, Authorization, Origin
```

## 前端配置

### 在 Flow 中设置 WebDAV

1. 打开 Flow 阅读器设置
2. 选择同步提供者为 **WebDAV**
3. 填写 WebDAV 服务器地址，例如：
   - Nextcloud: `https://example.com/remote.php/dav/files/username/`
   - ownCloud: `https://example.com/remote.php/webdav/`
   - Apache WebDAV: `https://example.com/webdav/`
4. 选择认证方式：
   - **Token 认证**: 填写 Bearer Token
   - **用户名/密码认证**: 填写用户名和密码
5. 点击 **保存并测试连接**

### 调试模式

在浏览器控制台运行以下命令启用调试日志：

```javascript
window.__WEBDAV_DEBUG = true
```

启用后，控制台会显示：
- 配置的加载和保存
- 请求的完整信息（方法、URL）
- 响应状态码
- 认证头设置情况

### 401 错误排查

如果 Python 脚本可以连接但前端显示 401：

1. **启用调试模式**：
   ```javascript
   window.__WEBDAV_DEBUG = true
   ```

2. **检查配置是否正确保存**：
   - 打开浏览器开发者工具
   - 查看 Application > Local Storage
   - 确认 `webdav-config` 存在且内容正确

3. **对比 Python 和浏览器的请求**：
   ```python
   # Python 中使用的基本认证
   import base64
   credentials = f"{username}:{password}"
   encoded = base64.b64encode(credentials.encode()).decode()
   print(f"Authorization: Basic {encoded}")
   ```

4. **检查服务器日志**：
   - 查看服务器收到的请求头
   - 确认 Authorization 头格式正确

5. **常见原因**：
   - URL 末尾缺少 `/`
   - 用户名或密码包含特殊字符（已修复 UTF-8 编码）
   - 服务器要求特定的认证方式（Basic vs Bearer）

## 常见问题排查

### 1. 仍然有 CORS 错误

**症状**: 配置后仍然提示 CORS 错误

**解决**:
- 清除浏览器缓存
- 确认请求的 Origin 与配置的允许源匹配
- 检查是否有多个 CORS 配置（如 Nginx + 应用服务器）

### 2. 预检请求失败 (OPTIONS 返回 403/404)

**症状**: OPTIONS 请求被拒绝

**解决**:
- 确保服务器正确处理 OPTIONS 请求
- Apache 需要 mod_rewrite 模块
- Nginx 需要正确配置 `if ($request_method = 'OPTIONS')`

### 3. 301/302 重定向导致 CORS 失败

**症状**: 预检请求被重定向后失败

**解决**:
- 确保 URL 末尾有 `/`（如 `https://example.com/webdav/`）
- 使用完整的 URL 路径
- 检查服务器是否有强制 HTTPS 重定向

### 4. 401 未授权

**症状**: 请求返回 401

**解决**:
- 检查用户名和密码
- Nextcloud 可能需要应用专用密码
- 确认服务器接受 Basic Auth
- 启用调试模式查看 Authorization 头

### 5. 405 方法不允许

**症状**: PROPFIND 或其他 WebDAV 方法返回 405

**解决**:
- 确保服务器启用了 WebDAV 模块
- Apache: 检查 `dav` 和 `dav_fs` 模块
- Nginx: 检查 `dav_methods` 和 `dav_ext_methods`

### 6. 凭证模式错误

**症状**: `credentials: 'include'` 相关错误

**解决**:
- 当 `Access-Control-Allow-Credentials` 为 `true` 时，`Access-Control-Allow-Origin` 不能为 `*`
- 必须指定具体域名

## 安全建议

### 生产环境配置

1. **不要使用 `*` 作为允许源**:
   ```apache
   # 推荐：指定具体域名
   Header set Access-Control-Allow-Origin "https://your-domain.com"
   ```

2. **使用 HTTPS**:
   - 强制使用 HTTPS 连接
   - 避免在公网使用 HTTP

3. **限制允许的方法**:
   ```apache
   # 只允许必要的方法
   Header set Access-Control-Allow-Methods "GET, PUT, PROPFIND"
   ```

4. **使用应用专用密码**:
   - Nextcloud/ownCloud 支持生成应用专用密码
   - 避免使用主密码

## 实现文件

| 文件 | 说明 |
|------|------|
| `src/sync-providers/webdav.ts` | WebDAV 提供者实现 |
| `src/sync-providers/index.ts` | 同步提供者接口 |
| `src/components/pages/settings.tsx` | WebDAV 配置 UI |
| `src/sync.ts` | 同步核心逻辑 |

## 参考资源

- [WebDAV RFC 4918](https://tools.ietf.org/html/rfc4918)
- [MDN CORS](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/CORS)
- [Nextcloud CORS 文档](https://docs.nextcloud.com/server/latest/admin_manual/configuration_server/reverse_proxy_configuration.html#cors-configuration)
- [Apache mod_headers](https://httpd.apache.org/docs/current/mod/mod_headers.html)
- [Nginx CORS 配置](https://www.nginx.com/resources/wiki/start/topics/examples/cors/)
