# Piko 产品图标

[原始插画](Piko.png)保留完整的蓝色猫头鹰。产品标识取歪头轮廓，与用户在应用里选择的 `assistant-avatars/` 头像无关。

在仓库根目录运行 `uv run brand/icons.py`，再用 `bun run build:web` 更新 Web 导出。仅重新生成图标时需要 uv 和脚本声明的 Python 依赖，正常构建直接使用仓库中的 PNG。

- [icons.py](icons.py) 的 `CHIN` 曲线和裁切框对应当前 1254 × 1254 原图。改构图后要同步调整；各端图案占比集中在 `export(...)` 调用里。
- [透明头部](../apps/mobile/assets/mascot.png)用于 Expo favicon。`public/pwa-192.png`、`public/pwa-512.png` 也不加底。不要预先烘焙圆角。
- `assets/icon.png`、`public/apple-touch-icon.png` 和 `public/pwa-maskable-512.png` 使用米色实底；`assets/adaptive-icon.png` 为透明前景。底色统一取自 [app.json](../apps/mobile/app.json) 的 `android.adaptiveIcon.backgroundColor`。
- 调整后检查小尺寸和深浅背景；maskable 图案需落在中央直径 80% 的圆内，Android 自适应前景需落在中央直径 66/108 的圆内。实际裁形由系统决定。
