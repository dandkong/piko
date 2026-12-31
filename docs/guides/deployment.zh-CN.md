# 从源码运行 Piko

[English](deployment.md) | 中文

Piko 仍处于早期开发阶段。本指南只介绍从源码手动运行，不提供生产部署或原生 App 发布方案。

## 环境要求

- Bun 1.4 或更新版本，以及供 Expo CLI 使用的 Node.js。
- 供助手文件和命令工具使用的 Shell。
- 一个模型供应商及凭据，见[配置](configuration.zh-CN.md)。

## 首次运行

已有数据时，请先停服备份，安装新版依赖后、启动前[迁移助手名录](../operations/storage.md#主助手配置与升级)。

两种 Web 模式都需要先[设置访问密钥和模型凭据](configuration.zh-CN.md#首次启动前)。未配置 `PIKO_ACCESS_KEY` 时后端拒绝启动。在仓库根目录安装两套依赖：

```bash
bun install --frozen-lockfile
bun install --cwd apps/mobile --frozen-lockfile
```

以下两种模式任选其一。

## Web 开发模式

```bash
bun run dev:web
```

Expo Web 默认地址是 `http://localhost:8081`，API 默认监听 `0.0.0.0:8787`。用访问密钥登录后，在「设置 → 默认模型」中选择模型，即可开始对话。

## 源码构建后的 Web

```bash
bun run build:web
bun run start
```

访问 `http://127.0.0.1:8787`；在前台进程按 Ctrl+C 停止。后端只托管现有 Web 构建，修改前端后需要重新构建。不要让多个后端使用同一个状态目录。

## 安全

后端使用单用户访问密钥，并检查浏览器跨源请求；Shell 和文件工具拥有后端运行账户的权限，工作区不是沙箱。默认监听所有 IPv4 接口；可设置 `PIKO_HOST=127.0.0.1` 限制为本机。远程访问应使用 HTTPS 或受信网络。见[配置](configuration.zh-CN.md)与[存储和备份](storage.zh-CN.md)。

Android、iOS 构建和设备行为尚未全面验证；目前不提供 Docker 部署或可安装发布包。
