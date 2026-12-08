<div align="center" dir="rtl">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**لعبة تكتيكية حديثة بمنظور علوي 2.5D ومنصّة ألعاب مخصّصة قابلة للبرمجة على الخادم — مبنية من الصفر بلغة TypeScript وBun مع WebGL2 وWebAudio مكتوبَين يدويًا، ودون أي محرّك ألعاب خارجي.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Download on itch.io](https://img.shields.io/badge/itch.io-Download-fa5c5c?logo=itchdotio&logoColor=white)](https://catinrage.itch.io/scrim)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · [Español](./README.es.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Português (BR)](./README.pt-BR.md) · **العربية** · [فارسی](./README.fa.md)

</div>

![القائمة الرئيسية في Scrim](../../docs/media/main-menu.png)

<p align="center" dir="rtl">
  <strong>⬇ <a href="https://catinrage.itch.io/scrim">التنزيل من itch.io</a></strong>
  &nbsp;·&nbsp;
  <strong>📦 <a href="https://github.com/catinrage/scrim/releases">إصدارات GitHub</a></strong>
  &nbsp;·&nbsp;
  <strong>▶ <a href="https://www.youtube.com/watch?v=_R-aph8DnRc">مشاهدة العرض التشويقي</a></strong>
</p>

---

<div dir="rtl">

## ما هي Scrim؟

تجمع Scrim بين الوضوح التكتيكي الحاد لألعاب التصويب العلوية الكلاسيكية وبين محرّك تصيير 2.5D وصوت مكاني مخصّص، ومحاكاة حتمية متطابقة على مستوى البتّات، ومنصّة كاملة للألعاب المخصّصة بروح CS2D وSourceMod. العب فرديًا عبر **Tutorial** التفاعلي داخل اللعبة والأوضاع التكتيكية المدمجة — من إبطال القنبلة التنافسي والتسلّل الليلي إلى Battle Royale بـ 64 مقاتلًا — أو استضف المباريات مباشرةً لأصدقائك دون حاجة إلى VPS أو حسابات، أو ابنِ وانشر ألعابًا مخصّصة جديدة بالكامل باستخدام **Scrim Tools**.

كل مباراة — فردية، أو عبر الشبكة المحلية، أو مستضافة من سطح المكتب، أو على خادم مخصّص — تعمل عبر البنية الخادمية الموثوقة نفسها بالضبط.

---

## محرّك مخصّص مكتوب يدويًا

لا وجود لـ Unity أو Unreal أو Godot أو Three.js. كل نظام فرعي مكتوب من الصفر بلغة TypeScript:

| النظام الفرعي | أبرز المزايا |
| --- | --- |
| **مصيّر WebGL2 2.5D** | كاميرا منظور علوي مع إسقاط الجدران بتقنية تتبّع الأشعة عبر حقل ارتفاعات للبلاطات، وقواعد موحّدة لخطّ الرؤية وساتر الانحناء في 2.5D (إطلاق النار وقوفًا فوق الساتر بارتفاع 0.95 م؛ والاختباء الكامل تحته عند الانحناء)، وشمس فورية وأضواء ديناميكية بظلال، وطقس ديناميكي (رياح، ضباب، مطر، عاصفة، ثلج، عاصفة ثلجية) ودورات ليل ونهار مع ضوء القمر، وشخصيات وخامات إجرائية بتقنية SDF، وتوهّج (Bloom) سداسي المستويات، وتخطيط لوني ACES، وتشويه موجة الصدمة، وتحبيب سينمائي، واستعادة تلقائية عند فقدان سياق WebGL. |
| **محرّك WebAudio المكاني** | توليد فوري لأصوات الأسلحة والإصابات والبيئة أثناء التشغيل مع توزيع ثلاثي الأبعاد عبر HRTF مُدار بمجمّع موارد (خطوات اتجاهية وإشارات صوتية)، وحجب صوتي وارتداد صدى الجدران، وتأخير المسافة وامتصاص الهواء، وطبقات طقس وأجواء ديناميكية، وحارس صوت ذاتي الإصلاح (`src/audio/guard.ts`) يرصد القيم غير المنتهية أو المرشّحات المنفلتة ويعيد بناء السلسلة الرئيسية تلقائيًا. |
| **محاكاة 64 Hz متطابقة بالبت** | محاكاة نقية ببذرة حتمية دون أي استخدام لـ `Math.random` أو `Date` أو `performance.now`، مبنية على `smath` (`src/core/smath.ts`، نقل IEEE-754 لمكتبة `fdlibm`) لتتطابق الفيزياء والقتال بتًّا ببتّ بين Bun/JavaScriptCore وV8. تتوسّع حتى عوالم بمساحة 768 × 768 م مع توجيه HPA* بدقّة 32 × 32، وتدعم تسجيلات `.scrim-replay` المضغوطة بـ gzip والقابلة للتنقّل، ومجموعة اختبارات مرجعية (*golden-master*) مطابقة بايت ببايت. |
| **لعب جماعي دون VPS** | مرمّز شبكي ثنائي فوق قناة WebSocket موثوقة مقترنة بقناة رزم UDP غير موثوقة على سطح المكتب (مع تراجع سلس إلى WebSocket)، وتنبؤ ومصالحة على العميل، وتعويض زمن الاستجابة، و**توجيه منافذ UPnP** تلقائي على سطح المكتب، و**اكتشاف LAN عبر UDP** دون أي إعداد، وميزة **Reconnect & Seat Hold** (`mp.seat_hold_s`)، و**التصويت على الخريطة/الوضع نهاية المباراة** (`sv.map_vote`)، ووحدة تحكّم بأسلوب CS وملف `server.cfg` و`rcon`. |

---

## منصّة الألعاب المخصّصة واستوديو الإنشاء

يحوّل **SDK v1.15.0** في Scrim كل خادم إلى منصّة ألعاب قابلة للبرمجة. حزّم الخرائط والقواعد والعناصر والمظلّلات والمؤثرات البصرية والنماذج ثلاثية الأبعاد وواجهات المستخدم ومنطق TypeScript على الخادم داخل مجلّدات مستقلّة (`addons/<id>/scrim.json`) تقوم الخوادم تلقائيًا بتجميعها في حزم `.scrimpack` مُتحقَّق منها عبر SHA-256 لتنزيلها من قِبل اللاعبين المنضمّين.

- **بيئة تشغيل TypeScript على الخادم**: تعمل داخل بيئة عزل **QuickJS-NG WebAssembly** مستقلّة لكل سكربت على نبضة 64 Hz مع 64 خطافًا للعب من نوع `before*`/`after*`، وواجهة برمجة ذكاء البوتات (`bot.*`)، وتخزين SQLite دائم لكل سكربت، وطلبات HTTP غير متزامنة اختيارية، ودمج مطابق تمامًا داخل الإعادات.
- **Scrim Surface وSyncTables**: ابنِ واجهات HUD كاملة بـ HTML/CSS/TypeScript (`ui/`) داخل إطار `iframe` شفاف معزول مع تمرير المؤشّر، ومفتاح تبديل `Shift+F8`، وأحداث مُنمّطة ثنائية الاتجاه (`ui.send` / `ui.on`)، وإسقاط ثلاثي الأبعاد (`worldToScreen`)، وجداول **SyncTables** مفلترة حسب نطاق الاهتمام (`tables.set` / `setFor` / `setTeam`).
- **خطّ تعديل ثلاثي الأبعاد من 4 مستويات**:
  1. **الأجواء والكاميرا وتدريج الألوان (`graphics.*`)**: معالجة لاحقة على مستوى المباراة أو اللاعب، وتجاوزات الضباب والشمس والإضاءة المحيطة، وتكبير/إمالة/اهتزاز/وميض الكاميرا.
  2. **مظلّلات GLSL لاحقة مخصّصة (`shaders/*.frag`)**: مظلّلات Fragment بملء الشاشة مع فحص أمان ثابت وخيار التبديل `video.custom_shaders`.
  3. **مؤثرات VFX وأضواء ثلاثية الأبعاد وأشعّة وملصقات مخصّصة (`data/vfx.json`، `vfx.*`)**: وصفات جسيمات وموجات صدمة متعدّدة الطبقات مع أضواء نقطية/كشّافة ثلاثية الأبعاد وأشعّة وملصقات دائمة.
  4. **نماذج 3D SDF وعناصر مخصّصة (`data/models.json`، `data/items.json`، `models.*`)**: أسلحة ومجسمات وممثّلون ومبانٍ إجرائية ثلاثية الأبعاد بتقنية SDF تُجمَّع ديناميكيًا في أطلس نماذج WebGL2.
- **Scrim Tools وScrim Hammer (`--tools`)**: استوديو إنشاء مستقلّ مرفق مع كل إصدار لسطح المكتب، يضمّ محرّر الخرائط الحيّ على WebGL2 **Scrim Hammer** (التماثل/الانعكاس، النسخ واللصق بالتحديد المتعدّد، الإضاءة، المركبات)، ومحرّري **3D Models** و**Custom Items**، وباني `.scrimpack` بنقرة واحدة، و**Test Play** جنبًا إلى جنب.

<div dir="ltr">

```ts
import { command, hook, on, say } from "scrim";

hook("beforeDamage", (ctx) => {
  if (ctx.source === "knife") return { damage: ctx.damage * 2 };
});

on("death", (e) => {
  if (e.headshot) say(`Headshot elimination by #${e.killerId}!`);
});

command("!hello", (who) => {
  if (who) say(`Welcome to the match, ${who.name}.`);
});
```

</div>

- **النموذج المرجعي:** [examples/packages/prism-showcase](../../examples/packages/prism-showcase/README.md) — يستعرض Scrim Surface وSyncTables وجميع مستويات التعديل ثلاثي الأبعاد الأربعة، و3 مظلّلات GLSL مخصّصة، و3 أسلحة 3D SDF مخصّصة، وقيادة فرقة البوتات.
- **تعريفات SDK:** [types/scrim.d.ts](../../types/scrim.d.ts) · [types/scrim-ui.d.ts](../../types/scrim-ui.d.ts)
- **الأدلة:** [64 خطافًا](../../docs/scripting-hooks.md) · [واجهة الأوامر والويدجات والمحتوى](../../docs/scripting-power-api.md) · [تخزين SQLite الدائم](../../docs/scripting-sqlite.md) · [HTTP غير المتزامن](../../docs/scripting-http.md) · [الأهداف](../../docs/scripting-objectives.md) · [الأمثلة](../../examples/)

---

## الأمان واللعب النظيف من صميم التصميم

الأمان والنزاهة التنافسية مبنيان في صلب معمارية المحرّك بدلًا من إضافتهما لاحقًا:

- **منع كشف الجدران وتأطير 16:9 عادل بالتصميم**: تعمل كل مباراة على `MatchServer` موثوق مع تصفية صارمة لضباب الحرب لكل عميل (`src/sim/field-groups.ts`، `src/sim/interest/`). تُزال بيانات الأعداء المخفيين وحالة الخادم وعقول البوتات قبل التسلسل ولا تغادر الخادم أبدًا؛ ولا يقرأ كود العميل سوى نسخة مقروءة فقط ومُنمّطة بدقّة. وعبر جميع نسب عرض الشاشات (`4:3`، `16:10`، `16:9`، `21:9`، `32:9`)، يفرض خيار **Settings › Video › Display › Viewport** خطوط الرؤية القتالية 16:9 وحدود التكبير نفسها بالضبط — إمّا بتنعيم تضاريس ثابتة معتمة في الحواف الإضافية (**Fog-masked fill**، الافتراضي) أو بالتأطير بأشرطة داكنة (**Fit 16:9**) مع إبقاء جميع الكيانات الديناميكية والملصقات والأضواء وموجات الصدمة وآثار العشب والحرارة الحرارية محصورة داخل إطار 16:9.
- **عملاء للبيانات فقط وتعديل معزول**: الانضمام إلى خادم معدّل لا ينزّل ولا ينفّذ مطلقًا أي سكربتات أصلية أو خادمية غير موثوقة. تعمل سكربتات الخادم داخل بيئات عزل QuickJS-NG WebAssembly محكومة بعدّاد مقاطعات وسقف ذاكرة. وتعمل واجهات **Scrim Surface** المخصّصة داخل `<iframe>` بسياسة CSP صارمة (`sandbox="allow-scripts"`، `connect-src 'none'`) دون أي وصول للشبكة أو المضيف، كما تجتاز مظلّلات GLSL اللاحقة المخصّصة مدقّق أمان ثابتًا (بلا حلقات `while`، وبحدود للتكرارات وقراءات الخامات) إضافةً إلى مراقب GPU أثناء التشغيل.
- **سلامة تثبيت العميل والتحديثات التلقائية المُتحقَّق منها و`sv.pure`**: تفعّل نسخ Electron لسطح المكتب تحصين **FuseV1** الأصلي (`EnableEmbeddedAsarIntegrityValidation` و`OnlyLoadAppFromAsar` وتعطيل `RunAsNode` و`NODE_OPTIONS` و`--inspect`)، وتتحقّق من بصمات SHA-256 في `resources/integrity.json` عند الإقلاع، وتدعم **التحديثات التلقائية من GitHub Releases** بنقرة واحدة (قائمة سماح صارمة لمضيفي HTTPS، والتحقّق من `SHA256SUMS.txt`، وفحص سلامة مرحلي، وتبديل آمن قابل للتراجع؛ وتدعم الخوادم المستقلّة الآلية نفسها عبر `scrim-server --check-update` / `--update`). ويمكن لمشغّلي الخوادم فرض عملاء غير معدّلين عند الدخول عبر `sv.pure` / `sv.pure_hash` (`--pure`، `--pure-hash`).
- **شبكة محصّنة وصفر تتبّع**: تستخدم قناة رزم UDP رموز جلسة بطول 48 بت وتحديات التحقّق من مسار النظير؛ كما أن مفكّكات البروتوكول الثنائي وحدّ `rewindCap` لتعويض التأخير مقيّدان بصرامة؛ ويحدّ `RconGuard` من معدّل محاولات المصادقة؛ ولا تجمع Scrim **أي بيانات تتبّع أو تليميتري** — فالتشخيصات الاختيارية تُصدَّر محليًا حصرًا عبر **Settings › Game › Export bug report** مع تنقيح تلقائي لبيانات الاعتماد والرموز.

---

## البدء السريع

### التنزيل واللعب (تطبيق سطح المكتب — العميل الرئيسي)

نزّل الحزم الجاهزة لنظامي **Windows x64** و**Linux x64** (شاملةً **Scrim** و**Scrim Tools** والخادم المستقلّ **scrim-server**) من [itch.io](https://catinrage.itch.io/scrim) أو [GitHub Releases](https://github.com/catinrage/scrim/releases).

يعمل تطبيق Electron لسطح المكتب على **ANGLE Vulkan** في Windows (حيث يبني المظلّلات خلال ثوانٍ مع تراجع تلقائي إلى D3D11 عند فشل التعريف)، و**ANGLE OpenGL** في Linux، و**ANGLE Metal** في macOS.

- **الاستضافة للأصدقاء:** افتح **Main Menu › Host a game**، واختر أي وضع أو حزمة مخصّصة واضغط **Host**. تحاول الاستضافة على سطح المكتب إجراء **توجيه منافذ تلقائي عبر UPnP** وتعرض عناوين LAN والعناوين العامة القابلة للمشاركة في قائمة الإيقاف المؤقت (`Esc`). ينضم الأصدقاء عبر **Join a server** أو قائمة **Local network** الحية.
- **تشغيل Scrim Tools:** شغّل `Scrim-Tools.cmd` (على Windows)، أو `./Scrim-Tools` (على Linux)، أو مرّر `--tools`.

### البناء والتطوير من المصدر

يتطلّب **[Bun](https://bun.sh/) `1.4.2`** بالضبط (مثبّت في `.bun-version` ومفروض عبر `tests/toolchain.test.ts`).

<div dir="ltr">

```bash
bun install
bun run dev                  # Local browser dev server (http://localhost:3000)
bun run desktop:build        # Build game + server + Windows x64 package (release/Scrim-win32-x64/)
bun run desktop:install      # Install to %USERPROFILE%\Scrim\ with Scrim & Scrim Tools shortcuts
bun run desktop:build:linux  # Build Linux x64 package (release/Scrim-linux-x64/Scrim)
```

</div>

### الخادم المخصّص بلا واجهة

<div dir="ltr">

```bash
bun run server --port=4477 --mode=tdm --map=harbor --bots=5v5
bun run server --addon=examples/packages/prism-showcase --port=4477
bun run server:build         # Compile standalone binary: release/server/scrim-server(.exe)
```

</div>

وجّه **TCP** (لـ WebSocket) و**UDP** (لرزم سطح المكتب) على المنفذ نفسه للعب عبر الإنترنت. تدعم الملفات التنفيذية المستقلّة `scrim-server --version` و`--check-update` و`--update` المُتحقَّق منه عبر SHA-256. راجع [server/README.md](../../server/README.md) لتفاصيل `server.cfg` و`rcon` و`sv.pure` وأوامر وحدة التحكّم.

---

## البنية المعمارية وخريطة المستودع

<div dir="ltr">

```text
scrim/
├── index.ts                  # Bun dev & production static HTTP entry point
├── src/
│   ├── sim/                  # Pure, deterministic 64 Hz simulation (physics, 2.5D LOS, modes, bots, interest)
│   ├── core/                 # smath (fdlibm), seeded RNG streams, events, integrity manifest, build gates
│   ├── render/               # Hand-written WebGL2 renderer, GLSL shaders, lighting, bloom/ACES, custom VFX/models
│   ├── audio/                # Procedural WebAudio engine, HRTF spatializer, wall echoes, self-healing guard
│   ├── client/               # Read-only replica driver, IK rig, looks, prediction & smoothing, desktop bridge
│   ├── net/                  # Binary wire codec, delta compression, WebSocket & UDP datagram lanes
│   ├── server/               # Authoritative MatchServer, interest projection, seating, chat, admin console
│   ├── script/               # QuickJS-NG WASM sandbox, host bridge, guest SDK, SQLite & HTTP bridges
│   ├── packages/             # .scrimpack bundler, SHA-256 verifier, Surface UI & custom asset validation
│   ├── maps/                 # Data-driven map registry & procedural map builders
│   ├── replay/               # .scrim-replay gzipped tape encoder, header validation & seeking
│   ├── editor/ & tools-app/  # Scrim Hammer live WebGL2 map editor & Scrim Tools studio UI
│   └── ui/                   # Main menu shell, settings, console, HUD, radar, scoreboard, Surface iframe host
├── server/                   # Headless dedicated server CLI, config loader, RCON & UDP host
├── desktop/                  # Electron main process, FuseV1, integrity check, auto-updater, UPnP, bug-report export, packager
├── examples/                 # Reference addon packages (prism-showcase, arena-duel), custom games & scripts
├── types/                    # Public TypeScript SDK declarations (scrim.d.ts, scrim-ui.d.ts)
├── tools/                    # Production bundler, release CLI, replay CLI, Playwright GPU shot harness
├── tests/                    # Automated test suite + byte-exact golden-master regression recordings
└── docs/                     # Architecture contracts, platform plan, release checklist, scripting guides
```

</div>

- **العقود والمواصفات:** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) · **خطة المنصّة:** [docs/plan/README.md](../../docs/plan/README.md) · **خريطة قاعدة الشيفرة:** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## الاختبارات والتحقّق

| الأمر | الغرض |
| --- | --- |
| `bun run check` | البوابة الكاملة: فحص الأنواع + كامل مجموعة الاختبارات + حزمة الإنتاج (`dist/`). |
| `bun run typecheck` | فحوصات TypeScript 7 على اللعبة و`desktop/` وأمثلة الألعاب المخصّصة المضمَّنة. |
| `bun run test` | تشغيل كامل مجموعة الاختبارات عبر 8 مسارات متوازية (~5 ثوانٍ). |
| `bun run test:wire` | تشغيل اختبارات التكامل لبروتوكول الشبكة الثنائي المسلسل والاتصال. |
| `bun run desktop:build:check && bun run desktop:check` | بناء واختبار إقلاع تطبيق سطح المكتب (التحقّق من تركيب GPU والمظلّلات ومعدّل الإطارات الأصلي). |
| `bun run desktop:sound` | تشغيل دقيقة مبرمجة صامتة في تطبيق سطح المكتب لقياس قنوات الصوت والتحقّق من حارس الصوت. |
| `bun run desktop:net` / `bun run desktop:host` | التحقّق الشامل من اللعب الشبكي بين عدّة تطبيقات والاستضافة/الانضمام داخل التطبيق. |
| `bun tools/replay.ts record/check <file>` | تسجيل إعادة مباراة حتمية أو التحقّق منها بايت ببايت. |
| `bun tools/shot.ts <scenario> <outDir>` | التقاط لقطات شاشة مصيَّرة عبر GPU للتحقّق باستخدام Playwright. |

---

## المساهمة، الإصدارات، الأمان والترخيص

- **المساهمة:** راجع [CONTRIBUTING.md](../../CONTRIBUTING.md) لإرشادات سير العمل والثوابت الهندسية ومنحة ترخيص المساهمين.
- **الإصدارات والترقيم:** راجع [docs/VERSIONING.md](../../docs/VERSIONING.md) لنظام الترقيم رباعي الأجزاء (`MAJOR.MINOR.PATCH.HOTFIX`) و[docs/RELEASE-CHECKLIST.md](../../docs/RELEASE-CHECKLIST.md) لقائمة التحقّق والنشر قبل الوسم.
- **سجل التغييرات:** يُتابَع تاريخ الإصدارات في [CHANGELOG.md](../../CHANGELOG.md).
- **الأمان:** أبلغ عن الثغرات الأمنية بخصوصية وفقًا لـ [SECURITY.md](../../SECURITY.md).
- **مدوّنة السلوك والإشعارات:** [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md) · [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)

### الترخيص

**الكود المصدري متاح — جميع الحقوق محفوظة (Source-Available — All Rights Reserved).** يحقّ لك استنساخ Scrim وبناؤها وتشغيلها محليًا للاستخدام الشخصي غير التجاري، وعمل Fork للمستودع لتقديم طلبات دمج (Pull Requests). أمّا إعادة التوزيع أو الاستخدام التجاري أو استضافة نسخ تجارية مشتقّة أو تغيير العلامة التجارية فتتطلّب إذنًا كتابيًا مسبقًا من `catinrage`. راجع [LICENSE](../../LICENSE) للشروط الكاملة.

</div>
