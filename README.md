<div align="center">
  <img src="src-tauri/icons/icon.png" alt="YIERBUBU 一二和布布" width="88" height="88" />
  <h1>YIERBUBU · 一二和布布</h1>
  <p>
    <strong>轻量透明置顶的「一二和布布」桌面敲键盘宠物</strong><br />
    <sub>Rust + Tauri v2 + TypeScript Canvas 2D 打造 · 双角色交接换班 · 3D 透视按键投影 · 揉头爆汗互动 · 13 种生态待机彩蛋 · 同 Wi-Fi 双人互动 · 窗外城市风景 · 节日装扮 · 今日敲键统计</sub>
  </p>

  <p>
    <img src="https://img.shields.io/badge/Version-v0.1.0-f28ba6?style=flat-square" alt="Version v0.1.0" />
    <img src="https://img.shields.io/badge/Tauri-v2%20%2B%20Rust-c98660?style=flat-square&logo=tauri&logoColor=fff" alt="Tauri v2 + Rust" />
    <img src="https://img.shields.io/badge/Frontend-TypeScript%20%2B%20Canvas%202D-583a2e?style=flat-square&logo=typescript&logoColor=fff" alt="TypeScript + Canvas 2D" />
    <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%2010%2F11%20%7C%20Web%20%E9%A2%84%E8%A7%88-818cf8?style=flat-square" alt="Platform macOS, Windows & Web" />
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-22c55e?style=flat-square" alt="MIT License" /></a>
  </p>

  <p>
    <a href="#demos"><strong>🎬 实机动态演示</strong></a> &nbsp;·&nbsp;
    <a href="#features"><strong>✨ 特色动画与彩蛋</strong></a> &nbsp;·&nbsp;
    <a href="#interactions"><strong>🎮 交互与待机机制</strong></a> &nbsp;·&nbsp;
    <a href="#settings"><strong>⚙️ 设置与系统托盘</strong></a> &nbsp;·&nbsp;
    <a href="#lan"><strong>💌 双人互动</strong></a> &nbsp;·&nbsp;
    <a href="#claude"><strong>🤖 Claude 联动</strong></a> &nbsp;·&nbsp;
    <a href="#quickstart"><strong>🛠️ 运行与打包安装</strong></a>
  </p>
</div>

<br />

<a id="demos"></a>

## 🎬 实机动态演示

<table>
  <tr>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/hero-yier-typing.webp" alt="一二实时敲键、粉光透视按键投影、连击爆汗与揉头互动演示" width="100%" />
      <br />
      <strong>🐼 一二 · 实时敲键 × 粉光投影 × 爆汗 &amp; 揉头</strong>
      <br />
      <sub>全局键鼠实时同步 · 连续速打 3 秒触发努力爆汗 · 左键按头软弹揉头</sub>
    </td>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/hero-character-switch.webp" alt="一二与布布双角色 4.7 秒专属交接换班及布布白光按键投影演示" width="100%" />
      <br />
      <strong>🔄 一二 ↔ 布布 · 4.7s 专属交接换班动画</strong>
      <br />
      <sub>跳下转椅跑动击掌交接 · 一二粉白键帽粉光 / 布布经典灰键帽白光</sub>
    </td>
  </tr>
</table>

---

<a id="features"></a>

## ✨ 核心特性与动态彩蛋

<table>
  <tr>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-entrance-exit.webp" alt="开机从键盘后粗现出场与托盘退出一脚蹬桌下班动画演示" width="100%" />
      <br />
      <strong>✨ 开机「粗现」出场 × 🚪 托盘「蹬桌下班」退场</strong>
      <br />
      <sub>启动时从键盘后探头粗现就座 · 托盘退出时皱眉一脚蹬飞键盘，手写「下班」潇洒离场</sub>
    </td>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-idle-fishing-phone.webp" alt="长待机自动轮换：一二转椅摸鱼与布布左右放风偷偷玩手机演示" width="100%" />
      <br />
      <strong>🐟 长待机轮换：转椅摸鱼 × 📱 偷偷玩手机</strong>
      <br />
      <sub>无操作满 2 分钟自动轮换：滑离工位翘脚拍大鱼「摸鱼中…」，或左右放风偷偷低头刷手机</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-idle-drinks.webp" alt="短待机随机小憩：一二喝热茶与布布吸珍珠奶茶演示" width="100%" />
      <br />
      <strong>☕ 短待机小憩：喝热茶 × 🧋 吸珍珠奶茶</strong>
      <br />
      <sub>闲置 25–45 秒随机触发：端起热茶吹气啜饮露笑颜，或举起珍珠奶茶猛吸「滋~」</sub>
    </td>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-visit-scenes.webp" alt="布布躲在画面外扔纸团、贴便利贴、关灯捣乱；布布窗外依次切换东京圣诞、北京春节、旧金山新年，右上角今日统计牌随敲键增长" width="100%" />
      <br />
      <strong>💌 双人互动 × 🏙️ 窗外风景 × 🎄 节日装扮 × 📊 今日统计</strong>
      <br />
      <sub>配对的 TA 躲在画面外扔纸团、贴便利贴、关灯 · 窗外按城市与时间变换，节日自动换装 · 今日敲键数挂牌实时增长</sub>
    </td>
  </tr>
</table>

- **🐼🐻 一二 & 布布双角色 + 交接换班**：依据标准三视图精细绘制，两只角色拥有专属配色键帽、小鼠与办公转椅；切换角色时完整播放 4.7 秒跳椅击掌换班动画。
- **⌨️ 全局键鼠同步 + 视线追踪 + 疾速爆汗**：即使焦点在其他应用，桌宠依然实时跟敲按键、滑动鼠标并随键位方向转动视线；连续快速敲击超过 3 秒还会努力冒汗。
- **✨ 3D 透视按键投影（默认关闭）**：开启后敲击键帽会沿原透视向上放大并伴随立体光柱淡出——**一二**为键帽同款粉光，**布布**为清爽白光。
- **🫶 治愈揉头、捏脸 & 自由拖拽**：左键按住头顶移动即可揉头（脑袋随方向软弹摇摆并眯眼享受），按住左侧脸颊可触发对方伸爪捏脸互动，拖动身体或键盘自由摆放窗口位置，轻点键帽也能直接敲键。
- **🐟 13 种生态待机彩蛋 + 仪式感出入场**：覆盖喝热茶、喝珍珠奶茶、喝可乐、吃泡面、啃鸡腿、吃饼干、伸懒腰、吹口哨、一二补妆、布布抠鼻屎、转椅摸鱼、放风玩手机、深夜趴桌打瞌睡，以及开机「粗现」与退出「蹬桌下班」专属演出。
- **💌 同 Wi-Fi 双人互动**：两台电脑配对后，可以去对方桌面上扔纸团、关灯、贴写了字的便利贴；揉自己的桌宠，对方那边会冒爱心，两边一起揉就「贴贴」。便利贴都存进两人共用的小本本，直到有人删掉。见[双人互动](#lan)。
- **🏙️ 窗外城市风景**：工位后方的窗户按当地时间显示白天 / 黄昏 / 夜晚的矢量风景，内置上海、北京、香港、西安、南京、马鞍山、长白山、新加坡、吉隆坡、普吉岛、巴厘岛、东京、悉尼、巴黎、日内瓦、琉森、采尔马特、旧金山 18 个地点；「按所在城市」会定位一次并自动选最近的城市（只保存城市，不保存坐标），定位不可用时按时区推断。
- **🎄 节日装扮**：按日期自动换装——圣诞（12/1–12/26）圣诞帽、彩灯、飘雪与小圣诞树；新年（12/27–1/3）派对帽、彩旗与烟花；春节（除夕前一周至元宵）红帽、灯笼、「福」字与红金烟花；元宵花灯、清明细雨柳环、端午龙舟粽子、七夕鹊桥、中元河灯、中秋圆月玉兔、重阳菊花、冬至饺子、腊八粥也各有布置。
- **📊 今日敲键统计**：只统计每天的按键次数（不记录按了哪些键），保留 30 天；可把今天的次数挂成右上角小牌子，设置窗里还有 7 天日均、最多一天与 7 天柱状图。
- **🪶 轻量原生体验 & 无障碍适配**：透明无边框、不占任务栏、多屏位置记忆、防越界缩放，并自动尊重系统 `prefers-reduced-motion` 减弱动态效果设置。

---

<a id="interactions"></a>

## 🎮 交互操作与生态待机机制

### 桌面交互一览

| 操作方式 | 触发效果 |
| --- | --- |
| **左键按住头顶拖动** | 揉一二 / 布布的头，脑袋随拖动方向软弹摇摆 |
| **左键按住左侧脸颊拖动** | 捏一二 / 布布的脸，脸颊随鼠标拖动方向与距离拉扯，松手后软弹回正 |
| **左键拖动身体或键盘** | 自由移动透明桌宠窗口，自动记住跨屏位置 |
| **轻点桌宠键帽** | 直接触发对应键帽敲击与按键投影 |
| **全局敲键盘 / 移鼠标 / 滚轮** | 后台应用正常接收输入，桌宠实时同步敲键、握鼠与唤醒待机 |
| **右键点击角色（Windows / macOS）** | 打开快捷菜单，可进入设置、手动播放待机动作、挂出今日统计牌、去找配对的 TA、切换窗外风景、隐藏桌宠、暂停键鼠响应、开启鼠标穿透、重置位置或退出 |
| **点击右上角今日统计牌** | 收起统计牌 |
| **点击窗户上的便利贴** | 收进小本本，内容还在 |
| **右键点击 macOS 程序坞中的桌宠图标** | 打开设置、显示已隐藏的桌宠、关闭鼠标穿透或重置位置 |
| **桌宠已隐藏或开启穿透时点按 macOS 程序坞图标** | 重新显示桌宠并恢复鼠标点击 |
| **右键点击 Windows 托盘图标 / 点击 macOS 菜单栏图标** | 呼出与右键角色相同的快捷菜单 |

> macOS 开启「在全屏应用上方显示」后，程序坞图标会隐藏，以上程序坞操作请改用菜单栏图标。

### 生态待机时间轴

| 待机阶段 | 触发条件 | 演出动作 |
| --- | --- | --- |
| **短待机小憩** | 闲置 25–45 秒（35% 概率，3 分钟冷却） | 随机播放 **☕ 喝热茶**、**🧋 喝珍珠奶茶**、**🥤 喝可乐**、**🍜 吃泡面**、**🍗 啃鸡腿**、**🍪 吃饼干**、**🙌 伸懒腰**、**🎵 吹口哨**、**🎀 补妆** 或 **抠鼻屎**。补妆仅一二可触发，抠鼻屎仅布布可触发，吹口哨、可乐、泡面、鸡腿和饼干的抽选权重是其他单个短待机动作的一半 |
| **长待机摸鱼** | 常规时段连续无操作满 2 分钟 | 自动轮换 **🐟 转椅摸鱼** 与 **📱 偷偷玩手机** |
| **深夜 / 深度打盹** | 深夜 `23:00–05:00` 满 2 分钟，或任意时段满 8 分钟 | 进入 **💤 趴桌打瞌睡**（飘 Zzz），任意键鼠输入即刻惊醒回工位 |

---

<a id="settings"></a>

## ⚙️ 独立设置与系统托盘

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>🎛️ 独立设置窗口（右键角色后选择「设置…」）</strong>
      <ul>
        <li><strong>角色切换</strong>：在「一二」与「布布」间实时交接切换</li>
        <li><strong>无级缩放</strong>：<code>25%</code> – <code>150%</code> 实时调整窗口尺寸，自动夹紧防止越出屏幕</li>
        <li><strong>透明度</strong>：<code>10%</code> – <code>100%</code> 调整桌宠整体透明度</li>
        <li><strong>窗外风景</strong>：按所在城市自动选择，或手动指定 18 个地点之一，也可关闭</li>
        <li><strong>今日统计</strong>：今天敲键数、7 天日均、7 天最多与最近 7 天柱状图</li>
        <li><strong>始终置顶</strong>：一键开关窗口置顶层级</li>
        <li><strong>在全屏应用上方显示</strong>（仅 macOS，默认关闭）：其他应用进入全屏时桌宠仍然可见；受系统限制，开启后会隐藏程序坞图标与 ⌘Tab 入口</li>
        <li><strong>开机自启动</strong>：登录系统后自动启动桌宠</li>
        <li><strong>游戏模式</strong>（仅 Windows）：以管理员身份重启，让以管理员权限运行的游戏中也能同步键鼠</li>
        <li><strong>按键投影</strong>：一键开关立体光柱与浮起键帽投影（默认关闭）</li>
        <li><strong>键鼠方向</strong>：默认「正向」，选择「反向」可将键盘和鼠标转向一二或布布</li>
        <li><strong>双人互动</strong>：和同一个 Wi-Fi 下的另一台电脑配对、开关勿扰、解除配对</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <strong>📌 系统托盘 / macOS 菜单栏菜单（一二头像）</strong>
      <ul>
        <li><strong>设置</strong>：快速唤起独立设置窗口</li>
        <li><strong>待机动作</strong>：手动播放任意短待机 / 长待机动作</li>
        <li><strong>今日统计牌</strong>：在右上角挂出 / 收起今天的敲键次数</li>
        <li><strong>小本本</strong>：和 TA 共用的便利贴，一直留着，直到删掉；没配对也能写给自己</li>
        <li><strong>去找 TA / 和 TA 配对</strong>：给配对的另一台电脑写便利贴、捣乱，或开启勿扰</li>
        <li><strong>窗外风景</strong>：切换城市或关闭窗户</li>
        <li><strong>隐藏 / 显示桌宠</strong>：随时收起或恢复桌宠画面</li>
        <li><strong>暂停 / 恢复键鼠响应</strong>：临时停止监听键鼠动作</li>
        <li><strong>开启 / 关闭鼠标穿透</strong>：穿透点击下方窗口，办公游戏零遮挡</li>
        <li><strong>重置位置 / 退出</strong>：一键归位主屏右下角，或播放「蹬桌下班」动画后退出</li>
      </ul>
    </td>
  </tr>
</table>

> [!NOTE]
> **本地隐私与配置持久化**：其他窗口获得焦点时，所有键盘与鼠标输入仍由前台应用正常接收，桌宠仅在本机内存中使用动作事件驱动画面动画，不记录也不上传任何输入内容（双人互动也不会发送）；今日统计只在本机保存每天的按键次数，「按所在城市」定位也只在本机换算成城市，不保存坐标。所有偏好设置与窗口坐标自动保存在 Windows `%APPDATA%\local.yierbubu.app\desktop.json` 或 macOS `~/Library/Application Support/local.yierbubu.desktop/desktop.json`。

---

<a id="lan"></a>

## 💌 双人互动

让两台电脑上的桌宠互相串门。两台连同一个 Wi-Fi，都装上支持双人互动的版本，然后配对一次：

1. 一台右键桌宠选「和 TA 配对…」，在设置页「双人互动」里点「生成配对码」。
2. 另一台也打开这里，3 分钟内输入这 6 位数字，点「配对」。

以后两边开着桌宠就会自动连上。

| 你做什么 | 对方看到什么 |
| --- | --- |
| 右键桌宠 →「去找 TA」→「写便利贴…」 | 便利贴「啪」地贴到脸上，再贴到窗户上；人回来动过键鼠后，再过 1 分钟自己飘落，点一下马上收起来。全文留在小本本里（最多 120 字） |
| 「去找 TA」→「扔纸团」「贴鬼脸便利贴」「关 TA 的灯」 | 桌宠当场挨捣乱，就算正在敲键也会演到那一下 |
| 按住自己桌宠的头揉一揉 | 飘起爱心；两边同时揉，会一起「贴贴」 |

- 「去找 TA」里可以开**勿扰**，开会或共享屏幕时不会被打扰。勿扰或桌宠隐藏时收到的捣乱不会补演，对方会看到「TA 在勿扰中」；便利贴不贴脸，只存进小本本，菜单上会显示几张没看。
- 没有服务器，消息加密后直接发给对方，只包含动作、小本本内容、角色和电脑名，不含你敲了什么键。没配对时不会打开网络端口。
- macOS 会询问「本地网络」权限，Windows 会弹防火墙提示，都要允许。

### 小本本

右键桌宠选「小本本…」，能看到两个人写的所有便利贴，写给对方的、写给自己的都在一起，两边内容一样。

- 写给对方的会飞过去贴脸；写给自己的只进本子，**对方也看得到**。
- 谁都可以删，删了两边都会消失，8 秒内可以撤销。不删就一直留着。
- TA 不在线也能写和删，等两台电脑都开着桌宠、连上同一个 Wi-Fi，会自动补上。
- 没配对时写的只留在这台电脑，以后配对了也不会发出去。换人配对时，以前的便利贴也不会发给新的人。
- 两边都要更新到有小本本的版本才能同步。便利贴以明文存在本机的 `memos.json` 里，和设置放在同一个文件夹。

### 连接和排查

- 想换一台配对，或重新配对，两边都要在设置页点一次「解除配对…」。
- 互相找不到时，确认没连访客网络、路由器没开「AP 隔离」，也可以展开「手动填 IP」试试。使用 UDP 端口 `47640`。
- 浏览器预览里可用「TA 发来」下拉框查看动画。

---

<a id="claude"></a>

## 🤖 Claude 联动

在设置页「Claude 联动」里点「安装」，桌宠就会跟着本机的 Claude Code（终端和桌面版 Code 标签页）一起上班：

| Claude 在做什么 | 桌宠的反应 |
| --- | --- |
| 思考 | 望着气泡出神、手指敲桌，偶尔亮起小灯泡 |
| 写代码 | 埋头敲键盘，代码小符号飘进气泡；忙久了会冒汗 |
| 跑命令 / 跑测试 | 敲下回车盯着结果 / 屏住呼吸看试管冒泡 |
| 读文件 / 查资料 | 戴上眼镜逐行扫读 / 眼睛跟着小地球转 |
| 叫帮手（子代理） | 另一位在气泡里一起敲 |
| 需要你确认、回答或看计划 | 蹦两下并弹出提示，几秒后自动收起；多个会话时会写上项目名 |
| 完成 / 出错 | 「好啦！」撒彩纸 / 「呜…」 |

- 你一敲键盘，桌宠就先听你的；Claude 的动作不计入今日敲键统计。
- 事件只发到本机回环地址，内容只用来判断 Claude 正在做什么，不保存也不外传。桌宠没开时钩子会安静跳过。
- 安装前会备份 `~/.claude/settings.json`，只追加自己的条目；卸载时也只删除自己的。新开的 Claude 会话才会用上钩子。
- 建议使用 Claude Code 2.1.335 或更新版本，旧版会提示不认识 `Interrupt` 事件。
- 开发时可用 `scripts/claude-event.sh` 手动发送事件，或在浏览器预览里用「Claude」下拉框切换。

---

<a id="quickstart"></a>

## 🛠️ 本地运行与打包安装

前置环境：**Node.js 18+**、**Rust (`cargo`)**（仅桌面端构建需要；纯浏览器预览只需 Node.js）。

```bash
# 1. 安装依赖
npm install

# 2. 启动桌面透明桌宠（Tauri v2 开发模式，默认占用 1420 端口）
npm run tauri:dev

# 或：仅在浏览器中快速预览（与桌面开发模式共用 1420 端口）
npm run dev
```

### 打包 macOS 应用与 DMG 安装镜像

在 macOS 上执行：

```bash
npm run tauri:build
```

构建完成后，会在以下路径生成 macOS 应用包与 DMG 安装镜像：

```text
src-tauri/target/release/bundle/macos/YIERBUBU.app
src-tauri/target/release/bundle/dmg/YIERBUBU_<版本>_<架构>.dmg
```

其中 `<架构>` 在 Apple Silicon 上为 `aarch64`，在 Intel Mac 上为 `x64`。

- 将 `YIERBUBU.app` 拖入「应用程序」文件夹即可使用。
- 首次开启后台全局键鼠同步时，请从菜单栏或右键桌宠打开「设置…」，在「全局键鼠同步」中点击「请求授权」，并在系统设置的 **隐私与安全性 → 输入监控** 中允许 `YIERBUBU`（如系统提示请重新打开应用）。
- 本地构建使用临时（ad-hoc）签名且未经 Apple 公证，适合在本机使用；直接分发给其他 Mac 会被 Gatekeeper 拦截。要装到另一台 Mac 上玩双人互动，可以在那台电脑上自己构建，或打开一次后到系统设置的 **隐私与安全性** 里点「仍要打开」。
- 临时签名下，每次重新构建或升级后「输入监控」授权都会失效：请在系统设置中移除旧的 `YIERBUBU` 条目后重新授权，或执行 `tccutil reset ListenEvent local.yierbubu.desktop`。

### 打包 Windows 标准安装程序

```bash
npm run tauri:build
```

构建完成后，会在以下路径生成标准 **NSIS 安装包**：

```text
src-tauri/target/release/bundle/nsis/YIERBUBU_<版本>_x64-setup.exe
```

<details>
<summary>📦 <b>安装、卸载与跨版本覆盖升级说明</b></summary>

<br />

- 安装包会将程序安装至独立目录，自动创建快捷方式，并在 Windows「已安装的应用」中注册标准卸载项。
- 后续版本升级只需更新版本号并重新执行 `npm run tauri:build`，直接运行新版安装程序即可**覆盖升级并完整保留用户配置**（`%APPDATA%\local.yierbubu.app\desktop.json`）。
- 如需校验前端 TypeScript 与 Vite 产物，可单独执行 `npm run build`。

</details>

---

## 📄 开源协议

本项目基于 [MIT License](./LICENSE) 开源。
