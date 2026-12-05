<div align="center" dir="rtl">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**یک بازی شوتر تاکتیکی مدرن ۲.۵ بعدی با نمای از بالا و پلتفرم بازی اسکریپت‌پذیر در سمت سرور؛ ساخته‌شده از پایه با TypeScript و Bun همراه با موتورهای دست‌نویس WebGL2 و WebAudio — بدون هیچ موتور بازی‌سازی شخص ثالث.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · [Español](./README.es.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Português (BR)](./README.pt-BR.md) · [العربية](./README.ar.md) · **فارسی**

</div>

![منوی اصلی Scrim](../../docs/media/main-menu.png)

---

<div dir="rtl">

## چرا Scrim؟

Scrim شفافیت تاکتیکی شوترهای کلاسیکِ نمای از بالا را با یک خط لوله رندر اختصاصی ۲.۵ بعدی، سنتز صوتی سه‌بعدی، شبیه‌سازی کاملاً قطعی در سطح بیت و یک SDK اسکریپت‌نویسی ایزوله در سمت سرور ترکیب می‌کند. هر مسابقه — چه تک‌نفره، چه در شبکه محلی (LAN) و چه روی سرور اختصاصی — دقیقاً از همان معماری سرورِ مرجع (Authoritative) عبور می‌کند.

| ستون فنی | قابلیت‌های Scrim |
| --- | --- |
| **موتور ۲.۵ بعدی دست‌نویس WebGL2** | دوربین پرسپکتیو از بالا با پرتوگیری (Ray-casting) دیوارها روی میدان ارتفاع کاشی‌ها، قوانین یکپارچه خط دید، سنگر و نشسته در ۲.۵ بعدی (در حالت ایستاده از روی سنگرهای کوتاه ۰.۹۵ متری شلیک می‌کنید و در حالت نشسته کاملاً پشت آن پنهان می‌شوید)، نور خورشید بلادرنگ و نورهای پویا با سایه، آب‌وهوای پویا (باد، مه، باران، طوفان، برف، کولاک) و چرخه شبانه‌روز با مهتاب، شخصیت‌ها و متریال‌های رویه‌ای SDF، بلوم شش‌سطحی، نگاشت رنگی ACES، اعوجاج موج انفجار، دانه‌بندی فیلم و بازیابی خودکار هنگام از دست رفتن کانتکست WebGL. |
| **موتور صوتی فضایی دست‌نویس WebAudio** | سنتز بلادرنگ صدای سلاح‌ها، اصابت‌ها و محیط با پن کردن سه‌بعدی HRTF به‌صورت Pool‌شده (صدای پای جهت‌دار و نشانه‌های فضایی)، انسداد آکوستیک و پژواک دیوارها، تأخیر فاصله و میرایی هوا، بسترهای صوتی پویا برای آب‌وهوا و محیط، و نگهبان صوتی خودترمیم‌شونده (`src/audio/guard.ts`) که مقادیر نامتناهی (`NaN`) یا فیلترهای از کنترل خارج‌شده را تشخیص می‌دهد و زنجیره اصلی صدا را بی‌وقفه بازسازی می‌کند. |
| **شبیه‌سازی ۶۴ هرتز کاملاً قطعی (Bit-Exact)** | شبیه‌سازی خالص و بذرپایه (Seeded) بدون هیچ‌گونه استفاده از `Math.random`، `Date` یا `performance.now` با تکیه بر کتابخانه `smath` (`src/core/smath.ts`، پورت IEEE-754 از `fdlibm`) برای تطابق بیت‌به‌بیت فیزیک و نبرد میان Bun/JavaScriptCore و V8. پشتیبان فایل‌های بازپخش فشرده gzip با پسوند `.scrim-replay` همراه با جابه‌جایی روی خط زمان و مجموعه تست‌های رگرسیون Golden Master با دقت بایت‌به‌بایت. |
| **چندنفره سرور-مرجع و مدیریت سرور** | پروتکل باینری روی کانال مطمئن WebSocket در کنار کانال نامطمئن دیتاگرم UDP در نسخه دسکتاپ با توکن‌های نشست ۴۸ بیتی و چالش اعتبارسنجی مسیر (با بازگشت خودکار و روان به WebSocket در صورت مسدود بودن UDP)، پیش‌بینی و همگام‌سازی در کلاینت، جبران تأخیر (Lag Compensation)، فیلترینگ سخت‌گیرانه مه جنگ (Fog of War) برای هر کلاینت در سمت سرور، به همراه کنسول سرور به سبک CS، فایل `server.cfg` و `rcon`. |
| **SDK اسکریپت‌نویسی TypeScript سمت سرور** | سندباکس مستقل QuickJS-NG WebAssembly برای هر اسکریپت با بودجه CPU قطعی مبتنی بر شمارش وقفه (Interrupt) و سقف حافظه دقیق. سلاح‌ها و قوانین سفارشی، ۶۴ هوک `before*`/`after*`، ویجت‌های HUD، اکشن‌های سفارشی، منطق ربات‌ها، درخواست‌های HTTP ناهمگام اختیاری و پایگاه‌داده SQLite اختصاصی برای هر اسکریپت بنویسید. کلاینت‌ها فقط داده‌های اعتبارسنجی‌شده دریافت می‌کنند و هرگز کد نامطمئن اجرا نمی‌کنند. |

---

## حالت‌های بازی و بازی‌های سفارشی

Scrim علاوه بر حالت‌های تاکتیکی داخلی، چندین بازی سفارشی کامل ساخته‌شده با SDK عمومی را نیز به‌صورت آماده در بر دارد.

### حالت‌های داخلی

| حالت بازی | شناسه | نقشه پیش‌فرض | خلاصه |
| --- | --- | --- | --- |
| **Tutorial** | `tutorial` | `dust-yard` | دوره آموزشی تک‌نفره ۱۴ درسی شامل حرکت، کنترل لگد، نارنجک، سنگر ۲.۵ بعدی، دید و صدا و تجهیزات ویژه. |
| **Sandbox** | `sandbox` | `dust-valley` | زمین تمرین آزاد با تمام سلاح‌ها، خودروها، تیربارها و خمپاره‌اندازهای ثابت، پهپاد کوادکوپتر، ساخت‌وساز، آیتم‌های Arcana و پنل قوانین و تجهیزات `F1`. |
| **Team Deathmatch** | `tdm` | `dust-yard` | نبرد دو تیم برای رسیدن به سقف امتیاز یا پایان زمان (پیش‌فرض ۲۵ حذف / ۱۰ دقیقه) با تجهیزات کامل. |
| **Deathmatch** | `dm` | `dust-yard` | نبرد همه‌علیه‌همه با ظاهر شدن پویا در سراسر نقشه و دور از خط دید دشمنان (پیش‌فرض ۱۵ حذف). |
| **Elimination** | `elimination` | `dust-yard` | نبرد تیمی راندی با یک جان در هر راند (استاندارد تا ۸ برد / کوتاه تا ۴ برد) — پایه تمام حالت‌های راندی. |
| **Strike** | `strike` | `dust-strike` | حالت رقابتی ۵ در برابر ۵ خنثی‌سازی بمب با اقتصاد راندی، مناطق و منوی خرید، جابه‌جایی تیم‌ها در نیمه مسابقه و بدون ابزارهای Sandbox (حالت `strike-practice` ابزارها و پول نامحدود را فعال می‌کند). |
| **Heist** | `heist` | `depot` | مخفی‌کاری شبانه تک‌نفره: یک سارق با قفل‌بازکن، نارنجک دودزا و ایجادکننده صدا وارد انباری با ۹ نگهبان گشت‌زن می‌شود؛ گاوصندوق‌ها هر بار جابه‌جا می‌شوند و باید بدون لو رفتن با نور یا صدا فرار کند. |
| **Capture the Flag** | `ctf` | `dust-yard` | تسخیر پرچم ۴ در برابر ۴ (استاندارد تا ۳ / سریع / طولانی) با ردیابی حامل پرچم، بازگرداندن با لمس و ربات‌های نقش‌محور. |
| **Nightfall** | `nightfall` | `depot` | بقا از گرگ‌ومیش تا سپیده‌دم (۷ دقیقه) در حالی که آلوده‌های Hollow از میان بازماندگان برمی‌خیزند؛ نور سرعتشان را کم می‌کند، منورها می‌سوزانندشان و تاریکی درمانشان می‌کند. |
| **Beacon** | `beacon` | `dust-yard` | نبرد تسخیر نقطه در گرگ‌ومیش بر سر هاله‌ای نورانی که هر ۶۰ ثانیه جابه‌جا می‌شود — ماندن در نور امتیاز می‌آورد اما شما را از دوردست آشکار می‌کند. |
| **Base War** | `basewar` | `old-town` | حالت فرماندهی از بالا: ساختمان‌های تولید نیرو و برجک‌های دفاعی بسازید، تا ۲۰۰ نیرو برای هر طرف در سه مسیر اعزام کنید، پایگاه‌های پیشرو را تصرف کرده و سپر مقر دشمن را بشکنید، یا مستقیم کنترل هر نیروی خودی را در دست بگیرید. |

### بازی‌های سفارشی اسکریپت‌شده همراه پروژه

| بازی سفارشی | شناسه | نقشه | معرفی |
| --- | --- | --- | --- |
| **Deadwatch** | `deadwatch` | `quarantine` | بقای بی‌پایان ۱ تا ۴ نفره در برابر امواج آلوده‌ها همراه با زرادخانه ۱۰۳ آیتمی، درخت مهارت ۷۶ گره‌ای، گراف ارتقای ۲۴ ماژولی، پنج کلاس پهپاد همراه و نیروهای Operative قابل استخدام ([جزئیات](../../examples/deadwatch/README.md)). |
| **Wildcard** | `wildcard` | `wildcard` | تورنمنت راندی ۸ در برابر ۸ که در هر راند یکی از ۲۲ مینی‌گیم متفاوت را در آرناهای اختصاصی *The Circuit* قرعه‌کشی می‌کند — از جمله Frag Factory، Golden Shot، Rocket Rumble، Arms Race، Kingpin و Hot Potato ([جزئیات](../../examples/wildcard/README.md)). |
| **Shardfall** | `shardfall` | `meridian` | هیرو شوتر راندی ۵ در برابر ۵ با ۱۰ قهرمان (Duelist، Initiator، Controller و Sentinel)، فروشگاه سه‌ستونه و هدف تصرف Shard، به همراه محیط تمرینی `shardfall-demo` ([جزئیات](../../examples/shardfall/README.md)). |
| **Doghouse** | `doghouse` | `doghouse` | آرنای حذفی ۸ در برابر ۸ برای سرور اختصاصی با ۹۶ سلول قرعه‌کشی تصادفی تجهیزات، حفظ تجهیزات بازماندگان در راند بعد و هدف بمب C4 برای تیم Raiders ([جزئیات](../../examples/doghouse/README.md)). |

### نقشه‌های همراه بازی

`dust-valley` (۱۹۲ × ۱۲۸ متر، پیش‌فرض) · `dust-yard` (۶۴ × ۴۸ متر) · `dust-strike` (۹۰ × ۸۰ متر) · `depot` (۱۲۸ × ۴۸ متر) · `old-town` (۲۰۸ × ۱۲۰ متر) · `quarantine` (۸۲ × ۷۰ متر) · `wildcard` (۱۵۰ × ۲۰۱ متر) · `meridian` (۷۲ × ۴۸ متر) · `doghouse` (۶۳ × ۵۷ متر)

---

## شروع سریع

### پیش‌نیازها

- **[Bun](https://bun.sh/) `1.4.2`** — نسخه دقیق در فایل `.bun-version` قفل شده است (`tests/toolchain.test.ts` تطابق دقیق آن را بررسی می‌کند).

### توسعه در مرورگر

<div dir="ltr">

```bash
bun install
bun run dev
```

</div>

نشانی `http://localhost:3000` (یا پورت تعیین‌شده در `PORT` داخل `.env`) را در هر مرورگر دسکتاپی با پشتیبانی WebGL2 باز کنید. بازی به‌صورت پیش‌فرض روی **منوی اصلی** باز می‌شود، اما می‌توانید با پارامترهای URL مستقیماً وارد یک مسابقه پیکربندی‌شده شوید:

<div dir="ltr">

```text
http://localhost:3000/?mode=strike&map=dust-strike&bots=4v5
http://localhost:3000/?mode=tdm&map=dust-yard&bots=3v3&difficulty=hard&weather=rain&time=22
http://localhost:3000/?menu=0                                  # Skip menu into default sandbox match
http://localhost:3000/?menu=1                                  # Force main menu regardless of other flags
http://localhost:3000/?join=ws://192.168.1.20:4477&name=Ada    # Join a server directly
```

</div>

### اپلیکیشن دسکتاپ (کلاینت اصلی)

**اپلیکیشن دسکتاپ Electron** (`desktop/`) کلاینت اصلی Scrim است. روی ویندوز با **ANGLE Vulkan** اجرا می‌شود (کامپایل شیدرها در ۴ تا ۷ ثانیه به‌جای چند دقیقه در Chrome D3D11/FXC، همراه با بازگشت خودکار به D3D11 در صورت ناسازگاری درایور با Swapchain ولکان)، روی لینوکس با **ANGLE OpenGL** و روی macOS با **ANGLE Metal**، و بازی را با نرخ نوسازی اصلی نمایشگر شما رندر می‌کند.

<div dir="ltr">

```bash
bun run desktop:build             # Build game + server + package Windows x64 (release/Scrim-win32-x64/)
bun run desktop:install           # Install to %USERPROFILE%\Scrim\ with desktop shortcuts (Windows / WSL)
bun run desktop:build:linux       # Package Linux x64 release (release/Scrim-linux-x64/Scrim)
bun run desktop:build:demo        # Package Windows demo build (omits standalone server binary)
bun run desktop:build:demo:linux  # Package Linux demo build
```

</div>

> **نکته:** اپلیکیشن دسکتاپ را با فلگ `--dev` اجرا کنید تا روی Vulkan مستقیماً به سرور زنده `bun run dev` متصل شود، یا با `--query=mode=strike&map=dust-strike` مستقیم وارد مسابقه شوید.

### سرور اختصاصی و میزبانی بازی

هیچ حساب کاربری یا سرور مچ‌میکینگ خارجی لازم نیست؛ بازیکنان مستقیماً با نشانی سرور متصل می‌شوند.

- **میزبانی از درون اپ دسکتاپ:** وارد **Main Menu › Host a game** شوید، حالت، نقشه، تعداد بازیکنان و پورت (پیش‌فرض `4477`) را انتخاب کرده و **Host** را بزنید. منوی توقف (`Esc`) نشانی شبکه قابل اشتراک‌گذاری را همراه با دکمه کپی تک‌کلیکی نمایش می‌دهد و دوستانتان از طریق **Main Menu › Join a server** ملحق می‌شوند.
- **اجرای سرور اختصاصی بدون رابط گرافیکی:**

<div dir="ltr">

```bash
bun run server --port=4477 --mode=tdm --map=dust-yard --bots=5v5
bun run server --config=examples/doghouse/server.json
bun run server:build              # Compile standalone binary: release/server/scrim-server(.exe)
```

</div>

برای بازی اینترنتی، هر دو پروتکل **TCP** (کانال مطمئن WebSocket) و **UDP** (کانال دیتاگرم دسکتاپ) را روی همان شماره پورت فوروارد کنید؛ اگر UDP بسته باشد، کلاینت‌های دسکتاپ و مرورگر بدون مشکل به WebSocket برمی‌گردند. سرور وضعیت زنده JSON را در `http://<host>:<port>/status` ارائه می‌دهد و از `server.cfg`، `SCRIM_ADMIN_TOKEN`، `rcon` و ضبط خودکار بازپخش‌های فشرده gzip پشتیبانی می‌کند. راهنمای کامل مدیریت سرور را در [server/README.md](../../server/README.md) بخوانید.

---

## کنترل‌های اصلی

تمام کلیدها در **Settings › Controls** قابل شخصی‌سازی هستند (با پشتیبانی کامل از صفحه‌کلید، ماوس و دسته بازی).

| ورودی | عملکرد |
| --- | --- |
| `W A S D` / ماوس | حرکت / نشانه‌گیری (دوربین به سمت نشانگر متمایل می‌شود) |
| کلیک چپ / کلیک راست | شلیک یا پرتاب نارنجک / عملکرد ثانویه (دوربین تفنگ، انتخابگر شلیک، صداخفه‌کن، ضربه سنگین، وضعیت سپر ضدشورش) |
| `1`–`4`، `6`، `7`، `Q`، اسکرول | سلاح اصلی، کمری، سلاح سرد، نارنجک‌ها، تجهیزات قابل استقرار (مین، بسته انفجاری، جعبه مهمات، پهپاد)، مصرفی‌ها (باند، کیت پزشکی)، تعویض سلاح |
| `R` / `E` / `G` | خشاب‌گذاری / تعامل (سلاح‌ها، درها، سنگر تیربار، خمپاره‌انداز، خودروها، پهپاد، خنثی‌سازی بمب) / انداختن آیتم |
| `C` / `Shift` | نشستن پشت سنگر کوتاه (بی‌صدا، دقت بالاتر) / راه‌رفتن بی‌صدا |
| `F` / `N` / `X` | چراغ‌قوه / عینک دید در شب یا حرارتی / ماسک گاز |
| `Z` یا کلیک وسط | پینگ تاکتیکی و چرخ پینگ (قابل مشاهده برای هم‌تیمی‌ها و پاسخ‌داده‌شده توسط ربات‌های هم‌تیمی) |
| `B` / `M` / `Tab` / `P` | منوی خرید (Strike، Deadwatch، Shardfall) / منوی تیم و تماشاگر / جدول امتیازات / بزرگ‌نمایی رادار |
| `F1` / `` ` `` / `Esc` | پنل Sandbox / کنسول / توقف و تنظیمات |

---

## اسکریپت‌نویسی و ساخت بازی سفارشی

**SDK نسخه v1.15.0** در Scrim کدهای TypeScript یا JavaScript سمت سرور را درون محیط ایزوله **QuickJS-NG WebAssembly** اجرا می‌کند. اسکریپت‌ها به‌صورت قطعی درون تیک ۶۴ هرتزی شبیه‌سازی اجرا می‌شوند، برای بازپخش دقیق مستقیماً درون فایل ریپلی ذخیره می‌گردند و هیچ کد اجرایی به سمت کلاینت ارسال نمی‌شود.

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

اجرای اسکریپت روی سرور اختصاصی:

<div dir="ltr">

```bash
bun run server --mode=dm --map=dust-yard --script=examples/scripts/gun-game.ts
```

</div>

- **تعاریف کامل تایپ‌های TypeScript:** [types/scrim.d.ts](../../types/scrim.d.ts)
- **راهنماهای SDK:** [۶۴ هوک چرخه حیات و گیم‌پلی](../../docs/scripting-hooks.md) · [API اکشن‌ها، ویجت‌ها و واریانت‌های محتوا](../../docs/scripting-power-api.md) · [ذخیره‌سازی پایدار SQLite برای هر اسکریپت](../../docs/scripting-sqlite.md) · [درخواست‌های HTTP ناهمگام سمت سرور](../../docs/scripting-http.md) · [اهداف بمب و کنترل محیط](../../docs/scripting-objectives.md)
- **مثال‌ها:** [examples/](../../examples/) — شامل سورس کامل بازی‌های سفارشی ([deadwatch](../../examples/deadwatch/)، [wildcard](../../examples/wildcard/)، [shardfall](../../examples/shardfall/)، [doghouse](../../examples/doghouse/)) و اسکریپت‌های نمونه مستقل ([examples/scripts/](../../examples/scripts/)).

---

## معماری و نقشه مخزن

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

- **قراردادهای معماری و مشخصات موتور:** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
- **نقشه راه پلتفرم و تصمیمات طراحی:** [docs/plan/README.md](../../docs/plan/README.md)
- **نقشه مرجع کدبیس:** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## تست و اعتبارسنجی

| دستور | کاربرد |
| --- | --- |
| `bun run check` | بررسی جامع سبز بودن پروژه: بررسی تایپ‌ها + اجرای تمام تست‌ها + ساخت باندل تولید (`dist/`). |
| `bun run typecheck` | بررسی TypeScript 7 روی بازی، `desktop/` و مثال‌های بازی‌های سفارشی. |
| `bun run test` | اجرای کل مجموعه تست‌ها روی ۸ ورکر موازی (حدود ۵ ثانیه). |
| `bun run test:wire` | اجرای مجموعه کامل تست‌های یکپارچگی شبکه و پروتکل باینری سریالایزشده. |
| `bun run desktop:build:check && bun run desktop:check` | ساخت و تست بوت اپلیکیشن دسکتاپ (بررسی GPU Compositing، شیدرها و نرخ فریم). |
| `bun run desktop:sound` | اجرای یک دقیقه سناریوی بی‌صدا در اپ دسکتاپ برای سنجش باس‌های صوتی و اعتبارسنجی نگهبان صدا. |
| `bun run desktop:net` / `bun run desktop:host` | تست‌های سرتاسری بازی شبکه‌ای با چند نمونه دسکتاپ و میزبانی/اتصال از منو. |
| `bun tools/replay.ts record <file> [mode] [map] [bots] [sec]` | ضبط بازپخش قطعی یک مسابقه به‌صورت بدون رابط گرافیکی. |
| `bun tools/replay.ts check <file>` | بازپخش فایل `.json` یا `.scrim-replay` و تطبیق تمام هش‌های وضعیت ثبت‌شده. |
| `bun tools/shot.ts <scenario> <outDir>` | گرفتن اسکرین‌شات‌های رندرشده روی GPU با ابزار Playwright برای بررسی بصری. |

---

## مشارکت، امنیت، تاریخچه تغییرات و مجوز

- **مشارکت در پروژه:** برای آشنایی با روند کار، استانداردهای کدنویسی و اعطای مجوز مشارکت‌کننده (مورد نیاز برای ارسال Pull Request)، فایل [CONTRIBUTING.md](../../CONTRIBUTING.md) را مطالعه کنید.
- **مرام‌نامه رفتار:** مشارکت در جامعه تابع [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md) است.
- **امنیت:** لطفاً آسیب‌پذیری‌های امنیتی را به‌صورت مسئولانه و مطابق با [SECURITY.md](../../SECURITY.md) گزارش دهید.
- **تاریخچه تغییرات:** سابقه انتشارها و تغییرات مهم در [CHANGELOG.md](../../CHANGELOG.md) ثبت می‌شود.
- **اعلان‌های شخص ثالث:** حقوق وابستگی‌ها و فونت‌های همراه پروژه در [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md) فهرست شده‌اند.

### مجوز (License)

**کد منبع در دسترس — تمامی حقوق محفوظ است (Source-Available — All Rights Reserved).** شما می‌توانید برای استفاده شخصی و غیرتجاری، مخزن Scrim را کلون، بیلد و به‌صورت محلی اجرا کنید و همچنین برای ارسال Pull Request از آن Fork بگیرید. هرگونه بازتوزیع، استفاده تجاری، میزبانی نسخه‌های تجاری مشتق‌شده یا تغییر نام تجاری مستلزم دریافت اجازه کتبی پیشین از `catinrage` است. متن کامل شرایط در [LICENSE](../../LICENSE) آمده است.

</div>
