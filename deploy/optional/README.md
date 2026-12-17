# OneShowLearn 独立管理域名（可选，未自动启用）

沿用同一份客户端、同一 API 与权限校验。浏览器地址与应用内部路径分开：

| 用户输入 | 启用后的地址 | 上游私有页面 |
|---|---|---|
| 主站 /admin | https://admin.oneshowlearn.com/ | /admin |
| 主站 /admin/login | https://admin.oneshowlearn.com/login | /admin/login |
| 主站 /admin/orders | https://admin.oneshowlearn.com/orders | /admin/orders |
| 主站 /admin/account | https://admin.oneshowlearn.com/account | /admin/account |

管理端根路径未登录显示管理登录，已有会话则显示内容运营。账号验证、找回密码和业务 API 继续走当前域名的 /api/；两个站点各自登录，不同步登录令牌。公开指南和学习入口回到主站。原站的登录、支付、回调、课程数据和公开 SEO 域名不用修改。管理域名不能使用主站首页的 SSR 响应或站点地图。

## 启用顺序（需独立发布审批）

1. 按既有发布流程验证并发布对应的前端版本。先不启用跳转，主站 /admin/login 仍可工作。下述两个模板用于现有主机 Nginx，不是 portable 容器配置，不会由普通应用构建自动安装。
2. 核对权威 DNS 和生产入口，在 oneshowlearn.com 区域添加 admin 的 A 记录指向经确认的入口地址。已有同名记录须先核对用途，不能覆盖。核对 IPv6 可用性后再考虑 AAAA。不要改根域、www 或 NS。为 admin.oneshowlearn.com 单独申请证书、配置续期；可用 DNS 验证，或先仅加载 admin-site.conf 的 HTTP 段，使用现有 ACME webroot 完成验证。
3. 确认主站已定义现有认证限流区，并且 /etc/nginx/snippets/oneshowlearn-app.conf 为通过验收的当前应用片段。备份相关配置和元数据。将 admin-site.conf 作为独立站点加载到 http 上下文，使用专属证书；不要重建或重复声明主站的限流区。确认 nginx -t 通过后平滑加载。不要用仓库的历史模板覆盖生产站点。
4. 从公网核对证书链、实际域名、根页、登录、深链接及 /assets/ 下的真实静态文件。匿名 GET /api/admin/cms/snapshot 必须是 401；管理文档应有 noindex、no-store，robots.txt 拒绝抓取，sitemap.xml 为 404。保持主站 /、/login、/app、/api/ 正常。验证子域独立登录及角色，未验收不切换旧入口。
5. 最后才将 admin-entry.conf 作为独立片段放入 snippets，在**主域名的 443 server 内、现有应用片段之前** include 它，并经 nginx -t 检查后平滑加载。不要加在共享的 oneshowlearn-app.conf 或管理站点中。主站旧管理地址使用不缓存的 302，仅保留页面名，不转发查询参数；主站 /api/admin/* 不跳转。主站后台入口按钮会请求原地址，由此规则切换。复测浏览器新旧入口与主站。

回退时先撤下第 5 步的 include，测试并平滑加载，确认主站原入口恢复。再按审核方案撤下独立站点和 DNS；先停止域名解析并等待缓存失效，避免仍有流量时由其他站点兜底。不要回滚数据库，不要改现有主站证书或限流区。

## 本地检查

- node --test tests/admin-origin.test.mjs tests/navigation-save.test.mjs tests/platforms.test.mjs
- npm run build 后运行 node scripts/check-admin-domain-ui.mjs。浏览器使用本地构建和内存响应，不登录真实账号。
- node scripts/check-admin-domain-proxy.mjs 使用本机 OpenSSL、Docker 和已有的 nginx:1.27-alpine 镜像，断网检查临时双证书、路由、跳转、静态文件隔离和接口转发。此脚本不读生产私钥，不验证公网 DNS 或证书。
- 新增管理页面时，同步核对 admin-site.conf 的页面列表、前端路由与上述两套测试。
