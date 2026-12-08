<div align="center" dir="rtl">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**یک بازی تاکتیکی مدرن ۲.۵ بعدی با نمای از بالا و پلتفرم بازی‌های سفارشی اسکریپت‌پذیر در سمت سرور — ساخته‌شده از پایه با TypeScript و Bun همراه با WebGL2 و WebAudio دست‌نویس، و بدون هیچ موتور بازی‌سازی شخص ثالث.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Download on itch.io](https://img.shields.io/badge/itch.io-Download-fa5c5c?logo=itchdotio&logoColor=white)](https://catinrage.itch.io/scrim)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · [Español](./README.es.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Português (BR)](./README.pt-BR.md) · [العربية](./README.ar.md) · **فارسی**

</div>

![منوی اصلی Scrim](../../docs/media/main-menu.png)

<p align="center" dir="rtl">
  <strong>⬇ <a href="https://catinrage.itch.io/scrim">دانلود از itch.io</a></strong>
  &nbsp;·&nbsp;
  <strong>📦 <a href="https://github.com/catinrage/scrim/releases">انتشارهای GitHub</a></strong>
  &nbsp;·&nbsp;
  <strong>▶ <a href="https://www.youtube.com/watch?v=_R-aph8DnRc">تماشای تیزر گیم‌پلی</a></strong>
</p>

---

<div dir="rtl">

## Scrim چیست؟

Scrim شفافیت تاکتیکی تیز و دقیق شوترهای کلاسیک نمای از بالا را با یک موتور اختصاصی رندر ۲.۵ بعدی و صدای فضایی، شبیه‌سازی کاملاً قطعی در سطح بیت و یک پلتفرم کامل ساخت بازی سفارشی در حال‌وهوای CS2D و SourceMod پیوند می‌دهد. می‌توانید تک‌نفره در **Tutorial** تعاملی درون بازی و حالت‌های تاکتیکی داخلی — از خنثی‌سازی بمب رقابتی و مخفی‌کاری شبانه گرفته تا Battle Royale با ۶۴ مبارز — بازی کنید، بدون نیاز به VPS یا حساب کاربری مستقیم برای دوستانتان میزبان مسابقه شوید، یا با **Scrim Tools** بازی‌های سفارشی کاملاً جدید بسازید و منتشر کنید.

هر مسابقه — تک‌نفره، LAN، میزبانی‌شده از دسکتاپ یا سرور اختصاصی — دقیقاً از همان معماری سرور مرجع (Authoritative) عبور می‌کند.

---

## موتور اختصاصی دست‌نویس

خبری از Unity، Unreal، Godot یا Three.js نیست. هر زیرسیستم از پایه به زبان TypeScript نوشته شده است:

| زیرسیستم | ویژگی‌های برجسته |
| --- | --- |
| **رندرر ۲.۵ بعدی WebGL2** | دوربین پرسپکتیو از بالا با پرتوگیری (Ray-casting) دیوارها روی میدان ارتفاع کاشی‌ها، قوانین یکپارچه خط دید و سنگر نشسته در ۲.۵ بعدی (در حالت ایستاده از روی سنگر ۰.۹۵ متری شلیک می‌کنید؛ در حالت نشسته کاملاً زیر آن پنهان می‌شوید)، نور خورشید بلادرنگ و نورهای پویا با سایه، آب‌وهوای پویا (باد، مه، باران، طوفان، برف، کولاک) و چرخه شبانه‌روز با مهتاب، شخصیت‌ها و متریال‌های رویه‌ای SDF، بلوم شش‌سطحی، نگاشت رنگی ACES، اعوجاج موج انفجار، دانه‌بندی فیلم و بازیابی خودکار هنگام از دست رفتن کانتکست WebGL. |
| **موتور صوتی فضایی WebAudio** | سنتز بلادرنگ سلاح‌ها، اصابت‌ها و محیط با پن کردن سه‌بعدی HRTF به‌صورت Pool‌شده (صدای پای جهت‌دار و نشانه‌های آکوستیک)، انسداد صوتی دیوارها و پژواک دیواری، تأخیر فاصله و جذب هوا، بسترهای پویا برای آب‌وهوا و محیط، و نگهبان صوتی خودترمیم‌شونده (`src/audio/guard.ts`) که مقادیر نامتناهی یا فیلترهای از کنترل خارج‌شده را تشخیص می‌دهد و زنجیره اصلی صدا را خودکار بازسازی می‌کند. |
| **شبیه‌سازی ۶۴ هرتز کاملاً قطعی (Bit-Exact)** | شبیه‌سازی خالص و بذرپایه بدون هیچ استفاده‌ای از `Math.random`، `Date` یا `performance.now` با تکیه بر `smath` (`src/core/smath.ts`، پورت IEEE-754 از `fdlibm`) تا نبرد و فیزیک بین Bun/JavaScriptCore و V8 بیت‌به‌بیت یکسان باشند. تا دنیاهای ۷۶۸ × ۷۶۸ متری با مسیریابی HPA* ۳۲ × ۳۲ مقیاس‌پذیر است و ضبط‌های فشرده gzip و قابل جابه‌جایی `.scrim-replay` و مجموعه تست‌های Golden Master با دقت بایت‌به‌بایت را تغذیه می‌کند. |
| **چندنفره بدون نیاز به VPS** | کدک شبکه‌ای باینری روی کانال مطمئن WebSocket در کنار کانال دیتاگرم نامطمئن UDP در نسخه دسکتاپ (با بازگشت روان به WebSocket)، پیش‌بینی و همگام‌سازی سمت کلاینت، جبران تأخیر، **پورت‌فورواردینگ خودکار UPnP** در دسکتاپ، **کشف شبکه محلی UDP LAN** بدون پیکربندی، قابلیت **Reconnect & Seat Hold** (`mp.seat_hold_s`)، **رأی‌گیری نقشه/حالت پایان مسابقه** (`sv.map_vote`)، کنسول به سبک CS، فایل `server.cfg` و `rcon`. |

---

## پلتفرم بازی‌های سفارشی و استودیو سازندگان

**SDK نسخه v1.15.0** در Scrim هر سرور را به یک پلتفرم بازی برنامه‌پذیر تبدیل می‌کند. نقشه‌ها، قوانین، آیتم‌ها، شیدرها، جلوه‌های ویژه (VFX)، مدل‌های سه‌بعدی، رابط کاربری و منطق TypeScript سمت سرور را در پوشه‌های مستقل (`addons/<id>/scrim.json`) بسته‌بندی کنید تا سرورها آن‌ها را به‌طور خودکار به بسته‌های دانلودی `.scrimpack` تأییدشده با SHA-256 برای بازیکنان ملحق‌شده تبدیل کنند.

- **محیط اجرای TypeScript سمت سرور**: درون یک سندباکس ایزوله **QuickJS-NG WebAssembly** برای هر اسکریپت روی تیک ۶۴ هرتزی اجرا می‌شود؛ همراه با ۶۴ هوک گیم‌پلی `before*`/`after*`، API هوش مصنوعی ربات‌ها (`bot.*`)، ذخیره‌سازی پایدار SQLite برای هر اسکریپت، درخواست‌های HTTP ناهمگام اختیاری و تعبیه دقیق در فایل‌های بازپخش.
- **Scrim Surface و SyncTables**: رابط‌های HUD کاملاً سفارشی با HTML/CSS/TypeScript (`ui/`) را داخل یک iframe شفاف و ایزوله با عبور اشاره‌گر، کلید `Shift+F8`، رویدادهای تایپ‌شده دوطرفه (`ui.send` / `ui.on`)، نگاشت سه‌بعدی (`worldToScreen`) و جداول **SyncTables** با دامنه دید هوشمند (`tables.set` / `setFor` / `setTeam`) بسازید.
- **خط لوله ۴ سطحی مادینگ سه‌بعدی**:
  1. **اتمسفر، دوربین و درجه‌بندی رنگ (`graphics.*`)**: پس‌پردازش در سطح مسابقه و هر بازیکن، بازنویسی مه/خورشید/نور محیط و زوم/چرخش/لرزش/فلش دوربین.
  2. **پست‌شیدرهای GLSL سفارشی (`shaders/*.frag`)**: شیدرهای فرگمنت تمام‌صفحه سفارشی با اعتبارسنجی ایستای ایمنی و کلید `video.custom_shaders`.
  3. **جلوه‌های VFX، نورهای سه‌بعدی، پرتوها و دکال‌های سفارشی (`data/vfx.json`، `vfx.*`)**: دستورالعمل‌های چندلایه ذرات و موج انفجار به همراه نورهای نقطه‌ای/نورافکن سه‌بعدی، پرتوها و دکال‌های پایدار.
  4. **مدل‌های سه‌بعدی SDF و آیتم‌های سفارشی (`data/models.json`، `data/items.json`، `models.*`)**: سلاح‌ها، اشیا، کاراکترها و ساختمان‌های رویه‌ای سه‌بعدی SDF که به‌صورت پویا در اطلس مدل WebGL2 بسته‌بندی می‌شوند.
- **Scrim Tools و Scrim Hammer (`--tools`)**: استودیوی ساخت مستقل همراه با هر انتشار دسکتاپ شامل ویرایشگر زنده نقشه WebGL2 با نام **Scrim Hammer** (تقارن/آینه، کپی/پیست چندانتخابی، نورپردازی، خودروها)، ویرایشگرهای **3D Models** و **Custom Items**، سازنده تک‌کلیکی `.scrimpack` و حالت **Test Play** در کنار ویرایشگر.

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

- **نمونه مرجع:** [examples/packages/prism-showcase](../../examples/packages/prism-showcase/README.md) — به‌کارگیری Scrim Surface، SyncTables، هر ۴ سطح مادینگ سه‌بعدی، ۳ شیدر GLSL سفارشی، ۳ سلاح سه‌بعدی SDF سفارشی و فرماندهی جوخه ربات‌ها.
- **تعاریف SDK:** [types/scrim.d.ts](../../types/scrim.d.ts) · [types/scrim-ui.d.ts](../../types/scrim-ui.d.ts)
- **راهنماها:** [۶۴ هوک](../../docs/scripting-hooks.md) · [API اکشن‌ها، ویجت‌ها و محتوا](../../docs/scripting-power-api.md) · [ذخیره‌سازی SQLite](../../docs/scripting-sqlite.md) · [HTTP ناهمگام](../../docs/scripting-http.md) · [اهداف](../../docs/scripting-objectives.md) · [مثال‌ها](../../examples/)

---

## امنیت و بازی منصفانه بر پایه طراحی

امنیت و سلامت رقابتی از ابتدا در معماری موتور تنیده شده است، نه به‌صورت وصله‌ای پسینی:

- **ضدوال‌هک و کادربندی منصفانه ۱۶:۹ در سطح ساختار**: هر مسابقه روی یک `MatchServer` مرجع با فیلترینگ سخت‌گیرانه مه جنگ (Fog of War) برای هر کلاینت (`src/sim/field-groups.ts`، `src/sim/interest/`) اجرا می‌شود. دشمنان پنهان، وضعیت‌های انحصاری سرور و ذهن ربات‌ها پیش از سریالایز شدن حذف می‌شوند و هرگز از سرور خارج نمی‌شوند؛ کد کلاینت تنها یک رپلیکای فقط‌خواندنی و کاملاً تایپ‌شده می‌خواند. در تمام نسبت‌های تصویر نمایشگر (`4:3`، `16:10`، `16:9`، `21:9`، `32:9`)، تنظیم **Settings › Video › Display › Viewport** دقیقاً همان خط‌دیدهای نبرد ۱۶:۹ و سقف زوم مسابقه را اعمال می‌کند — با محو نرم زمین ایستا و تیره‌شده در حاشیه‌های اضافه (**Fog-masked fill**، پیش‌فرض) یا کادربندی با نوارهای مات (**Fit 16:9**)؛ در حالی که تمام موجودیت‌های پویا، دکال‌ها، نورها، موج‌های انفجار، رد چمن و اثر حرارتی درون کادر ۱۶:۹ مهروموم می‌مانند.
- **کلاینت‌های صرفاً داده‌محور و مادینگ در سندباکس**: اتصال به یک سرور مادشده هرگز اسکریپت‌های بومی یا سمت سرور نامطمئن را دانلود یا اجرا نمی‌کند. اسکریپت‌های سرور درون سندباکس‌های QuickJS-NG WebAssembly با شمارنده وقفه و سقف حافظه اجرا می‌شوند. رابط‌های سفارشی **Scrim Surface** داخل یک `<iframe>` با CSP سخت‌گیرانه (`sandbox="allow-scripts"`، `connect-src 'none'`) و بدون هیچ دسترسی به شبکه یا میزبان اجرا می‌شوند، و پست‌شیدرهای GLSL سفارشی از یک اعتبارسنج ایستای ایمنی (بدون حلقه‌های `while`، با تعداد تکرار و خوانش بافت محدود) به همراه ناظر GPU زمان اجرا عبور می‌کنند.
- **یکپارچگی نصب کلاینت، به‌روزرسانی خودکار تأییدشده و `sv.pure`**: نسخه‌های دسکتاپ بسته‌بندی‌شده Electron از مقاوم‌سازی بومی **FuseV1** بهره می‌برند (`EnableEmbeddedAsarIntegrityValidation`، `OnlyLoadAppFromAsar` و غیرفعال‌سازی `RunAsNode`، `NODE_OPTIONS` و `--inspect`)، هش‌های SHA-256 موجود در `resources/integrity.json` را هنگام شروع بررسی می‌کنند و از **به‌روزرسانی خودکار تک‌کلیکی GitHub Releases** پشتیبانی می‌نمایند (فهرست مجاز سخت‌گیرانه میزبان‌های HTTPS، تأیید `SHA256SUMS.txt`، بررسی یکپارچگی پیش از جایگزینی و تعویض ایمن با قابلیت بازگشت؛ سرورهای مستقل نیز همین قابلیت را از طریق `scrim-server --check-update` / `--update` دارند). مدیران سرور می‌توانند در بدو ورود، دست‌نخورده بودن کلاینت‌ها را با `sv.pure` / `sv.pure_hash` (`--pure`، `--pure-hash`) الزام کنند.
- **شبکه‌سازی مقاوم‌شده و صفر تله‌متری**: کانال دیتاگرم UDP از توکن‌های نشست ۴۸ بیتی و چالش‌های اعتبارسنجی مسیر همتا استفاده می‌کند؛ رمزگشاهای باینری و سقف `rewindCap` در جبران تأخیر کراندار هستند؛ `RconGuard` نرخ تلاش‌های احراز هویت را محدود می‌کند؛ و Scrim **هیچ تله‌متری** جمع‌آوری نمی‌کند — گزارش‌های تشخیصی اختیاری صرفاً به‌صورت محلی از طریق **Settings › Game › Export bug report** همراه با حذف خودکار اعتبارنامه‌ها و توکن‌ها خروجی گرفته می‌شوند.

---

## شروع سریع

### دانلود و بازی (اپلیکیشن دسکتاپ — کلاینت اصلی)

بسته‌های آماده **Windows x64** و **Linux x64** (شامل **Scrim**، **Scrim Tools** و **scrim-server** مستقل) را از [itch.io](https://catinrage.itch.io/scrim) یا [GitHub Releases](https://github.com/catinrage/scrim/releases) دانلود کنید.

اپلیکیشن دسکتاپ Electron روی ویندوز با **ANGLE Vulkan** (کامپایل شیدرها در چند ثانیه با بازگشت خودکار به D3D11 در صورت خطای درایور)، روی لینوکس با **ANGLE OpenGL** و روی macOS با **ANGLE Metal** اجرا می‌شود.

- **میزبانی برای دوستان:** وارد **Main Menu › Host a game** شوید، هر حالت یا بسته سفارشی را انتخاب کرده و **Host** را بزنید. میزبانی دسکتاپ به‌طور خودکار **پورت‌فورواردینگ UPnP** را امتحان می‌کند و نشانی‌های LAN و عمومی قابل اشتراک‌گذاری را در منوی توقف (`Esc`) نمایش می‌دهد. دوستان از طریق **Join a server** یا فهرست زنده **Local network** ملحق می‌شوند.
- **اجرای Scrim Tools:** فایل `Scrim-Tools.cmd` (ویندوز) یا `./Scrim-Tools` (لینوکس) را اجرا کنید یا فلگ `--tools` را بدهید.

### بیلد و توسعه از سورس

دقیقاً به **[Bun](https://bun.sh/) `1.4.2`** نیاز دارد (در `.bun-version` قفل شده و توسط `tests/toolchain.test.ts` اعمال می‌شود).

<div dir="ltr">

```bash
bun install
bun run dev                  # Local browser dev server (http://localhost:3000)
bun run desktop:build        # Build game + server + Windows x64 package (release/Scrim-win32-x64/)
bun run desktop:install      # Install to %USERPROFILE%\Scrim\ with Scrim & Scrim Tools shortcuts
bun run desktop:build:linux  # Build Linux x64 package (release/Scrim-linux-x64/Scrim)
```

</div>

### سرور اختصاصی بدون رابط گرافیکی

<div dir="ltr">

```bash
bun run server --port=4477 --mode=tdm --map=harbor --bots=5v5
bun run server --addon=examples/packages/prism-showcase --port=4477
bun run server:build         # Compile standalone binary: release/server/scrim-server(.exe)
```

</div>

برای بازی اینترنتی هر دو پروتکل **TCP** (WebSocket) و **UDP** (دیتاگرم‌های دسکتاپ) را روی یک پورت فوروارد کنید. باینری‌های مستقل از `scrim-server --version`، `--check-update` و `--update` تأییدشده با SHA-256 پشتیبانی می‌کنند. برای `server.cfg`، `rcon`، `sv.pure` و دستورهای کنسول، [server/README.md](../../server/README.md) را ببینید.

---

## معماری و نقشه مخزن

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

- **قراردادها و مشخصات:** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) · **نقشه پلتفرم:** [docs/plan/README.md](../../docs/plan/README.md) · **نقشه کدبیس:** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## تست و اعتبارسنجی

| دستور | کاربرد |
| --- | --- |
| `bun run check` | دروازه سبز کامل: بررسی تایپ‌ها + اجرای تمام تست‌ها + ساخت باندل تولید (`dist/`). |
| `bun run typecheck` | بررسی‌های TypeScript 7 روی بازی، `desktop/` و مثال‌های بازی‌های سفارشی همراه پروژه. |
| `bun run test` | اجرای کل مجموعه تست‌ها روی ۸ ورکر موازی (حدود ۵ ثانیه). |
| `bun run test:wire` | اجرای تست‌های یکپارچگی پروتکل باینری سریالایزشده و شبکه. |
| `bun run desktop:build:check && bun run desktop:check` | ساخت و تست بوت اپلیکیشن دسکتاپ (بررسی GPU Compositing، شیدرها و نرخ فریم بومی). |
| `bun run desktop:sound` | اجرای یک دقیقه سناریوی بی‌صدا در اپ دسکتاپ برای سنجش باس‌های صوتی و بررسی نگهبان صدا. |
| `bun run desktop:net` / `bun run desktop:host` | اعتبارسنجی سرتاسری بازی شبکه‌ای چنداپلیکیشنی و میزبانی/اتصال درون‌برنامه‌ای. |
| `bun tools/replay.ts record/check <file>` | ضبط یا اعتبارسنجی بایت‌به‌بایت یک بازپخش قطعی مسابقه. |
| `bun tools/shot.ts <scenario> <outDir>` | گرفتن اسکرین‌شات‌های رندرشده روی GPU با Playwright برای بررسی بصری. |

---

## مشارکت، انتشارها، امنیت و مجوز

- **مشارکت:** برای راهنمای روند کار، ناورداهای مهندسی و اعطای مجوز مشارکت‌کننده، [CONTRIBUTING.md](../../CONTRIBUTING.md) را ببینید.
- **انتشارها و نسخه‌گذاری:** برای کتابچه قواعد نسخه‌گذاری ۴بخشی (`MAJOR.MINOR.PATCH.HOTFIX`) به [docs/VERSIONING.md](../../docs/VERSIONING.md) و برای چک‌لیست بررسی و انتشار پیش از تگ‌گذاری به [docs/RELEASE-CHECKLIST.md](../../docs/RELEASE-CHECKLIST.md) مراجعه کنید.
- **تاریخچه تغییرات:** سابقه انتشارها در [CHANGELOG.md](../../CHANGELOG.md) ثبت می‌شود.
- **امنیت:** آسیب‌پذیری‌ها را به‌صورت خصوصی و مطابق با [SECURITY.md](../../SECURITY.md) گزارش دهید.
- **مرام‌نامه رفتار و اعلان‌ها:** [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md) · [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)

### مجوز (License)

**کد منبع در دسترس — تمامی حقوق محفوظ است (Source-Available — All Rights Reserved).** شما می‌توانید برای استفاده شخصی و غیرتجاری، مخزن Scrim را کلون، بیلد و به‌صورت محلی اجرا کنید و برای ارسال Pull Request از آن Fork بگیرید. بازتوزیع، استفاده تجاری، میزبانی نسخه‌های تجاری مشتق‌شده یا تغییر نام تجاری مستلزم دریافت اجازه کتبی پیشین از `catinrage` است. متن کامل شرایط را در [LICENSE](../../LICENSE) بخوانید.

</div>
