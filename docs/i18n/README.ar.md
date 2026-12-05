<div align="center" dir="rtl">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**لعبة تصويب تكتيكية حديثة بمنظور علوي 2.5D ومنصّة ألعاب قابلة للبرمجة على الخادم، مبنية بالكامل من الصفر باستخدام TypeScript وBun مع محرّكي WebGL2 وWebAudio مكتوبَين يدويًا — دون أي محرّك ألعاب خارجي.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · [Español](./README.es.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Português (BR)](./README.pt-BR.md) · **العربية** · [فارسی](./README.fa.md)

</div>

![القائمة الرئيسية في Scrim](../../docs/media/main-menu.png)

---

<div dir="rtl">

## لماذا Scrim؟

تجمع Scrim بين الوضوح التكتيكي لألعاب التصويب العلوية الكلاسيكية وبين خطّ تصيير 2.5D مخصّص، وتوليف صوتي مكاني، ومحاكاة حتمية متطابقة على مستوى البتّات، وحزمة تطوير برمجيات (SDK) معزولة للبرمجة النصية على الخادم. كل مباراة — سواءً فردية أو عبر الشبكة المحلية أو على خادم مخصّص — تعمل عبر البنية الخادمية الموثوقة نفسها.

| الركيزة | ما تقدّمه Scrim |
| --- | --- |
| **محرّك WebGL2 2.5D مكتوب يدويًا** | كاميرا منظور علوي مع إسقاط الجدران بتقنية تتبّع الأشعة عبر حقل ارتفاعات للبلاطات، وقواعد موحّدة لخطّ الرؤية والساتر والانحناء في 2.5D (إطلاق النار وقوفًا فوق الحواجز المنخفضة بارتفاع 0.95 م والاحتماء الكامل خلفها عند الانحناء)، وإضاءة شمس فورية ومصادر ضوء ديناميكية بظلال، وطقس متغيّر (رياح، ضباب، مطر، عاصفة، ثلج، عاصفة ثلجية) ودورات ليل ونهار مع ضوء القمر، وشخصيات وخامات إجرائية بتقنية SDF، وتوهّج (Bloom) سداسي المستويات، وتخطيط لوني ACES، وتشويه موجة الصدمة، وتحبيب سينمائي، واستعادة تلقائية عند فقدان سياق WebGL. |
| **محرّك صوت مكاني WebAudio مكتوب يدويًا** | توليد فوري لأصوات الأسلحة والإصابات والبيئة أثناء التشغيل مع توزيع ثلاثي الأبعاد عبر HRTF مُدار بمجمّع موارد (خطوات اتجاهية وإشارات مكانية)، وحجب صوتي وارتداد صدى الجدران، وتأخير المسافة وامتصاص الهواء، وطبقات طقس وأجواء متغيّرة، وحارس صوت ذاتي الإصلاح (`src/audio/guard.ts`) يرصد القيم غير المنتهية أو المرشّحات المنفلتة ويعيد بناء السلسلة الرئيسية تلقائيًا. |
| **محاكاة حتمية 64 Hz متطابقة بالبت** | محاكاة نقية تعتمد على بذور عشوائية صريحة دون أي استخدام لـ `Math.random` أو `Date` أو `performance.now`، ومبنية على `smath` (`src/core/smath.ts`، نقل IEEE-754 لمكتبة `fdlibm`) لضمان تطابق الفيزياء والقتال بتًّا ببتّ بين Bun/JavaScriptCore وV8. تتيح تسجيلات `.scrim-replay` مضغوطة بـ gzip مع التنقّل عبر الخطّ الزمني ومجموعة اختبارات تراجع مرجعية (*golden master*) مطابقة بايت ببايت. |
| **لعب جماعي بسلطة الخادم وإدارة متقدّمة** | بروتوكول ثنائي فوق قناة WebSocket موثوقة مقترنة بقناة رزم UDP غير موثوقة في تطبيق سطح المكتب مع رموز جلسة بطول 48 بت وتحديات التحقّق من المسار (مع تراجع سلس إلى WebSocket عند حجب UDP)، وتنبؤ ومصالحة على العميل، وتعويض زمن الاستجابة، وتصفية صارمة لضباب الحرب لكل عميل على الخادم، بالإضافة إلى وحدة تحكّم خادم بأسلوب CS وملف `server.cfg` و`rcon`. |
| **حزمة تطوير TypeScript على الخادم** | بيئة عزل QuickJS-NG WebAssembly مستقلة لكل سكربت مع ميزانيات معالج حتمية تُقاس بالمقاطعات وحدود ذاكرة صارمة. صمّم أسلحة وقواعد مخصّصة، واستفد من 64 خطافًا من نوع `before*`/`after*`، وعناصر واجهة HUD، وأوامر مخصّصة، ومنطق بوتات، وطلبات HTTP غير متزامنة اختيارية، وقاعدة بيانات SQLite دائمة لكل سكربت. لا يتلقّى العملاء سوى بيانات مُحقَّقة — دون إرسال أي شيفرة غير موثوقة مطلقًا. |

---

## أوضاع اللعب والألعاب المخصّصة

تأتي Scrim محمّلة بأوضاع تكتيكية مدمجة إلى جانب ألعاب مخصّصة كاملة مبنية باستخدام حزمة التطوير العامة.

### الأوضاع المدمجة

| الوضع | المعرّف | الخريطة الافتراضية | الملخّص |
| --- | --- | --- | --- |
| **Tutorial** | `tutorial` | `dust-yard` | دورة فردية موجَّهة من 14 درسًا تغطّي الحركة، والارتداد، والقنابل، والساتر 2.5D، والرؤية والصوت، والعتاد الخاص. |
| **Sandbox** | `sandbox` | `dust-valley` | ساحة مفتوحة للأسلحة المشتركة تضم كامل الترسانة، والمركبات، والمواقع الثابتة، والطائرات المسيّرة، والبناء، وعناصر Arcana، ولوحة القواعد والعتاد `F1`. |
| **Team Deathmatch** | `tdm` | `dust-yard` | فريقان يتنافسان للوصول إلى حدّ الإقصاءات أو نهاية الوقت (افتراضيًا 25 إقصاءً / 10 دقائق) بعتاد قتالي كامل. |
| **Deathmatch** | `dm` | `dust-yard` | قتال فردي مفتوح مع إعادة انتشار ديناميكية على كامل الخريطة بعيدًا عن خطوط رؤية الخصوم (افتراضيًا 15 إقصاءً). |
| **Elimination** | `elimination` | `dust-yard` | جولات جماعية بحياة واحدة في كل جولة (القياسي حتى 8 جولات / القصير حتى 4) — الأساس لأوضاع الجولات. |
| **Strike** | `strike` | `dust-strike` | وضع زرع وإبطال القنبلة التنافسي 5 ضد 5 مع اقتصاد جولات، ومناطق وقائمة شراء، وتبديل الأدوار في الشوط الثاني، ودون أدوات Sandbox (يتيح `strike-practice` الأدوات والمال غير المحدود). |
| **Heist** | `heist` | `depot` | تسلّل ليلي فردي: لصّ مزوّد بأداة فتح أقفال وقنبلة دخانية وأجهزة تشويش صوتي يتسلّل إلى مستودع يحرسه تسعة حراس، مع خزائن يتغيّر موقعها في كل محاولة ورصد بالضوء والصوت ثم الهروب. |
| **Capture the Flag** | `ctf` | `dust-yard` | الاستيلاء على العلم 4 ضد 4 (قياسي حتى 3 / سريع / طويل) مع تتبّع حامل العلم، وإعادة العلم باللمس، وبوتات تكتيكية حسب الدور. |
| **Nightfall** | `nightfall` | `depot` | الصمود من الغسق حتى الفجر (7 دقائق) مع تحوّل بعض الناجين إلى مصابي Hollow؛ الضوء يبطئهم، والمشاعل تحرقهم، والظلام يشفيهم. |
| **Beacon** | `beacon` | `dust-yard` | السيطرة عند الغسق على هالة ضوء ساطعة تنتقل كل 60 ثانية — البقاء داخل الضوء يمنح النقاط لكنه يكشف موقعك من بعيد. |
| **Base War** | `basewar` | `old-town` | وضع القائد من الأعلى: ابنِ مولّدات الوحدات وأبراج الدفاع، وأرسل حتى 200 وحدة لكل جانب عبر ثلاثة مسارات، وسيطر على المنصات الأمامية لتحطيم درع المقر المعادي، أو تقمّص أي وحدة حليفة مباشرة. |

### الألعاب المخصّصة المضمَّنة بالسكربت

| اللعبة المخصّصة | المعرّف | الخريطة | نظرة عامة |
| --- | --- | --- | --- |
| **Deadwatch** | `deadwatch` | `quarantine` | بقاء لا نهائي ضد موجات المصابين من لاعب واحد إلى 4 لاعبين، مع مستودع يضم 103 عروض، وشجرة مهارات من 76 عقدة، ومخطّط ترقية من 24 وحدة، وخمس فئات من الطائرات المرافقة، وعناصر Operative قابلة للتجنيد ([التفاصيل](../../examples/deadwatch/README.md)). |
| **Wildcard** | `wildcard` | `wildcard` | حلبة إقصاء جماعية 8 ضد 8 تسحب في كل جولة واحدة من 22 لعبة مصغّرة مختلفة عبر ساحات مخصّصة في *The Circuit* — مثل Frag Factory وGolden Shot وRocket Rumble وArms Race وKingpin وHot Potato ([التفاصيل](../../examples/wildcard/README.md)). |
| **Shardfall** | `shardfall` | `meridian` | لعبة تصويب أبطال 5 ضد 5 بنظام الجولات مع 10 أبطال (Duelist وInitiator وController وSentinel)، ومتجر عناصر من 3 أعمدة، وهدف السيطرة على الشظية، بالإضافة إلى ساحة التدريب `shardfall-demo` ([التفاصيل](../../examples/shardfall/README.md)). |
| **Doghouse** | `doghouse` | `doghouse` | ساحة إقصاء 8 ضد 8 للخوادم المخصّصة تضم 96 خلية توزيع عتاد عشوائي، والاحتفاظ بعتاد الناجين بين الجولات، وهدف قنبلة C4 لفريق Raiders ([التفاصيل](../../examples/doghouse/README.md)). |

### الخرائط المضمَّنة

`dust-valley` (192 × 128 م، الافتراضية) · `dust-yard` (64 × 48 م) · `dust-strike` (90 × 80 م) · `depot` (128 × 48 م) · `old-town` (208 × 120 م) · `quarantine` (82 × 70 م) · `wildcard` (150 × 201 م) · `meridian` (72 × 48 م) · `doghouse` (63 × 57 م)

---

## البدء السريع

### المتطلّبات الأساسية

- **[Bun](https://bun.sh/) `1.4.2`** — مثبّت بدقّة في ملف `.bun-version` (يتحقّق الاختبار `tests/toolchain.test.ts` من تطابق الإصدار).

### التطوير عبر المتصفّح

<div dir="ltr">

```bash
bun install
bun run dev
```

</div>

افتح `http://localhost:3000` (أو المنفذ المحدّد في `PORT` ضمن `.env`) في أي متصفّح مكتبي يدعم WebGL2. تفتح الصفحة افتراضيًا على **القائمة الرئيسية**، ويمكنك تمرير معاملات استعلام في الرابط للدخول مباشرة إلى مباراة مضبوطة مسبقًا:

<div dir="ltr">

```text
http://localhost:3000/?mode=strike&map=dust-strike&bots=4v5
http://localhost:3000/?mode=tdm&map=dust-yard&bots=3v3&difficulty=hard&weather=rain&time=22
http://localhost:3000/?menu=0                                  # Skip menu into default sandbox match
http://localhost:3000/?menu=1                                  # Force main menu regardless of other flags
http://localhost:3000/?join=ws://192.168.1.20:4477&name=Ada    # Join a server directly
```

</div>

### تطبيق سطح المكتب (العميل الرئيسي)

**تطبيق Electron لسطح المكتب** (`desktop/`) هو العميل الرئيسي للعبة. يعمل على **ANGLE Vulkan** في Windows (حيث يبني المظلّلات خلال 4–7 ثوانٍ بدلًا من دقائق تحت Chrome D3D11/FXC، مع انتقال تلقائي إلى D3D11 إن تعذّر ربط سلسلة التبديل على بطاقة الرسوميات)، وعلى **ANGLE OpenGL** في Linux، وعلى **ANGLE Metal** في macOS، ويعرض بمعدّل التحديث الأصلي لشاشتك.

<div dir="ltr">

```bash
bun run desktop:build             # Build game + server + package Windows x64 (release/Scrim-win32-x64/)
bun run desktop:install           # Install to %USERPROFILE%\Scrim\ with desktop shortcuts (Windows / WSL)
bun run desktop:build:linux       # Package Linux x64 release (release/Scrim-linux-x64/Scrim)
bun run desktop:build:demo        # Package Windows demo build (omits standalone server binary)
bun run desktop:build:demo:linux  # Package Linux demo build
```

</div>

> **نصيحة:** شغّل تطبيق سطح المكتب مع `--dev` لربطه مباشرة بخادم التطوير `bun run dev` عبر Vulkan، أو مرّر `--query=mode=strike&map=dust-strike` للدخول فورًا في المباراة.

### الخادم المخصّص واستضافة المباريات

لا حاجة لحسابات أو خوادم مطابقة خارجية؛ يتّصل اللاعبون مباشرة عبر العنوان.

- **الاستضافة من تطبيق سطح المكتب:** افتح **Main Menu › Host a game**، واختر الوضع والخريطة وعدد اللاعبين والمنفذ (الافتراضي `4477`) ثم اضغط **Host**. تعرض قائمة الإيقاف المؤقت (`Esc`) عنوان الشبكة القابل للمشاركة مع زر نسخ بنقرة واحدة، وينضم الأصدقاء عبر **Main Menu › Join a server**.
- **تشغيل خادم مخصّص بلا واجهة:**

<div dir="ltr">

```bash
bun run server --port=4477 --mode=tdm --map=dust-yard --bots=5v5
bun run server --config=examples/doghouse/server.json
bun run server:build              # Compile standalone binary: release/server/scrim-server(.exe)
```

</div>

للعب عبر الإنترنت، قم بتوجيه منفذي **TCP** (قناة WebSocket الموثوقة) و**UDP** (قناة الرزم لتطبيق سطح المكتب) على رقم المنفذ نفسه؛ وإن كان UDP مغلقًا يتراجع عملاء سطح المكتب والمتصفّح بسلاسة إلى WebSocket. يوفّر الخادم حالة JSON فورية على `http://<host>:<port>/status` ويدعم `server.cfg` و`SCRIM_ADMIN_TOKEN` و`rcon` والتسجيل التلقائي للإعادات المضغوطة بـ gzip. راجع الدليل الكامل لإدارة الخوادم في [server/README.md](../../server/README.md).

---

## عناصر التحكّم الأساسية

يمكن إعادة تخصيص جميع الأزرار من **Settings › Controls** (مع دعم كامل للوحة المفاتيح والفأرة ويد التحكّم).

| الإدخال | الوظيفة |
| --- | --- |
| `W A S D` / الفأرة | الحركة / التصويب (تميل الكاميرا تلقائيًا نحو المؤشّر) |
| الزر الأيسر / الزر الأيمن | إطلاق النار أو رمي القنابل / الوظيفة الثانوية (منظار، نمط إطلاق، كاتم صوت، ضربة قتال قريب قوية، وضعية درع الشغب) |
| `1`–`4`، `6`، `7`، `Q`، العجلة | السلاح الرئيسي، المسدّس، القتال القريب، القنابل، المعدّات القابلة للنشر (ألغام، عبوة ناسفة، صندوق ذخيرة، طائرة مسيّرة)، المستهلكات (ضمادة، حقيبة إسعاف)، تبديل السلاح |
| `R` / `E` / `G` | إعادة التذخير / التفاعل (أسلحة، أبواب، رشاشات ثقيلة، هاون، مركبات، طائرة مسيّرة، إبطال القنبلة) / إسقاط العنصر |
| `C` / `Shift` | الانحناء خلف الساتر المنخفض (صامت وأكثر ثباتًا) / المشي بصمت |
| `F` / `N` / `X` | المصباح اليدوي / نظارات الرؤية الليلية أو الحرارية / قناع الغاز |
| `Z` أو الزر الأوسط | إشارة تكتيكية وعجلة الإشارات (مرئية للفريق ويستجيب لها البوتات الحلفاء) |
| `B` / `M` / `Tab` / `P` | قائمة الشراء (Strike وDeadwatch وShardfall) / قائمة الفريق والمشاهدة / لوحة النتائج / تكبير الرادار |
| `F1` / `` ` `` / `Esc` | لوحة Sandbox / وحدة التحكّم / الإيقاف المؤقت والإعدادات |

---

## البرمجة النصية والألعاب المخصّصة

تشغّل **حزمة التطوير SDK v1.15.0** شيفرات TypeScript أو JavaScript على جانب الخادم داخل بيئة **QuickJS-NG WebAssembly** معزولة. تُنفَّذ السكربتات بحتمية تامة داخل نبضة المحاكاة 64 Hz وتُدمج تلقائيًا داخل ملفات الإعادة لضمان التشغيل المطابق، ولا يُرسَل أي كود قابل للتنفيذ إلى العملاء أبدًا.

<div dir="ltr">

```ts
import { command, hook, on, say } from "scrim";

// Intercept and modify gameplay before it commits
hook("beforeDamage", (ctx) => {
  if (ctx.source === "knife") return { damage: ctx.damage * 2 };
});

// React to completed simulation events
on("death", (e) => {
  if (e.headshot) say(`Headshot elimination by #${e.killerId}!`);
});

// Register chat or operator commands
command("!hello", (who) => {
  if (who) say(`Welcome to the match, ${who.name}.`);
});
```

</div>

لتشغيل أي سكربت على خادم مخصّص:

<div dir="ltr">

```bash
bun run server --mode=dm --map=dust-yard --script=examples/scripts/gun-game.ts
```

</div>

- **تعريفات TypeScript الكاملة:** [types/scrim.d.ts](../../types/scrim.d.ts)
- **أدلة SDK:** [64 خطافًا لدورة الحياة واللعب](../../docs/scripting-hooks.md) · [واجهة الأوامر والويدجات ومتغيّرات المحتوى](../../docs/scripting-power-api.md) · [التخزين الدائم SQLite لكل سكربت](../../docs/scripting-sqlite.md) · [طلبات HTTP غير المتزامنة من الخادم](../../docs/scripting-http.md) · [أهداف القنبلة والتحكّم بالبيئة](../../docs/scripting-objectives.md)
- **الأمثلة:** [examples/](../../examples/) — تشمل أوضاعًا كاملة ([deadwatch](../../examples/deadwatch/)، [wildcard](../../examples/wildcard/)، [shardfall](../../examples/shardfall/)، [doghouse](../../examples/doghouse/)) وسكربتات بداية مستقلة ([examples/scripts/](../../examples/scripts/)).

---

## البنية المعمارية وخريطة المستودع

<div dir="ltr">

```text
scrim/
├── index.ts                  # Bun dev & production static HTTP entry point
├── src/
│   ├── sim/                  # Pure, deterministic 64 Hz simulation (state, physics, 2.5D LOS, modes, bots, interest)
│   ├── core/                 # smath (fdlibm), seeded RNG streams, event emitter, input, build gates
│   ├── render/               # Hand-written WebGL2 renderer, GLSL shaders, occlusion, lighting, bloom/ACES
│   ├── audio/                # Procedural WebAudio engine, HRTF spatializer, wall echoes, self-healing guard
│   ├── client/               # Read-only replica driver, client systems, IK rig, looks, prediction & smoothing
│   ├── net/                  # Binary wire codec, delta compression, WebSocket & UDP datagram lanes
│   ├── server/               # Authoritative MatchServer, interest projection, seating, chat, admin console
│   ├── script/               # QuickJS-NG WASM sandbox, host bridge, guest SDK library, SQLite & HTTP bridges
│   ├── maps/                 # Data-driven map registry & procedural map builders
│   ├── custom-games/         # Bundled SDK scripts for shipped custom games
│   ├── replay/               # .scrim-replay gzipped tape encoder, header validation & seeking
│   └── ui/                   # Main menu shell, settings, console, HUD, radar, scoreboard, buy menus
├── server/                   # Headless dedicated server CLI, config loader, RCON & UDP host
├── desktop/                  # Electron main process, ANGLE GPU selector/fallback, host bridge, packager
├── examples/                 # Shipped custom game sources & starter scripts
├── types/                    # Generated public scripting SDK declarations (scrim.d.ts)
├── tools/                    # Production bundler, replay CLI, Playwright GPU shot harness, merge gate
├── tests/                    # Full test suite + byte-exact golden-master regression recordings
└── docs/                     # Architecture contracts, platform plan, scripting docs, i18n READMEs
```

</div>

- **عقود البنية ومواصفات المحرّك:** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
- **خطة المنصّة وقرارات التصميم:** [docs/plan/README.md](../../docs/plan/README.md)
- **الخريطة المرجعية لقاعدة الشيفرة:** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## الاختبارات والتحقّق

| الأمر | الغرض |
| --- | --- |
| `bun run check` | بوابة التحقّق الكاملة: فحص الأنواع + كامل حزمة الاختبارات + حزمة الإنتاج (`dist/`). |
| `bun run typecheck` | فحص TypeScript 7 على اللعبة و`desktop/` وأمثلة الألعاب المخصّصة. |
| `bun run test` | تشغيل كامل مجموعة الاختبارات عبر 8 مسارات متوازية (~5 ثوانٍ). |
| `bun run test:wire` | تشغيل اختبارات التكامل الكاملة لبروتوكول الشبكة الثنائي المسلسل. |
| `bun run desktop:build:check && bun run desktop:check` | بناء واختبار إقلاع تطبيق سطح المكتب (التحقّق من تركيب GPU والمظلّلات ومعدّل الإطارات). |
| `bun run desktop:sound` | تشغيل دقيقة مبرمجة صامتة في تطبيق سطح المكتب لقياس قنوات الصوت والتحقّق من حارس الصوت. |
| `bun run desktop:net` / `bun run desktop:host` | اختبارات شاملة للعب الشبكي بين عدّة تطبيقات واستضافة/انضمام مباشر من القائمة. |
| `bun tools/replay.ts record <file> [mode] [map] [bots] [sec]` | تسجيل إعادة مباراة حتمية بلا واجهة. |
| `bun tools/replay.ts check <file>` | إعادة تشغيل ملف `.json` أو `.scrim-replay` والتحقّق من تطابق كل بصمات الحالة المسجّلة. |
| `bun tools/shot.ts <scenario> <outDir>` | التقاط لقطات شاشة مصيَّرة عبر GPU للتحقّق البصري باستخدام Playwright. |

---

## المساهمة، الأمان، سجل التغييرات والترخيص

- **المساهمة:** راجع [CONTRIBUTING.md](../../CONTRIBUTING.md) للاطّلاع على سير العمل ومعايير كتابة الشيفرة واتفاقية ترخيص المساهمين المطلوبة لطلبات الدمج (Pull Requests).
- **مدوّنة السلوك:** تخضع المشاركة المجتمعية لـ [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md).
- **الأمان:** يُرجى الإبلاغ عن الثغرات الأمنية بمسؤولية وفقًا لـ [SECURITY.md](../../SECURITY.md).
- **سجل التغييرات:** يُوثَّق تاريخ الإصدارات وأبرز التعديلات في [CHANGELOG.md](../../CHANGELOG.md).
- **إشعارات الجهات الخارجية:** ترد نسب الحقوق للتبعيات والخطوط المضمَّنة في [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md).

### الترخيص

**الكود المصدري متاح — جميع الحقوق محفوظة (Source-Available — All Rights Reserved).** يحقّ لك استنساخ Scrim وبناؤها وتشغيلها محليًا للاستخدام الشخصي غير التجاري، وكذلك عمل Fork للمستودع لتقديم طلبات دمج (Pull Requests). أمّا إعادة التوزيع أو الاستخدام التجاري أو استضافة نسخ تجارية مشتقّة أو تغيير العلامة التجارية فتتطلّب إذنًا كتابيًا مسبقًا من `catinrage`. راجع الشروط الكاملة في [LICENSE](../../LICENSE).

</div>
