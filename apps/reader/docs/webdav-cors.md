# CORS 问题解决方案

## 问题描述

当你尝试连接 WebDAV 服务器时，浏览器阻止了请求：

```
Access to fetch at 'https://www.xxtathome.xyz:7123/' from origin 'https://www.xxtathome.xyz:8567'
has been blocked by CORS policy: Response to preflight request doesn't pass access control check:
Redirect is not allowed for a preflight request.
```

## 已应用的前端修复

### 1. 防止 URL 重定向
确保 WebDAV URL 末尾有斜杠，避免 301/302 重定向：
```typescript
let baseUrl = cfg.serverUrl
if (!baseUrl.endsWith('/')) {
  baseUrl = baseUrl + '/'
}
```

### 2. 添加必要的请求头
- `Origin` 头
- `credentials: 'include'` 以包含 cookies

## 服务器端解决方案（推荐）

你必须在 WebDAV 服务器上配置 CORS。请根据你的服务器类型选择方案：

### 方案 A: Apache 服务器

在 WebDAV 目录的 `.htaccess` 文件或虚拟主机配置中添加：

```apache
<IfModule mod_headers.c>
    # 允许的源
    Header set Access-Control-Allow-Origin "https://www.xxtathome.xyz:8567"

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
    server_name www.xxtathome.xyz;

    # ... 其他 SSL 配置 ...

    location / {
        # 处理预检请求
        if ($request_method = 'OPTIONS') {
            add_header 'Access-Control-Allow-Origin' 'https://www.xxtathome.xyz:8567';
            add_header 'Access-Control-Allow-Methods' 'GET, POST, PUT, DELETE, OPTIONS, PROPFIND, MKCOL, COPY, MOVE';
            add_header 'Access-Control-Allow-Headers' 'Content-Type, Depth, Authorization, Origin';
            add_header 'Access-Control-Allow-Credentials' 'true';
            add_header 'Access-Control-Max-Age' '1728000';
            add_header 'Content-Type' 'text/plain; charset=utf-8';
            add_header 'Content-Length' '0';
            return 204;
        }

        # 正常请求的 CORS 头
        add_header 'Access-Control-Allow-Origin' 'https://www.xxtathome.xyz:8567' always;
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

在 `config/config.php` 中添加：

```php
<?php
$CONFIG = array (
  // ... 其他配置 ...

  'cors.allowed-domains' => [
    'https://www.xxtathome.xyz:8567',
  ],

  'cors.allowed-headers' => [
    'Authorization',
    'Content-Type',
    'Depth',
    'Origin',
  ],

  'cors.allowed-methods' => [
    'GET',
    'POST',
    'PUT',
    'DELETE',
    'OPTIONS',
    'PROPFIND',
  ],
);
```

然后重启 Nextcloud 或清除缓存。

### 方案 D: Apache + Nextcloud

如果使用 Apache 运行 Nextcloud，除了修改 `config.php`，还需要在 `.htaccess` 中添加：

```apache
<IfModule mod_headers.c>
  Header set Access-Control-Allow-Origin "https://www.xxtathome.xyz:8567"
  Header set Access-Control-Allow-Methods "GET, POST, PUT, DELETE, OPTIONS, PROPFIND"
  Header set Access-Control-Allow-Headers "Content-Type, Depth, Authorization, Origin"
  Header set Access-Control-Allow-Credentials "true"
</IfModule>
```

## 临时解决方案（仅用于开发测试）

### 使用浏览器扩展
- **Chrome**: 安装 "Allow CORS: Access-Control-Allow-Origin" 扩展
- **Firefox**: 安装 "CORS Everywhere" 扩展

### 使用代理服务器

创建 Next.js API 路由来代理 WebDAV 请求：

#### 1. 创建 API 路由
```typescript
// apps/reader/src/pages/api/webdav-proxy/[...path].ts
import type { NextApiRequest, NextApiResponse } from 'next'

export const config = {
  api: {
    bodyParser: false,
  },
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  const { path = [] } = req.query
  const pathStr = Array.isArray(path) ? path.join('/') : path

  // 从环境变量获取配置
  const webdavServer = process.env.WEBDAV_SERVER_URL || ''
  const webdavUsername = process.env.WEBDAV_USERNAME || ''
  const webdavPassword = process.env.WEBDAV_PASSWORD || ''

  const url = `${webdavServer}${pathStr ? '/' + pathStr : ''}`

  try {
    const auth = Buffer.from(`${webdavUsername}:${webdavPassword}`).toString('base64')

    const response = await fetch(url, {
      method: req.method,
      headers: {
        'Authorization': `Basic ${auth}`,
        'Depth': req.headers['depth'] || '1',
        'Content-Type': req.headers['content-type'] || 'application/octet-stream',
      },
      body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : await req.body,
    })

    // 转发响应头
    response.headers.forEach((value, key) => {
      res.setHeader(key, value)
    })

    // 转发状态码和数据
    res.status(response.status)
    const buffer = await response.arrayBuffer()
    res.send(Buffer.from(buffer))

  } catch (error) {
    console.error('WebDAV Proxy Error:', error)
    res.status(500).json({ error: 'WebDAV request failed' })
  }
}
```

#### 2. 更新环境变量
在 `apps/reader/.env.local` 中添加：
```bash
WEBDAV_SERVER_URL=https://www.xxtathome.xyz:7123/remote.php/dav/files/your-username
WEBDAV_USERNAME=your-username
WEBDAV_PASSWORD=your-password
```

#### 3. 修改 WebDAV 配置
在设置页面中，WebDAV 服务器地址填写：
```
/api/webdav-proxy
```

这样所有请求都会通过 Next.js 服务器代理，绕过浏览器的 CORS 限制。

## 验证 CORS 配置

配置完成后，使用 curl 测试：

```bash
# 测试预检请求
curl -X OPTIONS https://www.xxtathome.xyz:7123/ \
  -H "Origin: https://www.xxtathome.xyz:8567" \
  -H "Access-Control-Request-Method: PROPFIND" \
  -H "Access-Control-Request-Headers: Authorization" \
  -v

# 应该看到响应头包含：
# Access-Control-Allow-Origin: https://www.xxtathome.xyz:8567
# Access-Control-Allow-Methods: ...
```

## 常见错误排查

### 1. 仍然有重定向
- 检查 URL 是否完整（包含 `/remote.php/dav/files/username/`）
- 确保 URL 末尾有 `/`

### 2. 401 未授权
- 检查用户名和密码
- 确保服务器接受 Basic Auth

### 3. 405 方法不允许
- 检查服务器是否允许 PROPFIND 方法
- 配置 WebDAV 方法支持

### 4. 500 服务器错误
- 检查服务器日志
- 确保 WebDAV 模块已启用

## 推荐步骤

1. **确定服务器类型**（Apache/Nginx/Nextcloud）
2. **应用对应的 CORS 配置**
3. **重启 Web 服务器**
4. **清除浏览器缓存**
5. **测试连接**

需要我帮你针对特定的服务器类型生成配置吗？
