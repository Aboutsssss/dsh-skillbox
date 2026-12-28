# dsh-skillbox

DSH 本地 skill 管理插件。安装后在主界面 **左侧栏**（插件 / 自动化任务 / 代码评审 同一列）多出「技能」入口，可：

- 查看 `~/.dsh/skills` 下的技能与 `SKILL.md` 全文；
- 新建技能（自动生成 frontmatter）；
- 上传整个技能文件夹（需含 `SKILL.md`），或上传任意 `.md` 文件（可多选，每个 `.md` 变成一个技能；没有合法 kebab-case `name` 时自动生成 `skill-<哈希>` 名称，缺 `description` 时取正文首行或文件名）；
- 一键在系统文件管理器中打开技能目录（`~/.dsh/skills`，即 `DSH_HOME/skills`）；
- 删除技能（移到 `~/.dsh/.skillbox-trash`，可手动恢复）。

切到 DS Bot 模式时「技能」入口仍会留在左侧栏（边上是 DS Bot 的团队列表）；点它打开管理页，页内右上角「关闭」只收起页面，左侧栏入口保留。要隐藏入口可在 DSH 模式的「更多」菜单里取消固定，想恢复时再从「更多」菜单固定回来。

## 安装

在 DSH 的 Plugins 页添加本地目录 `plugins/dsh-skillbox`（安装后在 Plugins 页批准启用），或让 Bot 用 `plugin_manager` 的 `install_bundle` 安装。

## 结构

- `index.js`：宿主半，提供 `/api/skillbox/*` HTTP API（`list` / `create` / `upload` / `delete` / `open-dir`），走 DSH 登录校验，只写用户级 skills 目录。
- `client.js`：客户端半，注册 `sidebar.panellist` 入口与 `main` 主面板（id `skillbox`），并在 DS Bot 团队侧栏挂载时保留该入口。
- `cordis.patch.yml`：bundle patch，插入一行 `skillbox`。
- `locale/`、`icon.svg`、`docs/DETAIL.md`：插件管理器展示元数据。
- `test/host.test.mjs`：宿主文件操作与上传路由测试。

## 开发与测试

- 语法检查：`node --check index.js && node --check client.js`
- 宿主测试：`node test/host.test.mjs`
- 修改本地目录后，需要在 DSH 的 Plugins 页重新批准（内容哈希变化会触发安全校验）。

## 限制

- 仅管理用户级目录 `~/.dsh/skills`，不含项目级 `.dsh/skills` 与内置技能。
- 单文件 ≤ 2MB，一次总量 ≤ 6MB、≤ 300 个文件；不接受隐藏文件、绝对路径和 `..`。
