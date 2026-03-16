# ------------------------------
# builder 阶段：生成裁剪后的依赖和代码
# ------------------------------
FROM node:18-alpine AS builder
# 安装必要依赖
RUN apk add --no-cache libc6-compat
RUN apk update
WORKDIR /app

# 配置镜像源 + 启用 corepack
RUN npm config set registry https://registry.npmmirror.com/
RUN corepack enable

# 全局安装 turbo（官方推荐方式）
RUN npm install -g turbo

# 复制项目所有文件
COPY . .

# 执行 turbo prune（仅保留官方合法参数）
RUN turbo prune --scope=@flow/reader --docker

# ------------------------------
# installer 阶段：安装依赖 + 构建项目
# ------------------------------
FROM node:18-alpine AS installer
RUN apk add --no-cache libc6-compat
RUN apk update
WORKDIR /app

# 关键：删除可能冲突的目录，避免 COPY 软链接报错
RUN rm -rf ./node_modules ./apps/reader/node_modules

# 复制裁剪后的依赖配置
COPY .gitignore .gitignore
COPY --from=builder /app/out/json/ .
COPY --from=builder /app/out/pnpm-*.yaml .

# 先复制完整代码（必须在 pnpm install 之前，避免符号链接冲突）
COPY --from=builder /app/out/full/ .

# 启用 corepack + 配置 PNPM 镜像
RUN corepack enable
RUN pnpm config set registry https://registry.npmmirror.com/

# 安装依赖（跳过 frozen-lockfile 解决锁文件缺失问题）
RUN pnpm i --no-frozen-lockfile

# 复制构建配置文件
COPY turbo.json turbo.json
COPY tsconfig.*json .

# 构建项目
RUN DOCKER=1 pnpm -F reader build

# ------------------------------
# runner 阶段：运行项目
# ------------------------------
FROM node:18-alpine AS runner
WORKDIR /app

# 创建非 root 用户
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs
USER nextjs

# 复制构建产物
COPY --from=installer /app/apps/reader/next.config.js .
COPY --from=installer /app/apps/reader/package.json .
COPY --from=installer --chown=nextjs:nodejs /app/apps/reader/.next/standalone ./
COPY --from=installer --chown=nextjs:nodejs /app/apps/reader/.next/static ./apps/reader/.next/static
COPY --from=installer --chown=nextjs:nodejs /app/apps/reader/public ./apps/reader/public

# 修复 CMD 格式（解决警告）
CMD ["node", "apps/reader/server.js"]
