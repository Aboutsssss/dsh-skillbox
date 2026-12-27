# 技能（dsh-skillbox）

在 DSH 主界面左侧栏管理本机用户级技能目录 `~/.dsh/skills`（运行时的 `DSH_HOME/skills`）。

## 功能

- **技能列表**：扫描该目录下每个含 `SKILL.md` 的子目录，显示名称、描述、路径，并可展开查看全文。
- **新建技能**：填写 kebab-case 名称、描述和指令正文，生成标准 frontmatter 的 `SKILL.md`。
- **上传本地技能**：
  - 上传整个文件夹（需含 `SKILL.md`，可带 `references/`、`scripts/` 等资源）；
  - 或直接选择单个 `SKILL.md` 文件。
  - 技能名称取自 `SKILL.md` frontmatter 的 `name`；同名技能已存在时会拒绝并提示先删除。
- **删除技能**：把技能目录移到 `~/.dsh/.skillbox-trash/<name>-<时间戳>`，不直接永久删除，可手动恢复。

## 位置

插件注册 `sidebar.panellist` 入口（id `skillbox`）与同名 `main` 主面板，入口出现在主界面左侧栏（插件 / 自动化任务 / 代码评审 同一列），点击「技能」打开管理页。

在 DS Bot 模式（Bot 侧栏）下，DS Bot 自带的样式会隐藏 DSH 的面板列。插件注入一段只在 DS Bot 团队侧栏挂载时生效的样式，只保留「技能」入口和「更多」菜单可见，所以切换模式时入口不会消失。管理页右上角的「关闭」只收起主区域页面；左侧栏入口仍可由「更多」菜单手动取消固定/重新固定。

## 注意

- 只管理用户级目录 `~/.dsh/skills` 下的本地技能，不管理项目级 `.dsh/skills` 或内置技能。
- 上传限制：单文件 ≤ 2MB，一次总计 ≤ 6MB、≤ 300 个文件；不接受隐藏文件、绝对路径和 `..` 路径。
- `SKILL.md` 的 frontmatter 必须含合法的 kebab-case `name` 与非空 `description`，否则会被拒绝。
- 新建/上传后的技能由 DSH 的 skill 文件监听自动发现；如果当前会话目录缓存还没刷新，新开一个会话或等下一轮即可。
