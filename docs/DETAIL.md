# 技能（dsh-skillbox）

在 DSH 设置页面管理本机用户级技能目录 `~/.dsh/skills`（运行时的 `DSH_HOME/skills`）。

## 功能

- **技能列表**：扫描该目录下每个含 `SKILL.md` 的子目录，显示名称、描述、路径，并可展开查看全文。
- **新建技能**：填写 kebab-case 名称、描述和指令正文，生成标准 frontmatter 的 `SKILL.md`。
- **上传本地技能**：
  - 上传整个文件夹（需含 `SKILL.md`，可带 `references/`、`scripts/` 等资源）；
  - 或选择任意 `.md` 文件（可多选），每个 `.md` 都会变成独立技能；文件名不必是 `SKILL.md`。
  - 技能名称优先取 frontmatter 的合法 kebab-case `name`；否则由文件名推导，推不出时生成 `skill-<8位哈希>`（DSH 只接受 kebab-case 名称）。缺 `description` 时取正文首行或文件名。
  - 同名技能冲突时自动加 `-2`、`-3` 后缀；文件夹形式的同名冲突仍会提示先删除。
- **删除技能**：把技能目录移到 `~/.dsh/.skillbox-trash/<name>-<时间戳>`，不直接永久删除，可手动恢复。
- **打开技能目录**：页头「打开技能目录」按钮调用宿主端 `POST /api/skillbox/open-dir`，在系统文件管理器（Windows 资源管理器 / macOS 访达 / Linux xdg-open）中打开 `~/.dsh/skills`，目录不存在时会先创建。

## 位置

插件注册 `sidebar.panellist` 入口（id `skillbox`）与同名 `main` 主面板，入口出现在主界面左侧栏（插件 / 自动化任务 / 代码评审 同一列），点击「技能」打开管理页。

在 DS Bot 模式（Bot 侧栏）下，DS Bot 自带的样式会隐藏 DSH 的面板列。插件注入一段只在 DS Bot 团队侧栏挂载时生效的样式，只保留「技能」入口和「更多」菜单可见，所以切换模式时入口不会消失。管理页右上角的「关闭」只收起主区域页面；左侧栏入口仍可由「更多」菜单手动取消固定/重新固定。

## 注意

- 只管理用户级目录 `~/.dsh/skills` 下的本地技能，不管理项目级 `.dsh/skills` 或内置技能。
- 上传限制：单文件 ≤ 2MB，一次总计 ≤ 6MB、≤ 300 个文件；不接受隐藏文件、绝对路径和 `..` 路径。
- 导入的 `.md` 若缺少 frontmatter 或 name 不合法，会自动重写 `SKILL.md` 的 frontmatter（正文保持不变），保证 DSH 能发现它。
- 新建/上传后的技能由 DSH 的 skill 文件监听自动发现；如果当前会话目录缓存还没刷新，新开一个会话或等下一轮即可。
