# Bloods Bot

بوت Discord لسيرفر مجتمع ورول بلاي. **Node.js + discord.js v14 + MongoDB (Mongoose)**، جاهز للنشر على **Render**.
كل التفاعل عبر **Embeds وأزرار وقوائم اختيار ونوافذ Modal** — **لا توجد أوامر Slash إطلاقًا**. نصوص البوت كلها بالإنجليزية.

> لماذا Mongoose؟ يعطي مخططات واضحة وفهارس فريدة (مثل الفهرس الجزئي الذي يمنع جلستي دوام مفتوحتين لنفس العضو)، وهذا مهم لسلامة البيانات.

---

## 1) الافتراضات وما يمكن تخصيصه

| البند | الافتراض | كيف تغيّره |
|---|---|---|
| أسماء الرتب وألوانها | جدول الألوان الافتراضي في `src/config/defaults.js` (ألوان افتراضية لا حقائق رسمية) | من لوحة الإعداد: **Settings → Edit role** |
| نص الترحيب والقوانين | نصوص افتراضية | **Settings → Welcome text / Rules text** |
| حد التذاكر ولون الـEmbed | 2 تذكرة مفتوحة للعضو، أحمر `#C8102E` | **Settings → Limits & color** |
| مجموعات إضافية (مثل `Aztecas Negro` أو `Maranova` كأسماء مستقلة) | غير مضافة | **Settings → Add group** (تنشئ رتبة وقناة خاصة تلقائيًا، لا تُنشأ نسخ مكررة) |
| مواقع العمليات | `Fleeca Lab` و`Central` | زر **Add Site** في قناة `ops-report` |
| من يملك أي صلاحية إدارية | جدول `AUTH` في `src/config/defaults.js` | عدّل الملف ثم أعد النشر |
| أسماء القنوات | أسماء زخرفية في `STRUCTURE` | غيّرها مباشرة في Discord (البوت يتتبع القنوات بالـID) أو عدّل الملف قبل أول إعداد |

- **لا معرّفات Discord مخترعة**: كل الـIDs تُكتشف أو تُنشأ أثناء الإعداد وتُحفظ في MongoDB.
- التصحيحات المطبقة: `Peaky Blinders`، `Crips`، `Ballas`، رتبة واحدة `Los Santos Vagos`، `Varrios Los Aztecas`، `Marabunta Grande`، `Colombian Mafia`.
- هرم `Blue Line Street` فقط له رتب داخلية: `BLS Member` / `BLS Capo` / `BLS Underboss` / `BLS Boss`.
- **لا يُمنح أي عضو رتبة مجموعة تلقائيًا**؛ يطلبها وتوافق عليها الإدارة. العضو الجديد يأخذ فقط رتبة `Newcomer`.
- لا يُمنح البوت ولا أي رتبة صلاحية `Administrator`.

## 2) هيكل المشروع

```
bloods-bot/
├─ package.json  .env.example  .gitignore  render.yaml  README.md
└─ src/
   ├─ index.js                 # التشغيل + خادم health لـ Render
   ├─ config/defaults.js       # الرتب، الألوان، الهيكل، الصلاحيات، النصوص (قيم افتراضية)
   ├─ db/connect.js            # اتصال MongoDB وبناء الفهارس
   ├─ models/index.js          # كل نماذج Mongoose
   ├─ core/                    # logger, config, permissions, structure(overwrites),
   │                           # panels, setup(+rebuild), bootstrap, ui, embeds, util
   ├─ events/                  # ready, interactionCreate, guildMemberAdd/Remove,
   │                           # voiceStateUpdate, messageDelete, channelDelete, guildCreate
   └─ modules/                 # duty, roleRequests, tickets, absence, operations,
                               # punishments, radio, voiceRooms, settings + router (index.js)
```

معرّفات التفاعل ثابتة بالشكل `bl:<module>:<action>:<args>` ويعالجها موجّه واحد، لذلك **الأزرار تعمل بعد إعادة تشغيل البوت** (لا توجد Collectors).

## 3) إنشاء تطبيق Discord وإضافة البوت

1. افتح <https://discord.com/developers/applications> ← **New Application** ← سمّه `Bloods`.
2. تبويب **Bot** ← **Reset Token** وانسخه (هذا `DISCORD_TOKEN`، لا تشاركه).
3. في نفس التبويب فعّل **Server Members Intent** (إلزامي للترحيب). **لا تحتاج** Message Content Intent.
4. تبويب **OAuth2 → URL Generator**:
   - Scopes: **`bot` فقط** (لا تختر `applications.commands` لأننا لا نستخدم Slash).
   - Bot Permissions: `Manage Roles`, `Manage Channels`, `View Channels`, `Send Messages`, `Embed Links`, `Attach Files`, `Read Message History`, `Manage Messages`, `Move Members`, `Mute Members`, `Connect`.
5. افتح الرابط الناتج وأضف البوت للسيرفر.
6. **مهم:** من إعدادات السيرفر ← Roles اسحب رتبة البوت **أعلى** من الرتب التي سينشئها (يُنشئها البوت أسفل رتبته تلقائيًا)، لكن **ليس فوق مالك السيرفر** طبعًا. أي رتبة موجودة مسبقًا فوق رتبة البوت سيحذّرك البوت منها.

## 4) MongoDB

1. أنشئ حسابًا في MongoDB Atlas وكلاستر مجاني (M0).
2. **Database Access**: أنشئ مستخدمًا بكلمة مرور.
3. **Network Access**: أضف `0.0.0.0/0` (Render لا يملك IP ثابتًا في الخطط الأساسية).
4. **Connect → Drivers** وانسخ الرابط واستبدل كلمة المرور: هذا `MONGODB_URI`.

## 5) النشر على Render

- النوع: **Web Service** (Node). Build: `npm install`. Start: `npm start`. Health check: `/health`.
- متغيرات البيئة: `DISCORD_TOKEN`, `MONGODB_URI` (اختياري: `LOG_LEVEL`, `NODE_VERSION=20`).
- يمكنك استخدام `render.yaml` مباشرة (Blueprint) أو إنشاء الخدمة يدويًا.
- ⚠ الخطة المجانية على Render **تنام بعد 15 دقيقة** بلا طلبات HTTP فيفصل البوت. استخدم خطة **Starter** (مدفوعة) أو خدمة Background Worker، أو اجعل خدمة ping خارجية تزور `/health` كل 5 دقائق.
- لا تضع التوكن في GitHub: الملف `.env` محمي بـ `.gitignore`.

للتجربة محليًا: انسخ `.env.example` إلى `.env`، املأه، ثم `npm install && npm start`.

## 6) طريقة الاستخدام

- **الإعداد الأولي:** عند دخول البوت ينشئ تلقائيًا قناة خاصة `⚙┃bloods-setup` يراها مالك السيرفر والبوت فقط (ثم رتبة `Admin` بعد الإعداد). فيها لوحة الإعداد.
- **أعضاء عاديون:** `ask-for-role` (قائمة المجموعات ← Modal)، `create-ticket` (أزرار)، `duty` (On/Off Duty)، `absence`، وغرفة `➕ Voice Creator`.
- **الإدارة:** قنوات الطلبات والموافقات في فئة STAFF بأزرار قبول/رفض، ولوحات `punishments` و`radio-admin`.
- **العمليات:** في `ops-report` اضغط **New Report** ثم اختر الموقع والنتيجة والقائد والمشاركين وأكمل التفاصيل. **Browse Reports** للاستعراض بالفلاتر. التعديل للمدراء فقط.
- **الغرف المؤقتة:** ادخل `Voice Creator` فتُنشأ غرفة باسمك وتُنقل إليها، وفي شات الغرفة أزرار **Rename** و**Set limit** للمالك. تُحذف عند خلوها.
- **قنوات الانتظار:** لا يتكلم فيها العضو حتى ينقله موظف (Move Members)، ويصل تنبيه لقناة `support-alerts`.

## 7) الإعداد الأولي وإعادة البناء

أزرار لوحة `bloods-setup`:

| الزر | الوظيفة |
|---|---|
| **Run Setup** | ينشئ الرتب والفئات والقنوات واللوحات الناقصة فقط. آمن للتكرار ولا يحذف شيئًا. |
| **Sync Permissions** | يعيد تطبيق الصلاحيات الافتراضية على القنوات المُدارة. |
| **Refresh Panels** | يحدّث/يعيد نشر رسائل اللوحات. |
| **Settings** | الرتب والنصوص والحدود والمجموعات. |
| **Export** | ملف JSON بالرتب والقنوات الحالية. |
| **Rebuild…** | حذف القنوات التي أنشأها البوت وإعادة بنائها. |

**Rebuild** (للمالك أو Admin فقط): يعرض قائمة ما سيُحذف ← زر تأكيد أول ← كتابة كلمة `REBUILD` في نافذة تأكيد ثانية ← يرسل نسخة JSON احتياطية ← يحذف ← يعيد الإعداد.
- يُحذف: القنوات والفئات **التي أنشأها البوت** وكل ما بداخل فئاته (قنوات التذاكر والغرف المؤقتة).
- **لا يُحذف:** السيرفر، الرتب، الأعضاء، القنوات غير المنشأة بالبوت، قناة `bloods-setup`، وبيانات MongoDB.
- ⚠ حذف القنوات يزيل رسائلها ومحتواها نهائيًا ولا يمكن استرجاعها. لا يبدأ الحذف إذا نقصت صلاحيات البوت.

## 8) جدول الصلاحيات

| الفئة / الرتبة | تراه | ملاحظات |
|---|---|---|
| عضو عام (`Newcomer`) و`Friends` | Welcome، Rules، Announcements، General Chat، Pictures، Videos، Highlights، Create Ticket، Ask for Role، الصوتيات العامة وVoice Creator وانتظار الدعم | **ممنوعان صراحةً** من Members وOperations وGroups وStaff والراديو والفايت (Deny على View) |
| رتبة مجموعة (أي مجموعة) | العامة + `duty` + `absence` + Operations (تقارير/نتائج/مواقع) + قناة مجموعتها فقط | لا صلاحيات إدارية؛ لا ترى قنوات مجموعات أخرى |
| `BLS Member/Capo/Underboss/Boss` | كمجموعة Blue Line Street | هرم داخلي فقط؛ Capo وما فوق يرسلون تقارير العمليات |
| `Ops Officer` | Members + Operations | إرسال تقارير العمليات وتصفحها |
| `Staff` | + Staff (التذاكر، سجل الدوام، تنبيهات الدعم) | استلام وإغلاق التذاكر، إحصاءات الدوام، نقل أعضاء الدعم |
| `Manager` | + طلبات الانضمام والغياب والراديو | قبول/رفض الطلبات، تعديل تقارير العمليات، إضافة مواقع، نشر الراديو |
| `Admin` | كل ما سبق + Punishment + سجل العقوبات + لوحة الإعداد | بلا `Administrator` |
| مالك السيرفر | الكل | |
| البوت | يُمنح overwrite صريح فقط على القنوات المُدارة | بلا `Administrator` |

## 9) خطوات التحقق اليدوي

1. **الإعداد:** شغّل البوت ← ظهرت `bloods-setup` ← **Run Setup** ← ظهرت 23 رتبة و9 فئات والقنوات واللوحات. شغّله مرة ثانية: لا تتكرر الرتب أو القنوات أو اللوحات.
2. **الصلاحيات:** بحساب تجريبي بلا رتب (أو `Friends`): لا يظهر له Members/Operations/Groups/Staff. أعطه رتبة مجموعة يدويًا: يظهر له Members وقناة مجموعته فقط.
3. **الترحيب:** أدخل حسابًا جديدًا: وصلت رسالة Embed وأخذ `Newcomer` فقط، بلا رتبة مجموعة.
4. **الطلبات:** من `ask-for-role` اختر مجموعة ← املأ Modal ← يظهر الطلب للمدراء ← قبول: تُمنح الرتبة ويصل DM. كرّر الطلب نفسه: يُرفض كمكرر. جرّب قبول طلبك بنفسك: مرفوض.
5. **الدوام:** اضغط On Duty مرتين: الثانية ترفض. Off Duty يعرض المدة. أعد تشغيل البوت أثناء الدوام ثم Off Duty: تُحسب المدة كاملة. Off Duty بلا جلسة: يرفض.
6. **التذاكر:** افتح تذكرة ← لا يراها غيرك والستاف ← Claim ← Close ← تأكيد ← يصل ملخص مع transcript في `ticket-logs` وتُحذف القناة. افتح أكثر من الحد: يرفض.
7. **العمليات:** New Report وأكمل الحقول ← يُنشر في `ops-feed` ← Browse بفلاتر ← Edit بحساب Manager ينجح وبحساب آخر يرفض.
8. **الغرف الصوتية:** ادخل Voice Creator: تُنشأ غرفة وتُنقل إليها ← Rename/Limit ← غادر: تُحذف. أعد تشغيل البوت بغرفة فارغة: تُنظف عند الإقلاع.
9. **الغياب:** Absence يوم إلى 3، Vacation 7 إلى 15 (غير ذلك يُرفض)، تواريخ ماضية تُرفض، موافقة/رفض مع إشعار.
10. **العقوبات:** من حساب غير Admin الأزرار ترفض. Warn/Death تُسجل في `punishment-log`، وView وEdit/Revoke تعمل.
11. **الراديو:** من `radio-admin` انشر لـBloods ← يظهر في `bloods-radio` لأعضاء Bloods فقط.
12. **اللوحات الدائمة:** احذف رسالة لوحة ← تُعاد خلال ثوانٍ. أعد تشغيل البوت ← كل الأزرار تعمل.

## 10) مراجعة التصميم (قبل الكتابة)

- **الدوام:** فهرس فريد جزئي `(guildId,userId)` عندما `open:true` يمنع جلستين مفتوحتين حتى مع ضغطتين متزامنتين؛ الإنهاء عملية ذرية `findOneAndUpdate`.
- **العزل بين السيرفرات:** كل مستند وفهرس يحتوي `guildId`، والأرقام التسلسلية (تذاكر، طلبات، تقارير) عدّاد لكل سيرفر.
- **الأزرار بعد إعادة التشغيل:** موجّه واحد على `interactionCreate` وحالة المعالجات المتعددة الخطوات (مسودة العمليات) محفوظة في MongoDB وتنتهي بعد ساعة.
- **حماية القنوات الداخلية:** كل قناة خاصة تحمل Deny صريحًا على `@everyone` و`Newcomer` و`Friends`، والتذاكر والعقوبات لها استثناءات مستقلة.
- **الأخطاء:** رسائل مفهومة للمستخدم (`UserError`)، وسجلات تشغيل تُخفي التوكن وURI.

## حدود معروفة

- Discord يحدد 500 قناة للسيرفر و50 قناة لكل فئة؛ فئة Groups تتسع لنحو 20 مجموعة مع قنوات الراديو.
- تغيير اسم القناة الصوتية محدود من Discord بمرتين كل 10 دقائق.
- إذا غُلقت رسائل DM للعضو لا يصله إشعار خاص، لكن القرار يبقى محفوظًا في MongoDB.
